import assert from "node:assert/strict";
import test from "node:test";
import { emptyProfile, leavesList, normalizeProfile, ratedLists, restoreMarks, trackKey, withMark, type ListeningProfile, type TrackMemory } from "./listeningData";
import { applyRemote, detectChanges, emptySyncState, pendingChanges, recordRatingChanges } from "./syncData";

const song: TrackMemory = { id: "a", contentHash: "h", title: "曲", artist: "歌手", album: "アルバム" };
const legacy = { ...song, contentHash: undefined };
const resolve = (track: TrackMemory) => track.id;

test("旧版の2つの評価を引き継ぎ、いいねとお気に入りの両方を見せる", () => {
  const old = {
    ...emptyProfile(),
    lists: { "personal-current": [legacy], "personal-favorites": [song] },
  } as ListeningProfile;
  const profile = normalizeProfile(old);
  assert.deepEqual(profile.lists["personal-dislikes"], []);
  assert.deepEqual(ratedLists(profile, resolve), profile.lists);
});

test("いいねとイマイチが両方残っている曲は、イマイチだけを見せる", () => {
  const profile = { ...emptyProfile(), lists: { "personal-current": [legacy], "personal-favorites": [song], "personal-dislikes": [song] } };
  assert.deepEqual(ratedLists(profile, resolve), { "personal-current": [], "personal-favorites": [song], "personal-dislikes": [song] });
  assert.deepEqual(profile.lists["personal-current"], [legacy]); // 表示だけで既存の記録を変更しない
});

test("いいねとイマイチは入れ替わり、お気に入りはどちらとも一緒に付く", () => {
  const old = { ...emptyProfile(), lists: { ...emptyProfile().lists, "personal-current": [legacy], "personal-favorites": [song] } };
  const disliked = withMark(old, [song], "dislike", true, resolve);
  assert.deepEqual(disliked.lists, { "personal-current": [], "personal-favorites": [song], "personal-dislikes": [song] });
  const liked = withMark(disliked, [song], "like", true, resolve);
  assert.deepEqual(liked.lists, { "personal-current": [song], "personal-favorites": [song], "personal-dislikes": [] });
  const plain = withMark(liked, [song], "star", false, resolve);
  assert.deepEqual(plain.lists, { "personal-current": [song], "personal-favorites": [], "personal-dislikes": [] });
  assert.deepEqual(withMark(plain, [song], "like", false, resolve).lists, emptyProfile().lists);
});

test("イマイチの操作を、いいねと旧IDにも記録し、お気に入りの記録には触らない", () => {
  const profile = withMark(emptyProfile(), [song], "dislike", true, resolve);
  const state = recordRatingChanges(emptySyncState(), [{ memories: [song], mark: "dislike", on: true }], 123);
  const records = pendingChanges(detectChanges(state, profile, [], 500), profile, []).filter(({ kind }) => kind !== "order");
  assert.equal(records.length, 4);
  assert.ok(records.every(({ kind, at }) => kind !== "star" && at === 123));
  assert.deepEqual(records.filter(({ value }) => value !== null), [{ kind: "dislike", key: "hash:h", value: song, at: 123 }]);
  const applied = applyRemote(emptySyncState(), emptyProfile(), [], records, "s");
  assert.deepEqual(applied.profile.lists["personal-dislikes"], [song]);
  assert.deepEqual(applied.put, []);
  const cleared = withMark(profile, [song], "dislike", false, resolve);
  const released = recordRatingChanges(state, [{ memories: [song], mark: "dislike", on: false }], 123);
  const removes = pendingChanges(released, cleared, []);
  assert.equal(removes.length, 4);
  assert.ok(removes.every(({ value, at }) => value === null && at === 124));
  const hearted = recordRatingChanges(emptySyncState(), [{ memories: [song], mark: "star", on: true }], 200);
  assert.deepEqual(Object.keys(hearted.entries), ["star\nhash:h", "star\nid:a"]);
});

test("押すと一覧から曲が消える印を見分ける", () => {
  assert.equal(leavesList("like", ["like"]), true);
  assert.equal(leavesList("dislike", ["like"]), true); // イマイチを付けると、いいねが外れる
  assert.equal(leavesList("star", ["like"]), false);
  assert.equal(leavesList("star", ["star"]), true);
  assert.equal(leavesList("like", ["star"]), false);
  assert.equal(leavesList("like", []), false);
});

test("まとめて付けた評価を元に戻すと、いいねが元の順番で戻り、あとから付けたほかの曲の評価は残る", () => {
  const [a, b, c, later] = ["a", "b", "c", "later"].map((id) => ({ ...song, id, contentHash: id }));
  const before = { ...emptyProfile(), lists: { ...emptyProfile().lists, "personal-current": [a, b, c], "personal-dislikes": [] } };
  const changed = withMark(withMark(before, [a, b], "dislike", true, resolve), [later], "like", true, resolve);
  const { profile, changes } = restoreMarks(changed, before, [a, b], "dislike", resolve);
  assert.deepEqual(profile.lists, { "personal-current": [a, b, c, later], "personal-favorites": [], "personal-dislikes": [] });
  const sent = recordRatingChanges(emptySyncState(), changes, 1).entries;
  assert.deepEqual([sent[`like\n${trackKey(a)}`]?.sig, sent[`dislike\n${trackKey(a)}`]?.sig], ["1", null]);
});
