import assert from "node:assert/strict";
import test from "node:test";
import { emptyProfile, normalizeProfile, ratedLists, withRatings, type ListeningProfile, type TrackMemory } from "./listeningData";
import { applyRemote, detectChanges, emptySyncState, pendingChanges, recordRatingChanges } from "./syncData";

const song: TrackMemory = { id: "a", contentHash: "h", title: "曲", artist: "歌手", album: "アルバム" };
const legacy = { ...song, contentHash: undefined };
const resolve = (track: TrackMemory) => track.id;

test("旧版の2つの評価を引き継ぎ、併存する曲はお気に入りを優先して表示する", () => {
  const old = {
    ...emptyProfile(),
    lists: { "personal-current": [legacy], "personal-favorites": [song] },
  } as ListeningProfile;
  const profile = normalizeProfile(old);
  assert.deepEqual(profile.lists["personal-dislikes"], []);
  assert.deepEqual(ratedLists(profile, resolve)["personal-current"], []);
  assert.deepEqual(ratedLists(profile, resolve)["personal-favorites"], [song]);
  assert.deepEqual(profile.lists["personal-current"], [legacy]); // 表示だけで既存の記録を変更しない
});

test("評価を選び直した場合は別の評価を外し、解除では未評価に戻る", () => {
  const old = { ...emptyProfile(), lists: { ...emptyProfile().lists, "personal-current": [legacy], "personal-favorites": [song] } };
  const dislike = withRatings(old, [song], "dislike", resolve);
  assert.deepEqual(dislike.lists, { "personal-current": [], "personal-favorites": [], "personal-dislikes": [song] });
  const liked = withRatings(dislike, [song], "like", resolve);
  assert.deepEqual(liked.lists, { "personal-current": [song], "personal-favorites": [], "personal-dislikes": [] });
  assert.deepEqual(withRatings(liked, [song], null, resolve).lists, emptyProfile().lists);
});

test("イマイチの操作を3種類と旧IDに記録し、同期前の項目にも操作時刻を付ける", () => {
  const profile = withRatings(emptyProfile(), [song], "dislike", resolve);
  const state = recordRatingChanges(emptySyncState(), [{ memories: [song], selected: "dislike" }], 123);
  const records = pendingChanges(detectChanges(state, profile, [], 500), profile, []).filter(({ kind }) => kind !== "order");
  assert.equal(records.length, 6);
  assert.deepEqual(records.filter(({ value }) => value !== null), [{ kind: "dislike", key: "hash:h", value: song, at: 123 }]);
  assert.ok(records.every(({ at }) => at === 123));
  const applied = applyRemote(emptySyncState(), emptyProfile(), [], records, "s");
  assert.deepEqual(applied.profile.lists["personal-dislikes"], [song]);
  assert.deepEqual(applied.put, []);
  const cleared = withRatings(profile, [song], null, resolve);
  const released = recordRatingChanges(state, [{ memories: [song], selected: null }], 123);
  const removes = pendingChanges(released, cleared, []);
  assert.equal(removes.length, 6);
  assert.ok(removes.every(({ value, at }) => value === null && at === 124));
});
