// 再生の順番（シャッフル・リピート）を決める小さな関数。プレーヤー（PlayerContext）から使う。
// 「順番」は、キューの添字を流す順に並べた配列。シャッフルしていなければ [0, 1, 2, …] のまま。
import { nextIndex, prevIndex } from "../screens/playback";

export type Repeat = "off" | "all" | "one";

// 0 から length-1 までを順に並べた順番（シャッフルなし）
export function straightOrder(length: number): number[] {
  return Array.from({ length }, (_, i) => i);
}

// シャッフルで隣り合わせたくない度合い。同じアーティストが 2、同じアルバムが 1（情報の無い曲どうしは 0）
export interface Spreadable { artist?: string | null; album?: string | null }
const closeness = (a?: Spreadable, b?: Spreadable) =>
  (a?.artist && a.artist === b?.artist ? 2 : 0) + (a?.album && a.album === b?.album ? 1 : 0);

// first を先頭にし、残りをばらばらに並べた順番（シャッフルあり）。同じアーティストやアルバムは、なるべく続けない。
// random は 0 以上 1 未満の数を返す関数（テストでは決まった値を返す関数を渡す）。
export function shuffledOrder(items: readonly Spreadable[], first: number, random: () => number = Math.random): number[] {
  const rest = straightOrder(items.length).filter((i) => i !== first);
  // フィッシャー–イェーツのシャッフル（どの並びも同じ確率で出る）
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const near = (a: number | undefined, b: number | undefined) => closeness(items[a ?? -1], items[b ?? -1]);
  const order = first >= 0 && first < items.length ? [first] : rest.splice(0, 1);
  // 前の曲と近い曲だけを抜き出し、いちばん離せるすき間へ戻す。探し始める場所も乱数で決め、前のほうに集めない
  const held: number[] = [];
  for (const i of rest) (near(order[order.length - 1], i) > 0 ? held : order).push(i);
  for (const x of held) {
    const from = Math.floor(random() * order.length);
    let best = Infinity;
    let place = 0;
    for (let k = 0; k < order.length && best > 0; k += 1) {
      const at = ((from + k) % order.length) + 1; // 先頭（再生中の曲）の前には入れない
      const cost = near(order[at - 1], x) + near(x, order[at]) - near(order[at - 1], order[at]);
      if (cost < best) [best, place] = [cost, at];
    }
    order.splice(place, 0, x);
  }
  return order;
}

// 全曲シャッフルの候補からイマイチの曲を除く。利用者が明示的に再生・追加した曲は残せる。
export function allSongsShuffleOrder<T extends { id: string } & Spreadable>(items: T[], first: number, dislikes: ReadonlySet<string>,
  picked: ReadonlySet<T> = new Set(), random: () => number = Math.random): number[] {
  const candidates = straightOrder(items.length).filter((i) => i === first || picked.has(items[i]) || !dislikes.has(items[i].id));
  return shuffledOrder(candidates.map((i) => items[i]), candidates.indexOf(first), random).map((i) => candidates[i]);
}

// 評価の変更を再生中の全曲シャッフルにも反映する。残る曲の順番・今の曲・手で追加した曲は保つ。
export function reconcileAllSongsOrder<T extends { id: string }>(items: T[], order: number[], pos: number,
  dislikes: ReadonlySet<string>, picked: ReadonlySet<T>): number[] {
  const current = order[pos];
  const allowed = (i: number) => i === current || picked.has(items[i]) || !dislikes.has(items[i].id);
  const kept = order.filter(allowed);
  const seen = new Set(kept);
  const added = straightOrder(items.length).filter((i) => !seen.has(i) && allowed(i));
  return [...kept, ...added];
}

// 順番の中で、pos から dir の向きに 1 つ進めた位置。端で止まるなら null。
// wrap が真（すべてリピート）なら、端から反対の端へ回る。
export function stepOrder(pos: number, length: number, dir: 1 | -1, wrap: boolean): number | null {
  const target = dir === 1 ? nextIndex(pos, length) : prevIndex(pos, length);
  if (target !== null || !wrap || length <= 0) return target;
  return dir === 1 ? 0 : length - 1;
}

// 右スワイプはキュー内の別の位置へ戻る操作。1 曲だけのときや再生前には行き先がない。
export function previousTrackPosition(pos: number, length: number, repeat: Repeat): number | null {
  if (pos < 0 || pos >= length || length < 2) return null;
  return stepOrder(pos, length, -1, repeat === "all");
}

// キューから removed 番目を外したあとの順番（外した添字を抜き、それより後ろの添字を 1 つ詰める）
export function withoutFromOrder(order: number[], removed: number): number[] {
  return order.filter((i) => i !== removed).map((i) => (i > removed ? i - 1 : i));
}

