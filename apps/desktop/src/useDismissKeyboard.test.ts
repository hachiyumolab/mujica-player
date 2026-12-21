import assert from "node:assert/strict";
import test from "node:test";
import { isVerticalDrag } from "./useDismissKeyboard";

test("キーボードを閉じる払い：縦に 10px 以上、動かしたときだけ（上下どちらも）", () => {
  assert.equal(isVerticalDrag(0, 40), true);
  assert.equal(isVerticalDrag(3, -40), true);
  assert.equal(isVerticalDrag(0, 9), false); // 指のぶれ
  assert.equal(isVerticalDrag(40, 12), false); // 横の払い（戻る・曲送り）
  assert.equal(isVerticalDrag(20, 20), false); // 斜め
});
