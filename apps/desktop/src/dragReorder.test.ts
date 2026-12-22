import assert from "node:assert/strict";
import { test } from "node:test";
import { dragScrollSpeed } from "./dragReorder";

test("表の端に近いほどスクロールが速く、表の外では止まる", () => {
  const speed = (y: number) => dragScrollSpeed(y, 100, 500);
  assert.ok(speed(105) < speed(150) && speed(150) < 0);
  assert.ok(speed(495) > speed(450) && speed(450) > 0);
  assert.equal(speed(300), 0);
  assert.equal(speed(99), 0);
  assert.equal(speed(501), 0);
});
