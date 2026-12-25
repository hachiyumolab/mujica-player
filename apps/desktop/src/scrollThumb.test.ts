import { test } from "node:test";
import assert from "node:assert/strict";
import { scrollForThumb, thumbMetrics } from "./scrollThumb";

test("つまみ：長い一覧でもつかめる長さを残し、先頭と最後で端にそろう", () => {
  const at = (scrolled: number) => thumbMetrics({ view: 600, content: 150_000, scrolled });
  assert.equal(at(0).length, 48);
  assert.equal(at(0).offset, 0);
  assert.equal(at(149_400).offset, 552);
  assert.equal(at(-80).offset, 0); // 端で弾んでいる間も、外へ出ない
  assert.equal(at(149_500).offset, 552);
});

test("つまみ：収まっているときは出さない", () => {
  assert.equal(thumbMetrics({ view: 600, content: 600, scrolled: 0 }).needed, false);
  assert.equal(thumbMetrics({ view: 600, content: 700, scrolled: 0 }).needed, true);
});

test("つまみ：動かした位置とスクロールの位置が、行き来しても変わらない", () => {
  const m = thumbMetrics({ view: 600, content: 150_000, scrolled: 40_000 });
  assert.ok(Math.abs(scrollForThumb(m, m.offset) - 40_000) < 0.001);
  assert.equal(scrollForThumb(m, 9999), m.max);
  assert.equal(scrollForThumb(m, -5), 0);
});
