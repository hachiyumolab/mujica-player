// リズムゲームの記録は、既存のゲームの同期とバックアップの仕組みを利用する。
import { addToBoard, loadBoard, loadRecords, saveIfBest, type GameRecords } from "../gameRecords";
import { syncGame } from "../gameSync";
import type { createPlay } from "./judge";

export type RhythmDifficulty = "EASY" | "NORMAL" | "HARD" | "EXTREME";

const prefixOf = (scope: string, serverId: string, difficulty: RhythmDifficulty) =>
  [scope, "rhythm", difficulty, `${serverId}:`].join("\u0001");

export const rhythmRecordKey = (scope: string, serverId: string, difficulty: RhythmDifficulty, version: number) =>
  `${prefixOf(scope, serverId, difficulty)}${version}`;

/** 選曲画面用に、曲ごとの最新譜面のベストスコアを一度に取得する。 */
export function rhythmBests(scope: string, difficulty: RhythmDifficulty, records: GameRecords = loadRecords()): Map<string, number> {
  const prefix = [scope, "rhythm", difficulty, ""].join("\u0001");
  const latest = new Map<string, number>();
  const bests = new Map<string, number>();
  for (const [key, record] of Object.entries(records)) {
    if (!key.startsWith(prefix)) continue;
    const name = key.slice(prefix.length);
    const separator = name.lastIndexOf(":");
    if (separator < 1) continue;
    const serverId = name.slice(0, separator);
    const version = Number(name.slice(separator + 1));
    if (!Number.isInteger(version) || version <= (latest.get(serverId) ?? -1)) continue;
    latest.set(serverId, version);
    bests.set(serverId, record.correct);
  }
  return bests;
}

/** 譜面をまだ読み込んでいない曲では、保存された最新の譜面のベストを表示する。 */
export function rhythmBest(scope: string, serverId: string, difficulty: RhythmDifficulty, version?: number, records: GameRecords = loadRecords()): number | null {
  if (version !== undefined) return records[rhythmRecordKey(scope, serverId, difficulty, version)]?.correct ?? null;
  return rhythmBests(scope, difficulty, records).get(serverId) ?? null;
}

/** 曲を最後まで遊んだときに呼ぶ。譜面のバージョンごとに記録を分ける。 */
export function saveRhythmResult(
  scope: string, serverId: string, difficulty: RhythmDifficulty, version: number,
  result: ReturnType<ReturnType<typeof createPlay>["result"]>, duration: number,
): boolean {
  const key = rhythmRecordKey(scope, serverId, difficulty, version);
  const record = {
    rule: "rhythm" as const,
    correct: result.score,
    answered: 1_000_000,
    planned: result.maxCombo,
    totalSec: duration,
    cleared: result.fullCombo,
  };
  // 同じ回を自己ベストと上位10件の両方に入れても、同期では1件として扱う。
  const now = Date.now();
  addToBoard(key, record, now);
  const best = saveIfBest(key, record, now);
  void syncGame(scope);
  return best;
}

/** 選んだ譜面の上位10件を返す。 */
export function rhythmBoard(scope: string, serverId: string, difficulty: RhythmDifficulty, version: number) {
  return loadBoard(rhythmRecordKey(scope, serverId, difficulty, version));
}
