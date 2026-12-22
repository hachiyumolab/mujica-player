// 指の端末で、曲の行を右へ払うと「次に再生」、左へ払うと「最後に追加」する。
// 払っている間は、行が指についてきて、空いた側に行き先の名前が出る。縦スクロールと、長押しの選択はそのまま使える。
// 画面の左端からの払いは「戻る」（useBackSwipe）なので、行は動かさない。
import { useRef } from "react";
import type { PointerEvent } from "react";
import { startsAtBackEdge } from "../backSwipe";

const AXIS_PX = 12; // 縦か横かを決めるまでの動き
const COMMIT_PX = 80; // これだけ払って離したら、実行する
const COMMIT_RATIO = 0.35; // 行の幅が狭いときは、幅のこの割合
const DIAGONAL_RATIO = 0.6; // 斜めの払い（縦の動きが横の動きのこの割合を超える）は、スクロールとみなす

type RowAction = { run: () => void; label: string }; // label：払っている間に出す行き先の名前

export function useRowSwipe() {
  const swiped = useRef(false);
  const cancel = useRef<() => void>(undefined);

  function start(event: PointerEvent<HTMLElement>, actions: { right: RowAction; left: RowAction }) {
    cancel.current?.();
    swiped.current = false;
    if (event.pointerType !== "touch" || startsAtBackEdge(event.clientX)) return;
    const row = event.currentTarget;
    const { pointerId, clientX: x, clientY: y } = event;
    const commitAt = Math.min(COMMIT_PX, row.clientWidth * COMMIT_RATIO);
    let side: "right" | "left" | null = null; // 払う向き。決まったら、離すまで変えない
    const pulled = (e: globalThis.PointerEvent) => (side === "left" ? x - e.clientX : e.clientX - x);

    const stop = () => {
      row.removeAttribute("data-row-swiping");
      row.style.removeProperty("--row-swipe");
      row.style.removeProperty("--row-swipe-label");
      row.removeAttribute("data-row-swipe-ready");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", stop);
      cancel.current = undefined;
    };
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!side) {
        const dx = Math.abs(e.clientX - x);
        const dy = Math.abs(e.clientY - y);
        if (Math.max(dx, dy) < AXIS_PX) return;
        if (dy > dx * DIAGONAL_RATIO) return stop(); // 縦の動きは、スクロールに任せる
        side = e.clientX > x ? "right" : "left";
        swiped.current = true;
        row.setAttribute("data-row-swiping", side);
        row.style.setProperty("--row-swipe-label", JSON.stringify(actions[side].label)); // CSS の文字列として渡す
      }
      const distance = pulled(e);
      row.style.setProperty("--row-swipe", `${Math.min(Math.max(0, distance), row.clientWidth)}px`);
      row.toggleAttribute("data-row-swipe-ready", distance >= commitAt);
    };
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const distance = pulled(e);
      stop();
      if (side && distance >= commitAt && Math.abs(e.clientY - y) <= distance * DIAGONAL_RATIO) actions[side].run();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", stop);
    cancel.current = stop;
  }

  // 払ったあとに指を離したときの「押した」を、行の操作として扱わないための印
  return { start, consumed: () => swiped.current };
}
