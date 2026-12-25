// 曲の並びを、つかんで並び替える（再生キュー・再生画面・プレイリストの表と編集で共通）。選んでいる行をつかむと、まとめて動かす。
// 指でも動かせるように、ブラウザのドラッグ＆ドロップではなく、ポインターの動きで作る。動かしている間の描画は queueSortDrag.ts。
//
// 画面の側の決まり：スクロールする要素に scopeProps、行（li か tr）に rowProps、今の曲の目印に currentProps、
// 行と行のあいだに入る見出しと文に data-queue-anchor（"label" か "note"）を付ける。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";
import { pushEscape } from "../escapeStack";
import { clickSelection } from "../screens/libraryData";
import { useEscape } from "../useEscape";
import { startSortDrag, type SortDrag } from "./queueSortDrag";
import { useGripHold, type GripPress } from "./useGripHold";

const GRAB_PX = 4; // 行そのものをつかむときは、これだけ動かしてから（クリックと区別する）

// 画面に並んでいる順の行。item は曲そのもの（並び替えで番号が変わっても、同じ曲と分かるもの）。
// fixed：今の曲（動かせないが、その前後には入れられる）
export type SortRow = { id: number; item: unknown; fixed?: boolean };

// picked：選んでいる曲を画面の側で持つとき（曲の表）に渡す。省くと、ここで持つ
// drawn：rows の一部だけを描いているとき（長い曲の表）、描いている範囲を表す文字。変わったら測り直す
export function useQueueSort(rows: SortRow[], move: (ids: number[], target: number, after: boolean) => void, picked?: ReadonlySet<unknown>, drawn = "") {
  const latest = useRef({ rows, move });
  latest.current = { rows, move };
  const [selected, setSelected] = useState<ReadonlySet<unknown>>(new Set());
  const anchor = useRef<unknown>(null); // Shift で選ぶときの起点
  const dragged = useRef(false); // 直前の押しが「つかむ」になったか（離したあとのクリックを、行の操作にしない）
  const drag = useRef<SortDrag | null>(null);
  const cancelPress = useRef<() => void>(undefined);
  const holdGrip = useGripHold();

  const chosen = rows.filter((row) => !row.fixed && (picked ?? selected).has(row.item));
  const clear = () => { if (selected.size) setSelected(new Set()); };
  useEscape(clear, { active: !picked && chosen.length > 0, modal: false });

  // つかんでいる間に曲が進んだり、一覧の続きが描かれたりしたら、測り直す
  const layoutKey = rows.map((row) => (row.fixed ? `[${row.id}]` : row.id)).join();
  useLayoutEffect(() => drag.current?.refresh(), [layoutKey, drawn]);
  useEffect(() => () => {
    cancelPress.current?.();
    drag.current?.stop();
  }, []);

  // 選んでいる行なら選んだ行すべて、そうでなければその行だけ
  const groupOf = (id: number) => (chosen.some((row) => row.id === id) ? chosen : rows.filter((row) => row.id === id));

  function click(event: MouseEvent<HTMLElement>, id: number) {
    const afterDrag = dragged.current && event.detail > 0; // detail が 0 なら、キーボードで押した
    const picking = event.metaKey || event.ctrlKey || event.shiftKey;
    const item = rows.find((row) => row.id === id)?.item;
    if (afterDrag || picking) {
      event.preventDefault();
      event.stopPropagation();
      if (afterDrag) return;
      setSelected(clickSelection(rows.filter((row) => !row.fixed).map((row) => row.item), selected, anchor.current, item, event));
      if (event.shiftKey && anchor.current !== null) return; // 起点はそのまま（続けて Shift で選び直せる）
    } else {
      clear(); // 普通のクリックは、選択を外して、そのまま行の操作（再生）へ進む
    }
    anchor.current = item;
  }

  // つまみ（byGrip）はすぐに、行そのものは少し動かしてからつかむ（指でつまみを押さえる時間は useGripHold.ts）
  function press(event: GripPress, id: number, byGrip: boolean) {
    if (event.button !== 0) return;
    if (drag.current) flushSync(() => drag.current?.stop()); // 前に離した行が、まだ滑っている
    const scope = event.currentTarget.closest<HTMLElement>("[data-queue-scope]");
    if (!scope) return;
    const { pointerId, clientX, clientY } = event;
    const item = rows.find((row) => row.id === id)?.item;
    const group = new Set(groupOf(id).map((row) => row.item));
    let removeEscape: (() => void) | undefined;

    const grab = (pointerY: number) => {
      const grabbedId = latest.current.rows.find((row) => row.item === item)?.id;
      if (grabbedId === undefined) return;
      if (group.size === 1) clear();
      dragged.current = true;
      drag.current = startSortDrag({
        scope, grabbedId, pointerY,
        ids: () => latest.current.rows.filter((row) => !row.fixed && group.has(row.item)).map((row) => row.id),
        move: (...args) => latest.current.move(...args),
        onEnd: () => {
          drag.current = null;
          cancelPress.current?.();
        },
      });
      // Esc は並び替えだけをやめる（あとから積むので、キューや再生画面より先に閉じる）
      removeEscape = pushEscape(() => end(false), false);
    };
    const onMove = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (e.buttons === 0) return end(false); // ウィンドウの外などで、離したことが届かなかった
      if (!drag.current && Math.hypot(e.clientX - clientX, e.clientY - clientY) >= GRAB_PX) grab(clientY);
      drag.current?.pointTo(e.clientY);
    };
    const onUp = (e: globalThis.PointerEvent) => { if (e.pointerId === pointerId) end(true); };
    const onCancel = (e: globalThis.PointerEvent) => { if (e.pointerId === pointerId) end(false); };
    const unlisten = () => {
      removeEscape?.();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cancelPress.current = undefined;
    };
    const end = (apply: boolean) => {
      unlisten();
      drag.current?.release(apply);
    };

    cancelPress.current?.();
    cancelPress.current = unlisten;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    if (byGrip) grab(clientY);
  }

  // つまみにフォーカスして ↑↓ で 1 つずつ動かす。今の曲をまたぐと、再生済みと次に再生のあいだを移る
  function key(event: KeyboardEvent<HTMLElement>, id: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    const down = event.key === "ArrowDown";
    const at = rows.findIndex((row) => row.id === id);
    const other = rows[at + (down ? 1 : -1)];
    const scope = event.currentTarget.closest("[data-queue-scope]");
    if (at < 0 || !other) return;
    flushSync(() => move([id], other.id, down));
    const now = latest.current.rows.find((row) => row.item === rows[at].item);
    scope?.querySelector<HTMLElement>(`[data-queue-id="${now?.id}"] .queue-grip`)?.focus(); // 同じ曲のつまみを選んだままにする
  }

  return {
    groupOf,
    scopeProps: {
      "data-queue-scope": "",
      onPointerDownCapture: () => { dragged.current = false; },
      // 何も無い所のクリックで、選択を外す
      onClick: (event: MouseEvent<HTMLElement>) => { if (event.target === event.currentTarget && !dragged.current) clear(); },
    },
    currentProps: (id: number) => ({ "data-queue-id": id, "data-queue-fixed": "" }),
    rowProps: (id: number) => ({
      "data-queue-id": id,
      "data-selected": chosen.some((row) => row.id === id) ? "" : undefined,
    }),
    // 行のクリックで選べるようにする。grabbable なら、マウスで行そのものをつかめる
    rowEvents: (id: number, grabbable: boolean) => ({
      onClickCapture: (event: MouseEvent<HTMLElement>) => click(event, id),
      onPointerDown: (event: PointerEvent<HTMLElement>) => { if (grabbable && event.pointerType === "mouse") press(event, id, false); },
    }),
    gripEvents: (id: number) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => holdGrip(event, (at) => press(at, id, true)),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => key(event, id),
    }),
  };
}
