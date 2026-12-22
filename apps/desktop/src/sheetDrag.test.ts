import assert from "node:assert/strict";
import test from "node:test";
import { addSample, closesSheet, type SheetSample } from "./sheetDrag";

const drag = (...points: [number, number][]) => points.reduce<SheetSample[]>((list, [y, at]) => addSample(list, { y, at }), []);

test("ゆっくり下げたときは、高さの 4 分の 1 を超えたら閉じる", () => {
  assert.equal(closesSheet(90, 400, drag([0, 0], [90, 900])), false);
  assert.equal(closesSheet(110, 400, drag([0, 0], [110, 1100])), true);
});

test("速く払えば、短くても閉じる。上へ払ったときと、動いていないときは閉じない", () => {
  assert.equal(closesSheet(40, 400, drag([0, 0], [40, 40])), true);
  assert.equal(closesSheet(40, 400, drag([80, 0], [40, 40])), false);
  assert.equal(closesSheet(0, 400, drag([0, 0], [40, 40])), false);
});

test("速さは、離す直前の動きだけで測る", () => {
  const slowThenFast = drag([0, 0], [1, 1000], [2, 1010], [12, 1020], [24, 1030], [36, 1040], [48, 1050], [60, 1060]);
  assert.equal(closesSheet(60, 400, slowThenFast), true);
});