// リピートの切り替え：オフ → すべて → 1 曲 → オフ
export function nextRepeat(r: Repeat): Repeat {
  return r === "off" ? "all" : r === "all" ? "one" : "off";
}

// 順番の pos の次に、新しい添字をまとめて差し込む。何も流れていない（pos < 0）なら先頭に置く。
export function insertAfter(order: number[], pos: number, added: number[]): number[] {
  const at = Math.max(0, Math.min(pos + 1, order.length));
  return [...order.slice(0, at), ...added, ...order.slice(at)];
}

// 選んだ曲（ids）を、まとめて target の前（after が偽）か後ろ（真）へ動かす。動かす曲どうしの前後は変えない。
// 今の曲は動かさない。今の曲を target にすれば、「前」は再生済みの末尾、「後ろ」は次に再生の先頭になる。
// 再生済みと次に再生のあいだも、行き来できる。pos は、動かしたあとの今の曲の位置（動かすと前後に動くことがある）
export function moveBlock(order: number[], pos: number, ids: number[], target: number, after: boolean): { order: number[]; pos: number } {
  const current = order[pos];
  const moving = new Set(ids.filter((id) => id !== current && order.includes(id)));
  if (moving.size === 0 || moving.has(target) || !order.includes(target)) return { order, pos };
  const rest = order.filter((i) => !moving.has(i));
  const at = rest.indexOf(target) + (after ? 1 : 0);
  const moved = [...rest.slice(0, at), ...order.filter((i) => moving.has(i)), ...rest.slice(at)];
  if (moved.every((value, i) => value === order[i])) return { order, pos };
  return { order: moved, pos: pos < 0 ? pos : moved.indexOf(current) };
}

// 今の曲より後ろに、利用者が自分で足したり動かしたりした曲が残っているか。
// 残っているときだけ、別の曲を選んだときに「置き換えるか」を尋ねる（一覧を順に流しているだけなら、失うものがない）。
export function hasHandPicked<T>(queue: T[], order: number[], pos: number, picked: ReadonlySet<T>): boolean {
  return order.slice(pos + 1).some((i) => picked.has(queue[i]));
}

// 今の曲より前にあって、実際に再生した曲（流す順。最後がいちばん新しい）。
// アルバムの途中から再生したときの、飛ばした曲は含めない
export function playedBefore<T>(queue: T[], order: number[], pos: number, played: ReadonlySet<T>): { item: T; pos: number; id: number }[] {
  return order.slice(0, Math.max(0, pos)).map((id, at) => ({ item: queue[id], pos: at, id })).filter(({ item }) => played.has(item));
}

// 保存しておいたキューのうち、今もライブラリにある曲だけを残す。rows は残った曲の、元の並びでの番号。
// 今の曲が無くなっていたら、その次に残っている曲（無ければ最後の曲）の頭から。1 曲も残っていなければ null
export function survivingQueue(ids: string[], index: number, position: number, has: (id: string) => boolean): { rows: number[]; index: number; position: number } | null {
  const rows = ids.flatMap((id, i) => (has(id) ? [i] : []));
  if (rows.length === 0) return null;
  const next = rows.findIndex((row) => row >= index);
  const at = next < 0 ? rows.length - 1 : next;
  return { rows, index: at, position: rows[at] === index ? position : 0 };
}

// 「前の曲」の位置。「再生済み」に見えている曲を、下から順にさかのぼる（見えている並びと、戻る順番を食い違わせない）。
// 再生済みの曲が無ければ、並びの 1 つ前（アルバムの途中から再生して、その前の曲へ戻るとき）
export function previousPosition<T>(queue: T[], order: number[], pos: number, played: ReadonlySet<T>, wrap: boolean): number | null {
  const shown = playedBefore(queue, order, pos, played);
  return shown.length ? shown[shown.length - 1].pos : stepOrder(pos, order.length, -1, wrap);
}

// 今の曲より後ろを、キューから取り除く（「次に再生」をすべて削除）。流し終えた曲と今の曲は残す。
// 取り除いた曲が、シャッフルの切り替えやリピートで戻ってこないように、曲の一覧そのものからも外す
export function dropUpcoming<T>(queue: T[], order: number[], pos: number): { queue: T[]; order: number[] } {
  const kept = order.slice(0, pos + 1);
  const indices = [...kept].sort((a, b) => a - b); // 元の並び順は変えない
  return { queue: indices.map((i) => queue[i]), order: kept.map((i) => indices.indexOf(i)) };
}

// 「次に再生」の 1 曲だけを外す。同じ曲が複数あっても、指定した添字の分だけを外す。
export function dropUpcomingItem<T>(queue: T[], order: number[], pos: number, id: number): { queue: T[]; order: number[] } | null {
  if (pos < 0 || order.indexOf(id) <= pos) return null;
  return { queue: queue.filter((_, i) => i !== id), order: withoutFromOrder(order, id) };
}
