// 長い曲の表で、どの行を描くかの計算（useRowWindow.ts）。
export type RowWindow = { start: number; end: number; rowHeight: number }; // end は含まない

export const DRAW_ALL_ROWS = 300; // これ以下の表は、全部の行を描く
const OVERSCAN = 40; // 見えている範囲の前後に、余分に描く行数（速く送っても、空白が見えにくいように）
const STEP = 20; // この行数ごとに区切る（1 行動くたびに描き直さないように）

export const FIRST_WINDOW: RowWindow = { start: 0, end: 100, rowHeight: 56 }; // 行の高さは、描いたあとに実際の値へ直す

// above：表の上端より上に隠れた高さ、view：見えている高さ。held：行を押さえている間は、描いた行を減らさない
export function windowAt(cur: RowWindow, { above, view, rowHeight, total, held }: { above: number; view: number; rowHeight: number; total: number; held: boolean }): RowWindow {
  const first = Math.min(total, Math.max(0, Math.floor(above / rowHeight)));
  const last = Math.min(total, Math.max(0, Math.ceil((above + view) / rowHeight)));
  let start = Math.max(0, Math.floor((first - OVERSCAN) / STEP) * STEP);
  let end = Math.ceil((last + OVERSCAN) / STEP) * STEP;
  if (held) {
    start = Math.min(start, cur.start);
    end = Math.max(end, cur.end);
  }
  return start === cur.start && end === cur.end && rowHeight === cur.rowHeight ? cur : { start, end, rowHeight };
}

// 実際に描く範囲
export function drawnRows({ start, end }: RowWindow, total: number): { start: number; end: number } {
  if (total <= DRAW_ALL_ROWS) return { start: 0, end: total };
  return { start: Math.min(start, total), end: Math.min(end, total) };
}
