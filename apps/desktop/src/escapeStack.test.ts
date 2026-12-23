import assert from "node:assert/strict";
import test from "node:test";
import { closeTopEscape, hasEscape, hasModal, pushEscape, watchEscape } from "./escapeStack";

test("Esc の積み上げ：後から開いたものを先に閉じ、窓とメニューは、ほかより先に閉じる", () => {
  const closed: string[] = [];
  const removeNow = pushEscape(() => closed.push("再生画面"), false);
  const removeSelect = pushEscape(() => closed.push("曲の選択"), false);
  const removeMenu = pushEscape(() => closed.push("メニュー"), true);
  const removeLate = pushEscape(() => closed.push("あとの選択"), false); // メニューより後に積まれても、メニューが先
  assert.equal(hasModal(), true);
  closeTopEscape();
  removeMenu();
  assert.equal(hasModal(), false);
  closeTopEscape();
  removeLate();
  closeTopEscape();
  removeSelect();
  closeTopEscape();
  removeNow();
  assert.deepEqual(closed, ["メニュー", "あとの選択", "曲の選択", "再生画面"]);
  assert.equal(hasEscape(), false);
  assert.equal(closeTopEscape(), false);
});

test("Esc の積み上げ：開いた・閉じたときに知らせる（スマホの「戻る」の段を用意するため）", () => {
  const seen: boolean[] = [];
  const stop = watchEscape(() => seen.push(hasEscape()));
  const remove = pushEscape(() => {}, true);
  remove();
  stop();
  pushEscape(() => {}, true)();
  assert.deepEqual(seen, [true, false]);
});
