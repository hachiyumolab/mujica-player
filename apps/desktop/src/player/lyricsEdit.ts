// 歌詞の編集の計算（時刻を付ける・ずらす・文字を直す・LRC に書き出す）。画面とは切り離した、ただの計算。
import { lrcRows, tidyLyrics } from "./lyricsText";

/** 1 行。time は歌い出しの秒（まだ付けていなければ null）。文字が空で時刻のある行は「間奏」（次の行まで歌詞を出さない） */
export type EditLine = { text: string; time: number | null };
/** 編集中の歌詞。cur は選んでいる行（次に時刻を付ける行か、時刻を直している行）。無ければ -1 */
export type LyricsDoc = { lines: EditLine[]; cur: number };

const round = (seconds: number) => Math.max(0, Math.round(seconds * 100) / 100); // LRC は 100 分の 1 秒まで
const sung = (line: EditLine) => line.text.trim() !== "";

/** from より後ろで、次の歌詞の行（空の行は飛ばす）。無ければ -1 */
const nextSung = (lines: EditLine[], from: number) => lines.findIndex((line, i) => i > from && sung(line));
/** cur の 1 つ前の歌詞の行。cur が無ければ最後の行。無ければ -1 */
export function previousSung({ lines, cur }: LyricsDoc): number {
  for (let i = (cur < 0 ? lines.length : cur) - 1; i >= 0; i--) if (sung(lines[i])) return i;
  return -1;
}
/** line より前で、最後に付いている時刻（間奏を含む）。無ければ null。時刻の無い行は、ここから聴くと歌い出しに間に合う */
export const timeBefore = ({ lines }: LyricsDoc, line: number) =>
  lines.slice(0, line).reduce<number | null>((last, { time }) => time ?? last, null);
const firstUntimed = (lines: EditLine[]) => lines.findIndex((line) => sung(line) && line.time === null);
const withTimes = (lines: EditLine[], timeOf: (line: EditLine, i: number) => number | null) => lines.map((line, i) => ({ ...line, time: timeOf(line, i) }));

/** 歌詞の文字（LRC か、時刻の無い歌詞）を、編集できる形にする */
export function docFrom(text: string | null): LyricsDoc {
  const rows = lrcRows(tidyLyrics(text) ?? "").map((row) => ({ ...row, time: row.time === null ? null : round(row.time) }));
  // 同じ行を何度も歌う書き方（[..][..]歌詞）は書かれた順では時刻が前後するので、時刻順に並べる。時刻の無い行は、直前の行に付いていく
  let last = 0;
  const lines = rows
    .map((line) => ({ line, at: (last = line.time ?? last) }))
    .sort((a, b) => a.at - b.at)
    .map(({ line }) => line);
  if (lines.length === 1 && !sung(lines[0])) return { lines: [], cur: -1 };
  // 次の行と同じ時刻の空の行は、書き出しのときに付けた段落の区切り。間奏ではないので、時刻の無い行に戻す
  const plain = withTimes(lines, (line, i) => (!sung(line) && line.time === lines.slice(i).find(sung)?.time ? null : line.time));
  return { lines: plain, cur: firstUntimed(plain) };
}

