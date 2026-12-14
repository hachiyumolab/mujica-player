// ゲームの記録を、サーバーと合わせる（F25）。サーバーを使っていないときは何もしない。
import { resetGameRecords, syncGameRecords } from "../qiDrive/client";
import { clearRecords, loadEpoch, mergeRecords, recordsToSend, saveEpoch } from "./gameRecords";

const BATCH = 1000; // サーバーが一度に受け取る数
const PREFIX = "server:"; // サーバーのライブラリの名前の先頭

/** 合わせて、この端末の記録が変わったら true。つながらないときは false（次の機会に合わせる） */
export async function syncGame(scope: string): Promise<boolean> {
  if (!scope.startsWith(PREFIX)) return false;
  const baseUrl = scope.slice(PREFIX.length);
  try {
    const known = loadEpoch(scope);
    const mine = recordsToSend(scope);
    let reply = await syncGameRecords(baseUrl, mine.slice(0, BATCH), known);
    const reset = known !== undefined && reply.epoch !== undefined && reply.epoch !== known;
    // ほかの端末がリセットした。送った記録は受け取られていないので、この端末の記録を捨てて、サーバーの状態に合わせる
    if (!reset) {
      for (let sent = BATCH; sent < mine.length; sent += BATCH) {
        reply = await syncGameRecords(baseUrl, mine.slice(sent, sent + BATCH), known);
      }
    }
    if (reset) clearRecords(scope);
    if (reply.epoch !== undefined) saveEpoch(scope, reply.epoch);
    return mergeRecords(scope, reply.records) || reset;
  } catch {
    return false;
  }
}

/**
 * ゲームの記録をリセットする。サーバーを使っているときは、サーバーの記録も消す（消せなかったら、端末の記録も消さずに失敗にする。
 * 端末だけ消しても、次の同期でサーバーから戻ってくるため）。ほかの端末の記録は、次の同期で消える
 */
export async function resetGame(scope: string): Promise<void> {
  if (scope.startsWith(PREFIX)) {
    const reply = await resetGameRecords(scope.slice(PREFIX.length));
    if (reply.epoch !== undefined) saveEpoch(scope, reply.epoch);
  }
  clearRecords();
}
