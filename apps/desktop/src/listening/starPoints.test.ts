import assert from "node:assert/strict";
import test from "node:test";
import { clearedProfile, emptyProfile, type TrackMemory } from "./listeningData";
import { isStars, starsOf, withStars, withoutStars } from "./starPoints";

const track = (id: string): TrackMemory => ({ id, title: id, artist: "歌手", album: "アルバム" });

test("スター：付ける・付け替える・外すと、1 曲に 1 件になる", () => {
  let profile = withStars(emptyProfile(), track("a"), 4);
  assert.deepEqual(starsOf(profile).map((p) => [p.track.id, p.stars]), [["a", 4]]);
  // 同じスターの数をもう一度付けても、何も変わらない（渡したものがそのまま返る）
  assert.equal(withStars(profile, track("a"), 4), profile);
  profile = withStars(profile, track("a"), 2);
  assert.deepEqual(starsOf(profile).map((p) => p.stars), [2]);
  profile = withStars(profile, track("b"), 5);
  assert.equal(starsOf(profile).length, 2);
  profile = withStars(profile, track("a"), null);
  assert.deepEqual(starsOf(profile).map((p) => p.track.id), ["b"]);
  assert.equal(withStars(profile, track("a"), null), profile, "付いていない曲を外しても変わらない");
  assert.deepEqual(starsOf(withoutStars(profile)), []);
});

test("スター：1〜5 の整数だけが正しい値", () => {
  for (const ok of [1, 2, 3, 4, 5]) assert.equal(isStars(ok), true);
  for (const bad of [0, 6, 2.5, -1, "3", null, undefined, NaN]) assert.equal(isStars(bad), false);
});

test("スター：評価のリセットで、スターも消える", () => {
  const profile = withStars(emptyProfile(), track("a"), 3);
  assert.deepEqual(starsOf(clearedProfile(profile, { lists: true })), []);
  assert.equal(clearedProfile(profile, { past: true }), profile, "過去のプレイリストだけ消すときは、スターに触れない");
});
