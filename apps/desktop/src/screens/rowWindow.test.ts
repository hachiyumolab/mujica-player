import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnRows, FIRST_WINDOW, windowAt } from "./rowWindow";

const at = (above: number, held = false, cur = FIRST_WINDOW) => windowAt(cur, { above, view: 560, rowHeight: 56, total: 2586, held });

test("長い表：見えている行を必ず含み、最後まで届く", () => {
  for (const row of [0, 7, 300, 1234, 2576]) {
    const { start, end } = drawnRows(at(row * 56), 2586);
    assert.ok(start <= row && end >= Math.min(2586, row + 10), `${row}: ${start}〜${end}`);
    assert.ok(end - start <= 140);
  }
  assert.equal(drawnRows(at(2576 * 56), 2586).end, 2586);
});

test("長い表：少し動いただけでは描き直さず、押さえている間は減らさない", () => {
  const cur = at(1000 * 56);
  assert.equal(at(1001 * 56, false, cur), cur);
  const held = at(1100 * 56, true, cur);
  assert.equal(held.start, cur.start);
  assert.ok(held.end > cur.end);
});

test("短い表は、全部の行を描く", () => {
  assert.deepEqual(drawnRows({ start: 200, end: 280, rowHeight: 56 }, 290), { start: 0, end: 290 });
});
