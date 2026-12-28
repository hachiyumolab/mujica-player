import assert from "node:assert/strict";
import test from "node:test";
import { emptyProfile, type TrackMemory } from "./listeningData";
import { pinsBySeason, pinsOf, withPin, withoutPin, withoutPins } from "./seasonPins";

const track = (id: string, contentHash?: string): TrackMemory => ({ id, contentHash, title: id, artist: "歌手", album: "アルバム" });

test("調整：足す・外す・取り消すと、同じ季節と曲の組は 1 件になる", () => {
  let profile = withPin(emptyProfile(), "summer", track("a"), "add");
  assert.deepEqual(pinsOf(profile).map((p) => p.mode), ["add"]);
  // 同じ印をもう一度付けても、何も変わらない（渡したものがそのまま返る）
  assert.equal(withPin(profile, "summer", track("a"), "add"), profile);
  // 別の印に変えると、置き換わる
  profile = withPin(profile, "summer", track("a"), "hide");
  assert.deepEqual(pinsOf(profile).map((p) => p.mode), ["hide"]);
  // 季節が違えば、別の 1 件
  profile = withPin(profile, "winter", track("a"), "add");
  assert.equal(pinsOf(profile).length, 2);
  // 取り消し
  profile = withoutPin(profile, "summer", track("a"));
  assert.deepEqual(pinsOf(profile).map((p) => p.season), ["winter"]);
  assert.equal(withoutPin(profile, "summer", track("a")), profile, "無いものを取り消しても変わらない");
  assert.deepEqual(pinsOf(withoutPins(profile)), []);
});

test("調整：同じ音源（同じ内容のハッシュ）は、別の ID でも同じ曲として扱う", () => {
  const profile = withPin(emptyProfile(), "summer", track("a", "h1"), "add");
  assert.equal(withPin(profile, "summer", track("b", "h1"), "add"), profile);
  assert.equal(pinsOf(withoutPin(profile, "summer", track("b", "h1"))).length, 0);
  assert.ok(pinsBySeason(pinsOf(profile)).get("summer")?.has("hash:h1"));
});

test("調整：古い記録（季節の項目が無いプロフィール）も読める", () => {
  assert.deepEqual(pinsOf(emptyProfile()), []);
});

test("調整：まとめた季節（桜 → 春）の記録は、まとめた先で読み、取り消しも置き換えもできる", () => {
  const old = withPin(emptyProfile(), "sakura", track("a"), "add");
  assert.equal(pinsBySeason(pinsOf(old)).get("spring")?.get("id:a")?.mode, "add");
  assert.deepEqual(pinsOf(withoutPin(old, "spring", track("a"))), []);
  assert.deepEqual(pinsOf(withPin(old, "spring", track("a"), "hide")).map((p) => [p.season, p.mode]), [["spring", "hide"]]);
});
