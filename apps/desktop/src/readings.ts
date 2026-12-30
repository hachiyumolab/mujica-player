// 読みでの一致：漢字の読みと、英語のカタカナ読みで、名前が検索語に合うかを調べる。
// 正しい読みを 1 つに決めず、ありうる読みをすべて通す（雨音 → あめおと・あまおと・あめおん）。
// 表（readings/）は公開されている辞書から作ったもので、作り方は scripts/readings/build.py。Android も同じ表と規則を使う。

type Edge = [kana: string, to: number, name?: boolean]; // name は、人名だけに使う読み
// 名前を、読みの道に分けたもの。edges[i] は、i 番目から進める読みと行き先。starts は、読み始めてよい場所（先頭が最初）
export type ReadingPaths = { edges: Edge[][]; starts: number[]; end: number };

type Tables = { kanji: Map<string, string>; english: Map<string, string>; sounds: Map<string, string> };
let tables: Tables | null = null;

const toMap = (text: string) => new Map(text.split("\n").filter(Boolean).map((line) => line.split("\t") as [string, string]));

export function setReadings(texts: Record<keyof Tables, string>) {
  tables = { kanji: toMap(texts.kanji), english: toMap(texts.english), sounds: toMap(texts.sounds) };
}
// 表は大きいので、最初に検索したときに読み込む。読めなかったら（通信の失敗など）、次の検索でもう一度試す
let loading: Promise<void> | null = null;
export function loadReadings(): Promise<void> {
  loading ??= Promise.all([import("./readings/kanji.txt?raw"), import("./readings/english.txt?raw"), import("./readings/sounds.txt?raw")])
    .then(([kanji, english, sounds]) => setReadings({ kanji: kanji.default, english: english.default, sounds: sounds.default }))
    .catch(() => { loading = null; });
  return loading;
}

export const readingsReady = () => tables !== null;

const isLatin = (piece: string) => /^[a-z]/.test(piece);
const LONGEST_WORD = 5; // 熟語の表（今日・大人など）の、いちばん長い言葉の字数

// 英単語の音を、かなの候補の並びにする。辞書に無い言葉は、ローマ字として最後まで読めるか、
// 辞書にある 2 つの言葉をつないだもの（starriver）のときだけ読む
function soundsOf(word: string, { english, sounds }: Tables): string[][] {
  const known = (part: string) => {
    const codes = english.get(part)?.split(",")[0];
    return codes ? [...codes].map((code) => sounds.get(code)!.split(",")) : null;
  };
  return known(word) ?? romajiOf(word, sounds) ?? Array.from({ length: Math.max(word.length - 5, 0) }, (_, i) => i + 3)
    .flatMap((cut) => { const [a, b] = [known(word.slice(0, cut)), known(word.slice(cut))]; return a && b ? [[...a, ...b]] : []; })[0] ?? [];
}

function romajiOf(word: string, sounds: Tables["sounds"]): string[][] | null {
  const out: string[][] = [];
  for (let i = 0; i < word.length;) {
    const size = [3, 2, 1].find((n) => i + n <= word.length && sounds.has(word.slice(i, i + n)));
    if (size) out.push([sounds.get(word.slice(i, i + size))!]);
    else if (word[i] === word[i + 1]) out.push(["つ"]); // 重ねた子音は「っ」
    else return null;
    i += size ?? 1;
  }
  return out;
}

// pieces は、名前を英単語とそれ以外に分け、表記ゆれをそろえたもの
export function readingPaths(pieces: string[]): ReadingPaths | null {
  if (!tables) return null;
  const edges: Edge[][] = [[]];
  const starts: number[] = [];
  let at = 0;
  for (const piece of pieces) {
    if (!piece) continue;
    const sounds = isLatin(piece) ? soundsOf(piece, tables) : [];
    const end = at + (isLatin(piece) ? Math.max(sounds.length, 1) : piece.length);
    while (edges.length <= end) edges.push([]);
    starts.push(at);
    if (isLatin(piece)) {
      edges[at].push([piece, end]);
      for (const kana of tables.english.get(piece)?.split(",").slice(1) ?? []) edges[at].push([kana, end]); // 決まった書き方（ラジオ）
      sounds.forEach((kana, i) => kana.forEach((k) => edges[at + i].push([k, at + i + 1])));
    } else {
      for (let i = 0; i < piece.length; i++) {
        edges[at + i].push([piece[i], at + i + 1]);
        for (let n = 1; n <= LONGEST_WORD && i + n <= piece.length; n++) {
          const kana = tables.kanji.get(piece.slice(i, i + n));
          if (!kana) continue;
          if (n === 1 && i > 0) starts.push(at + i);
          for (const k of kana.split(",")) edges[at + i].push(k[0] === "*" ? [k.slice(1), at + i + n, true] : [k, at + i + n]);
        }
      }
    }
    at = end;
  }
  return { edges, starts, end: at };
}

// at から読んで、needle の from 文字目以降を最後まで読み切れる場所（途中で読み切ったときは -1、読めなければ null）
function read(paths: ReadingPaths, at: number, needle: string, from: number): number | null {
  if (from === needle.length) return at;
  let partial: number | null = null;
  for (const [kana, to, name] of paths.edges[at]) {
    // 人名だけに使う読みは数が多いので、ほかの字の読みとつながったときだけ通す（「かな」で「中」を出さない）
    if (name && (needle.length < 3 || kana.length >= needle.length)) continue;
    if (needle.startsWith(kana, from)) {
      const end = read(paths, to, needle, from + kana.length);
      if (end === paths.end) return end;
      partial ??= end;
    } else if (kana.startsWith(needle.slice(from))) partial ??= -1;
  }
  return partial;
}

export const READING = { whole: 0, start: 1, inside: 2, none: 3 } as const;

// 読みの一致の強さ。1 文字だけの検索語と、かなの無い検索語は、読みでは調べない
export function readingRank(paths: ReadingPaths, needle: string): number {
  if (needle.length < 2 || !/[ぁ-ゖ]/.test(needle)) return READING.none;
  const first = read(paths, 0, needle, 0);
  if (first !== null) return first === paths.end ? READING.whole : READING.start;
  return paths.starts.some((start) => start > 0 && read(paths, start, needle, 0) !== null) ? READING.inside : READING.none;
}
