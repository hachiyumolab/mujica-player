// 歌詞の文字を、画面に出す形にそろえる。

/** 改行の書き方をそろえ、前後の空行を除く（1 行目の字下げは残す）。中身が無ければ null */
export function tidyLyrics(text: string | null): string | null {
  return text?.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd() || null;
}

export type LyricLine = { time: number; text: string };

const STAMP = /\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/g;

/** 歌詞の各行を、書かれた順に読む。時刻の無い行は time が null。時刻が 1 つでもあれば、曲名などの見出し（[ti:…]）は除く */
export function lrcRows(text: string): { time: number | null; text: string }[] {
  // [offset:ミリ秒] が正なら、歌詞を早く出す
  const offset = Number(/^\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] ?? 0) / 1000;
  const rows: { time: number | null; text: string }[] = [];
  for (const row of text.split("\n")) {
    const head = /^\s*((?:\[\d+:\d{1,2}(?:[.:]\d+)?\]\s*)+)(.*)$/.exec(row);
    if (!head) {
      rows.push({ time: null, text: row });
      continue;
    }
    const body = head[2].replace(/<\d+:\d{1,2}(?:[.:]\d+)?>/g, "").trim(); // 単語ごとの時刻は使わない
    for (const [, minutes, seconds, fraction = "0"] of head[1].matchAll(STAMP)) {
      rows.push({ time: Math.max(0, Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction}`) - offset), text: body });
    }
  }
  return rows.some((row) => row.time !== null) ? rows.filter((row) => row.time !== null || !/^\s*\[[a-z#]+:.*\]\s*$/i.test(row.text)) : rows;
}

/** LRC（行の頭に [分:秒.百分の一秒]）を、時刻順の行にする。時刻が 1 つも無ければ null（ふつうの歌詞） */
export function parseLrc(text: string): LyricLine[] | null {
  const lines = lrcRows(text).filter((row): row is LyricLine => row.time !== null);
  return lines.length ? lines.sort((a, b) => a.time - b.time) : null;
}
