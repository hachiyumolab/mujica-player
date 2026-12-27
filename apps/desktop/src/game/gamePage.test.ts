import { test } from "node:test";
import assert from "node:assert/strict";
import { hasBackGuard, leaveGame, parentOf, runBackGuard, sameGamePage, setBackGuard, setLeaveGuard } from "./gamePage";

test("同じページか：無いときはゲームのホーム。形式と難易度は、アーティストと形式まで比べる", () => {
  assert.equal(sameGamePage(undefined, { name: "home" }), true);
  assert.equal(sameGamePage({ name: "form", artist: null }, { name: "form", artist: "A" }), false);
  assert.equal(sameGamePage({ name: "setup", rule: "intro", artist: "A" }, { name: "setup", rule: "intro", artist: "A" }), true);
  assert.equal(sameGamePage({ name: "setup", rule: "intro", artist: null }, { name: "setup", rule: "guess", artist: null }), false);
  assert.equal(sameGamePage({ name: "song", id: "a" }, { name: "song", id: "b" }), false);
  assert.equal(sameGamePage({ name: "range", kind: "album", rule: null }, { name: "range", kind: "album", rule: "intro" }), false);
  assert.equal(sameGamePage({ name: "range", kind: "album", rule: null }, { name: "range", kind: "album", rule: null }), true);
});

test("1 つ上のページ：難易度 → 形式 → （検定ならアーティスト選び）→ ホーム", () => {
  assert.deepEqual(parentOf({ name: "setup", rule: "guess", artist: "A" }), { name: "form", artist: "A" });
  assert.deepEqual(parentOf({ name: "form", artist: "A" }), { name: "artists" });
  assert.deepEqual(parentOf({ name: "form", artist: null }), { name: "home" });
  assert.deepEqual(parentOf({ name: "artists" }), { name: "home" });
  assert.deepEqual(parentOf({ name: "rhythm" }), { name: "home" });
  assert.equal(parentOf({ name: "home" }), null);
});

test("1 つ上のページ：RIZM の曲 → 曲選び。範囲の一覧 → 開いた元の画面", () => {
  assert.deepEqual(parentOf({ name: "song", id: "a" }), { name: "rhythm" });
  assert.deepEqual(parentOf({ name: "range", kind: "genre", rule: null }), { name: "rhythm" });
  assert.deepEqual(parentOf({ name: "range", kind: "genre", rule: "guess" }), { name: "setup", rule: "guess", artist: null });
});

test("戻るの横取り：登録した間だけ効く", () => {
  assert.equal(runBackGuard(), false);
  let asked = 0;
  setBackGuard(() => { asked += 1; return true; });
  assert.equal(hasBackGuard(), true);
  assert.equal(asked, 0); // 出ているかを聞くだけでは、横取りしない
  assert.equal(runBackGuard(), true);
  setBackGuard(null);
  assert.equal(hasBackGuard(), false);
  assert.equal(runBackGuard(), false);
  assert.equal(asked, 1);
});

test("ほかの画面へ移る：遊んでいる最中は先に確認し、やめると決めてから移る", () => {
  const log: string[] = [];
  leaveGame(() => log.push("すぐ移る"));
  let confirm = () => {};
  setLeaveGuard((then) => { confirm = then; });
  leaveGame(() => log.push("確認のあと移る"));
  assert.deepEqual(log, ["すぐ移る"]);
  confirm();
  assert.deepEqual(log, ["すぐ移る", "確認のあと移る"]);
  setLeaveGuard(null);
});
