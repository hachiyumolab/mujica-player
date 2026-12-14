import assert from "node:assert/strict";
import test from "node:test";
import { enqueueWork, isWorking } from "./workQueue";

test("列：あとから足した処理は、前の処理が終わってから始まる。失敗しても次は流れる", async () => {
  const log: string[] = [];
  let release!: () => void;
  const first = enqueueWork(async () => {
    log.push("1 開始");
    await new Promise<void>((ok) => { release = ok; });
    log.push("1 終了");
    throw new Error("失敗");
  });
  const second = enqueueWork(async () => {
    log.push("2 開始");
    return 2;
  });
  await Promise.resolve();
  assert.equal(isWorking(), true);
  assert.deepEqual(log, ["1 開始"]); // 2 は待っている
  release();
  await assert.rejects(first);
  assert.equal(await second, 2);
  assert.deepEqual(log, ["1 開始", "1 終了", "2 開始"]);
  assert.equal(isWorking(), false);
});
