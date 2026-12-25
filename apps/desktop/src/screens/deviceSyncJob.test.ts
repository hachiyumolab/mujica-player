import assert from "node:assert/strict";
import test from "node:test";
import { runEach, stopSyncJob } from "./deviceSyncJob";

const texts = { progress: () => "", finished: () => "" };

test("失敗した曲があっても、残りを続ける", async () => {
  const seen: number[] = [];
  await runEach([1, 2, 3], async (n) => { seen.push(n); if (n === 2) throw new Error("失敗"); }, texts);
  assert.deepEqual(seen, [1, 2, 3]);
});

test("中止すると、処理中の曲を終えて止まり、次に始めるときは最初から動く", async () => {
  const seen: number[] = [];
  await runEach([1, 2, 3], async (n) => { seen.push(n); if (n === 2) stopSyncJob(); }, texts);
  assert.deepEqual(seen, [1, 2]);
  await runEach([4, 5], async (n) => { seen.push(n); }, texts);
  assert.deepEqual(seen, [1, 2, 4, 5]);
});