const stampOf = (seconds: number) => {
  const c = Math.round(seconds * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return `[${two(Math.floor(c / 6000))}:${two(Math.floor((c % 6000) / 100))}.${two(c % 100)}]`;
};

/** LRC にする。空の行には次の行の時刻を付ける（表示の側は、時刻の無い行を出さないため）。時刻が 1 つも無ければ、文字だけ */
export function toLrc(lines: EditLine[]): string {
  return tidyLyrics(lines.map((line, i) => {
    const time = line.time ?? (sung(line) ? null : lines.slice(i).find((next) => next.time !== null)?.time ?? null);
    return (time === null ? "" : stampOf(time)) + line.text.trim();
  }).join("\n")) ?? "";
}

/**
 * 次に時刻を付ける行。時刻のある行を選んで直している間は、そのあとの、まだ付けていない行（後ろに無ければ、最初の付けていない行）。
 * 直した行を選んだまま続きを付けても、直した時刻を上書きしないため。全部付いていれば -1
 */
export function targetOf({ lines, cur }: LyricsDoc): number {
  const after = lines.findIndex((line, i) => i >= cur && sung(line) && line.time === null);
  return after < 0 ? firstUntimed(lines) : after;
}

/** 次の行に時刻を付けて、その次へ進む */
export function stamp(doc: LyricsDoc, time: number): LyricsDoc {
  const cur = targetOf(doc);
  const lines = withTimes(doc.lines, (line, i) => (i === cur ? round(time) : line.time));
  return { lines, cur: targetOf({ lines, cur }) };
}

/** 1 行戻る：前の行の時刻を消して選び直す。間の間奏の時刻も消す（付け直した時刻と前後しないように） */
export function stepBack(doc: LyricsDoc): LyricsDoc {
  const target = previousSung(doc);
  if (target < 0) return doc;
  const end = doc.cur < 0 ? doc.lines.length : doc.cur;
  return { lines: withTimes(doc.lines, (line, i) => (i >= target && i < end ? null : line.time)), cur: target };
}

/** 間奏：歌っている行のすぐ後ろの空の行に時刻を付ける。空の行が無ければ足す */
export function interlude({ lines, cur }: LyricsDoc, time: number): LyricsDoc {
  const singing = lineAt(lines, time);
  const blank = [singing, singing + 1].find((i) => lines[i] && !sung(lines[i]));
  if (blank !== undefined) return { lines: withTimes(lines, (line, i) => (i === blank ? round(time) : line.time)), cur };
  const at = singing + 1;
  return { lines: [...lines.slice(0, at), { text: "", time: round(time) }, ...lines.slice(at)], cur: cur < at ? cur : cur + 1 };
}

/** 選んでいる行（rest なら、そこから後ろすべて）の時刻をずらす */
export function nudge({ lines, cur }: LyricsDoc, delta: number, rest: boolean): LyricsDoc {
  return { lines: withTimes(lines, (line, i) => (line.time !== null && (i === cur || (rest && i > cur)) ? round(line.time + delta) : line.time)), cur };
}

/** 選んでいる行の時刻を消す */
export function clearTime({ lines, cur }: LyricsDoc): LyricsDoc {
  return { lines: withTimes(lines, (line, i) => (i === cur ? null : line.time)), cur: sung(lines[cur]) ? cur : nextSung(lines, cur) };
}

export function clearAllTimes({ lines }: LyricsDoc): LyricsDoc {
  return { lines: withTimes(lines, () => null), cur: nextSung(lines, -1) };
}

/** 文字を書き換える。変えていない行の時刻は残し、書き直した行は、前の行と対応が付くときだけ時刻を引き継ぐ */
export function retext({ lines: old }: LyricsDoc, text: string): LyricsDoc {
  const texts = text.replace(/\r\n?/g, "\n").split("\n");
  if (/^\s*\[\d+:\d{1,2}(?:[.:]\d+)?\]/m.test(text)) return docFrom(text); // LRC を貼り付けた
  const lines: EditLine[] = text ? texts.map((line) => ({ text: line, time: null })) : [];
  // 前後の同じ行を先に対応させ、残りだけを最長共通部分列で比べる
  let head = 0;
  while (head < old.length && head < lines.length && old[head].text === lines[head].text) lines[head].time = old[head++].time;
  let a = old.length, b = lines.length;
  while (a > head && b > head && old[a - 1].text === lines[b - 1].text) lines[--b].time = old[--a].time;
  const n = a - head, m = b - head;
  // shortcut: 書き換えた範囲が大きすぎるときは、行を比べない（時刻は消える）。2,000 行を超える歌詞を扱うなら直す
  if (n * m <= 4_000_000) {
    const same = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      same[i][j] = old[head + i].text === lines[head + j].text ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
    }
    let i = 0, j = 0, p = 0, q = 0; // p・q：まだ対応が決まっていない範囲の始まり
    const pairRewritten = () => {
      // 行数が同じ（書き直した）か、1 行を分けた・1 行にまとめたとき
      if (i - p !== j - q && i - p !== 1 && j - q !== 1) return;
      for (let k = 0; k < Math.min(i - p, j - q); k++) lines[head + q + k].time = old[head + p + k].time;
    };
    while (i < n && j < m) {
      if (old[head + i].text === lines[head + j].text) {
        pairRewritten();
        lines[head + j++].time = old[head + i++].time;
        p = i;
        q = j;
      } else if (same[i + 1][j] >= same[i][j + 1]) i++;
      else j++;
    }
    i = n;
    j = m;
    pairRewritten();
  }
  return { lines, cur: firstUntimed(lines) };
}

/** 前の行より早い時刻の行の番号 */
export function disordered(lines: EditLine[]): Set<number> {
  const found = new Set<number>();
  let latest = -1;
  lines.forEach(({ time }, i) => {
    if (time === null) return;
    if (time < latest) found.add(i);
    else latest = time;
  });
  return found;
}

/** 歌詞の行の数と、そのうち時刻の付いた数 */
export function progressOf(lines: EditLine[]): { done: number; total: number } {
  const all = lines.filter(sung);
  return { done: all.filter((line) => line.time !== null).length, total: all.length };
}

/** 保存できるか：全部の行に時刻が付いているか、1 つも付いていない（途中で保存すると、時刻の無い行が表示されない） */
export function savable(lines: EditLine[]): boolean {
  const { done, total } = progressOf(lines);
  const timed = lines.some((line) => line.time !== null);
  return total > 0 && disordered(lines).size === 0 && (timed ? done === total : true);
}

/** seconds の時点で歌っている行（間奏を含む）。まだ始まっていなければ -1 */
export const lineAt = (lines: EditLine[], seconds: number) =>
  lines.reduce((found, line, i) => (line.time !== null && line.time <= seconds ? i : found), -1);
