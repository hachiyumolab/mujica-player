import assert from "node:assert/strict";
import test from "node:test";
import { addSwipeSample, clampPlayerSwipe, isSwipeUp, playerSwipeAtRelease, playerSwipeAxis, releaseSpeed, swipeDirection, type SwipeSample } from "./swipe";

test("スワイプ：指を右へ（deltaX が負）は right、左へ（正）は left", () => {
  assert.equal(swipeDirection(-150), "right");
  assert.equal(swipeDirection(150), "left");
});

test("曲送り：縦に少し動いて始まっても、横に払えば横スワイプになる", () => {
  assert.equal(playerSwipeAxis(0, 8), null);
  assert.equal(playerSwipeAxis(10, 11), null);
  assert.equal(playerSwipeAxis(18, 13), "horizontal");
  assert.equal(playerSwipeAxis(-18, -13), "horizontal");
});

test("曲送り：十分な縦移動があれば縦スクロールとして扱う", () => {
  assert.equal(playerSwipeAxis(7, 20), null);
  assert.equal(playerSwipeAxis(8, 26), "vertical");
});

test("曲送り：指を離した位置が128px以上なら確定し、途中で戻した分は差し引く", () => {
  assert.equal(playerSwipeAtRelease(127), null);
  assert.equal(playerSwipeAtRelease(128), "left");
  assert.equal(playerSwipeAtRelease(-128), "right");
  assert.equal(playerSwipeAtRelease(160 - 155), null);
});

test("曲送り：表示より先へ動いた距離は積み残さず、反対方向へ送らない", () => {
  const left = clampPlayerSwipe(230, null);
  const right = clampPlayerSwipe(-230, null);
  assert.equal(left, 128);
  assert.equal(right, -128);
  assert.equal(playerSwipeAtRelease(clampPlayerSwipe(left - 12, "left")), null);
  assert.equal(playerSwipeAtRelease(clampPlayerSwipe(right + 12, "right")), null);
  assert.equal(clampPlayerSwipe(left - 265, "left"), 0);
  assert.equal(clampPlayerSwipe(right + 265, "right"), 0);
  assert.equal(playerSwipeAtRelease(clampPlayerSwipe(116 + 12, "left")), "left");
});

test("曲送り：短くても、速く払って離せば確定する。止めてから離す・戻しながら離すと確定しない", () => {
  const samples = [[0, 0], [20, 20], [45, 40], [70, 60]].reduce<SwipeSample[]>((list, [x, at]) => addSwipeSample(list, { x, at }), []);
  assert.equal(playerSwipeAtRelease(70, releaseSpeed(samples, 64)), "left");
  assert.equal(playerSwipeAtRelease(70, releaseSpeed(samples, 400)), null);
  assert.equal(playerSwipeAtRelease(70, -1), null);
  assert.equal(playerSwipeAtRelease(20, 2), null);
  assert.equal(playerSwipeAtRelease(-60, -0.9), "right");
});

test("上へのスワイプ：短い動きと斜めの動きでは開かない", () => {
  assert.equal(isSwipeUp(60, 10), true);
  assert.equal(isSwipeUp(30, 0), false);
  assert.equal(isSwipeUp(60, 50), false);
  assert.equal(isSwipeUp(-60, 0), false);
});
