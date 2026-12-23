// 再生の順番を決める小さな関数と、時間の書き方。ライブラリの画面から使う。
// 戻り値の null は「その方向には曲がない」（一覧の端）を表す。
import { t } from "../i18n";

// 次の曲の添字を返す。何も選ばれていない（i < 0）なら先頭。端なら null。
export function nextIndex(i: number, length: number): number | null {
  if (length <= 0) return null;
  if (i < 0) return 0;
  return i + 1 < length ? i + 1 : null;
}

// 前の曲の添字を返す。何も選ばれていない（i < 0）や先頭なら null。
export function prevIndex(i: number, length: number): number | null {
  if (length <= 0 || i <= 0) return null;
  return Math.min(i, length) - 1;
}

// 秒を「分:秒」の表示にする（例：214 → "3:34"）。負の値は 0 とみなす。
export function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// 曲の長さの合計を「1時間 5分」「31分」のように表す（言語に合わせる）
export function formatTotal(sec: number): string {
  const min = Math.round(sec / 60);
  if (min < 60) return t("lib.durationMin", { min });
  return t("lib.durationHour", { hours: Math.floor(min / 60), min: min % 60 });
}
