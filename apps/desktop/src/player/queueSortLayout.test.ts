// キューの並び替えの計算（どこに入れるか、ほかの行をどれだけずらすか）のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSort, type FlowItem } from "./queueSortLayout.ts";

const flow = (...kinds: [FlowItem["kind"], number | null][]): FlowItem[] =>
  kinds.map(([kind, id], i) => ({ top: i * 10, height: 10, kind, id }));
const rows = flow(["row", 0], ["row", 1], ["row", 2], ["row", 3], ["row", 4]);
const grab = (items: FlowItem[], ...indices: number[]) => items.map((_, i) => indices.includes(i));

test("動かしていないときは、どの行をつかんでも、並びも場所も変わらない", () => {
  for (const i of [0, 1, 2, 3, 4]) {
    const plan = planSort(rows, grab(rows, i), rows[i].top)!;
    assert.deepEqual(plan.shifts, [0, 0, 0, 0, 0]);
    assert.equal(plan.slotTop, rows[i].top);
  }
});

test("行の高さの半分を越えたところで、隣と入れ替わる", () => {
  assert.deepEqual(planSort(rows, grab(rows, 1), 14)!.shifts, [0, 0, 0, 0, 0]);
  const plan = planSort(rows, grab(rows, 1), 16)!;
  assert.deepEqual([plan.targetId, plan.after, plan.slotTop], [3, false, 20]);
  assert.deepEqual(plan.shifts, [0, 0, -10, 0, 0]);
});

test("いちばん上・いちばん下より外へ持っていくと、先頭・末尾に入る", () => {
  const top = planSort(rows, grab(rows, 2), -50)!;
  assert.deepEqual([top.targetId, top.after, top.shifts], [0, false, [10, 10, 0, 0, 0]]);
  const bottom = planSort(rows, grab(rows, 2), 500)!;
  assert.deepEqual([bottom.targetId, bottom.after, bottom.shifts], [4, true, [0, 0, 0, -10, -10]]);
});

test("離れた複数の行は、まとめて 1 か所に入る", () => {
  const plan = planSort(rows, grab(rows, 0, 3), 21)!; // 行 1・2 の後ろ、行 4 の前
  assert.deepEqual([plan.targetId, plan.after, plan.slotTop], [4, false, 20]);
  assert.deepEqual(plan.shifts, [0, -10, -10, 0, 0]);
});

// 再生済み（0）、「再生中」の見出し、今の曲（9）、「次に再生」の見出し、次の曲（1）
const queue = flow(["row", 0], ["label", null], ["current", 9], ["label", null], ["row", 1]);

test("次の曲を今の曲より前へ動かすと、「再生中」の見出しの上（再生済みの末尾）に入る", () => {
  const plan = planSort(queue, grab(queue, 4), 11)!;
  assert.deepEqual([plan.targetId, plan.after, plan.slotTop], [9, false, 10]);
  assert.deepEqual(plan.shifts, [0, 10, 10, 10, 0]);
});

test("再生済みの曲を次に再生の先頭へ動かすと、「次に再生」の見出しの下に入る", () => {
  const plan = planSort(queue, grab(queue, 0), 31)!;
  assert.deepEqual([plan.targetId, plan.after, plan.slotTop], [1, false, 30]);
  assert.deepEqual(plan.shifts, [0, -10, -10, -10, 0]);
});

test("次に再生が空でも、再生済みの曲を「次に再生」の見出しの下へ入れられる", () => {
  const empty = flow(["row", 0], ["label", null], ["current", 9], ["label", null], ["note", null]);
  const plan = planSort(empty, grab(empty, 0), 30)!;
  assert.deepEqual([plan.targetId, plan.after, plan.slotTop], [9, true, 30]);
  assert.deepEqual(plan.shifts, [0, -10, -10, -10, 0]);
});

test("つかんだ行しか無いときは、入れる場所が無い", () => {
  assert.equal(planSort(rows.slice(0, 1), [true], 5), null);
});
