import assert from "node:assert/strict";
import test from "node:test";
import { backSwipeAxis, canStartBackSwipe, isBackSwipe } from "./backSwipe";

test("戻る操作は画面の左端から始められる", () => {
  assert.equal(canStartBackSwipe(0, false), true);
  assert.equal(canStartBackSwipe(24, false), true);
  assert.equal(canStartBackSwipe(25, false), false);
  assert.equal(canStartBackSwipe(120, true), true);
});

test("右への十分な払いだけで戻る", () => {
  assert.equal(isBackSwipe(56, 10), true);
  assert.equal(isBackSwipe(55, 0), false);
  assert.equal(isBackSwipe(90, 80), false);
  assert.equal(isBackSwipe(-90, 0), false);
});

test("小さな指のぶれでは軸を決めず、縦や左への動きでは戻らない", () => {
  assert.equal(backSwipeAxis(9, 7), null);
  assert.equal(backSwipeAxis(12, 3), "back");
  assert.equal(backSwipeAxis(7, 20), "other");
  assert.equal(backSwipeAxis(-20, 0), "other");
});
