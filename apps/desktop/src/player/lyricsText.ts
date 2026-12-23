// 歌詞の文字を、画面に出す形にそろえる。

/** 改行の書き方をそろえ、前後の空行を除く（1 行目の字下げは残す）。中身が無ければ null */
export function tidyLyrics(text: string | null): string | null {
  return text?.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd() || null;
}
