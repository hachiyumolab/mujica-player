// キューの並び替えで、「つかんだ行をどこに入れるか」と「ほかの行をどれだけずらすか」を計算する。
// 画面の部品（useQueueSort）から切り離した、計算だけのファイル。座標は、一覧の中身の上端からの距離（スクロールしても変わらない）。

// 一覧に縦に並ぶ要素 1 つ分。すき間なく並んでいるものとする（見出しの余白は、見出しの高さに含める）
export type FlowItem = {
  top: number;
  height: number;
  id: number | null; // 行と今の曲の番号。見出しと案内の文は null
  // row：動かせる行、current：今の曲（動かせないが、その前後には入れられる）、label：見出し、note：「次に再生する曲はありません」などの文
  kind: "row" | "current" | "label" | "note";
};

export type SortPlan = {
  targetId: number; // 入れる場所の基準にする行
  after: boolean; // その後ろか（偽なら前）
  shifts: number[]; // つかんでいない要素を、縦にずらす量（つかんだ行の分は 0）
  slotTop: number; // つかんだ行を入れたときの、先頭の行の上端
};

// blockTop：つかんだ行のまとまりの、今の上端。入れられる場所のうち、上端がいちばん近い所を選ぶ
export function planSort(items: FlowItem[], dragged: boolean[], blockTop: number): SortPlan | null {
  const block = items.reduce((sum, item, i) => sum + (dragged[i] ? item.height : 0), 0);
  // つかんだ行を抜いて詰めたときの、k 番目の要素の上端（k が個数と同じなら、いちばん下）
  const packedTops = [items[0]?.top ?? 0];
  items.forEach((item, i) => packedTops.push(packedTops[i] + (dragged[i] ? 0 : item.height)));

  const targets = items.flatMap((item, i) => (item.id !== null && !dragged[i] ? [i] : []));
  if (targets.length === 0) return null;
  const slots = targets.map((i) => {
    let at = i;
    // 今の曲の前に入れるときは、「再生中」の見出しより前（再生済みの末尾）に入る
    if (items[i].kind === "current") while (at > 0 && items[at - 1].kind === "label") at -= 1;
    return { target: i, after: false, at };
  });
  const last = targets[targets.length - 1];
  let end = last + 1;
  // 次に再生が空のときは、「次に再生」の見出しの下に入る
  while (items[end]?.kind === "label") end += 1;
  slots.push({ target: last, after: true, at: end });

  const distance = (slot: { at: number }) => Math.abs(packedTops[slot.at] - blockTop);
  const best = slots.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  return {
    targetId: items[best.target].id as number,
    after: best.after,
    shifts: items.map((item, i) => (dragged[i] ? 0 : packedTops[i] + (i >= best.at ? block : 0) - item.top)),
    slotTop: packedTops[best.at],
  };
}
