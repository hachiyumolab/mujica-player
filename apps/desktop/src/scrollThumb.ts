// スクロールバーのつまみの、大きさと位置の計算（OverlayScrollbar.tsx）。
const MIN_LENGTH = 48; // 長い一覧でも、つかめる大きさを残す

export type ThumbMetrics = {
  needed: boolean; // 中身が収まりきらず、つまみが要るか
  max: number; // スクロールできる長さ
  length: number; // つまみの長さ
  offset: number; // 見えている範囲の端から、つまみまでの距離
  room: number; // つまみが動ける長さ
};

export function thumbMetrics({ view, content, scrolled }: { view: number; content: number; scrolled: number }): ThumbMetrics {
  const max = Math.max(0, content - view);
  const length = Math.min(view, Math.max(MIN_LENGTH, Math.round((view / content) * view)));
  const room = Math.max(0, view - length);
  // 端で弾んでいる間（0 より前・最後より後ろ）も、つまみは範囲の中に留める
  const at = Math.min(max, Math.max(0, scrolled));
  return { needed: content > view + 1, max, length, offset: max > 0 ? (at / max) * room : 0, room };
}

// つまみをこの位置まで動かしたときの、スクロールの位置
export function scrollForThumb({ max, room }: ThumbMetrics, offset: number): number {
  return room > 0 ? Math.min(max, Math.max(0, (offset / room) * max)) : 0;
}
