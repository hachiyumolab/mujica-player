// スマホ：一覧を下へ送ると、上の行（ページ名・検索と並べ替え）をたたむ。そのたたむ量の計算。
// たたむ量（offset）は、スクロールした分だけ増え、上へ戻した分だけ減る（指の動きについてくる）。
// 画面の要素には触れない。動きは useBrowseFold.ts が書く。

export const KEEP_PX = 96; // たたんだあとも残しておく、スクロールできる長さ

export type FoldHeights = { title: number; tools: number };
export type FoldState = { offset: number; last: number; dir: number }; // dir：最後に動かした向き（下へ＝1、上へ＝-1）

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// 上の行を全部たたむまでのスクロールの長さ
export const foldDistance = (h: FoldHeights) => h.title + h.tools;

// たたんでよい長さか。たたんだあとも、スクロールできる長さが KEEP_PX 残らない（短い一覧）なら、たたまない
export const foldable = (range: number, h: FoldHeights) => foldDistance(h) > 0 && range >= foldDistance(h) + KEEP_PX;

// スクロール位置（top）が変わったときの、たたむ量を求める。
// range は、スクロールできる長さ。typing は、検索欄に文字を入れている間（たたむとキーボードが閉じるので、たたまない）
export function foldStep(state: FoldState, top: number, range: number, h: FoldHeights, typing: boolean): FoldState {
  const distance = foldDistance(h);
  // 端での「ゴムの伸び縮み」は、動きに数えない（一番下で弾んで戻る動きを、上への動きと取り違えない）
  const at = clamp(top, 0, Math.max(0, range));
  if (!foldable(range, h)) return { offset: 0, last: at, dir: state.dir };
  const moved = at - state.last;
  const next = moved < 0 || !typing ? state.offset + moved : state.offset;
  // たたむ量は、スクロールした量を超えない（先頭まで戻れば、すっかり出る）
  return { offset: clamp(next, 0, Math.min(distance, at)), last: at, dir: moved ? Math.sign(moved) : state.dir };
}

// たたむ量を、各行の動く量に分ける。ページ名の行（とその下の切り替え）が先、次に検索と並べ替えの行
export function foldParts(offset: number, h: FoldHeights) {
  return { title: clamp(offset, 0, h.title), tools: clamp(offset - h.title, 0, h.tools) };
}

// 止まったときに寄せる先。最後に上へ動かしたなら出し切り、下へ動かしたならたたみ切る。
// 一覧と行が 1 対 1 でつながっている間（行が、スクロールした分だけたたまれている）は、寄せない。
// 近いほうへ寄せると、上へ少し戻して出てきた行が、止まったあとにまた消えてしまう
export function snapTarget(state: FoldState, h: FoldHeights): number {
  const distance = foldDistance(h);
  if (state.offset <= 0 || state.offset >= distance || state.offset >= state.last) return state.offset;
  return state.dir < 0 ? 0 : Math.min(distance, state.last);
}
