import assert from "node:assert/strict";
import test from "node:test";
import { backSwipeAxis, commitsBack, isBackSwipe, startsAtBackEdge } from "./backSwipe";

test("戻る操作は、画面の左端からだけ始まる", () => {
  assert.equal(startsAtBackEdge(0), true);
  assert.equal(startsAtBackEdge(24), true);
  assert.equal(startsAtBackEdge(25), false);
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

test("指を離したとき：幅の 3 割まで引いたか、速く払ったときだけ戻る", () => {
  assert.equal(commitsBack(120, 0, 0, 390), true); // 3 割（117px）を超えた
  assert.equal(commitsBack(100, 0, 0.1, 390), false); // 引きが足りず、遅い → 元の位置へ戻る
  assert.equal(commitsBack(70, 5, 0.6, 390), true); // 短くても、速く払った
  assert.equal(commitsBack(40, 0, 0.9, 390), false); // 速くても、56px に届かない（指のぶれ）
  assert.equal(commitsBack(200, 180, 0.9, 390), false); // 斜めすぎる
});
