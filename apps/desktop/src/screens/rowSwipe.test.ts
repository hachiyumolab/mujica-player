import assert from "node:assert/strict";
import test from "node:test";
import { SWIPE_LABEL_PX, swipeStage } from "./rowSwipe";

test("行のスワイプ：届くまでは何もせず、短く払うと 1 つ目、深く払うと 2 つ目の操作になる", () => {
  assert.equal(swipeStage(0, 2), -1);
  assert.equal(swipeStage(SWIPE_LABEL_PX - 1, 2), -1);
  assert.equal(swipeStage(SWIPE_LABEL_PX, 2), 0);
  assert.equal(swipeStage(SWIPE_LABEL_PX * 2 - 1, 2), 0);
  assert.equal(swipeStage(SWIPE_LABEL_PX * 2, 2), 1);
  assert.equal(swipeStage(SWIPE_LABEL_PX * 9, 2), 1); // どこまで払っても、最後の操作のまま
});

test("行のスワイプ：操作が 1 つの向きは、深く払っても変わらない。逆へ戻したら何もしない", () => {
  assert.equal(swipeStage(SWIPE_LABEL_PX * 3, 1), 0);
  assert.ok(swipeStage(-SWIPE_LABEL_PX, 1) < 0);
});
