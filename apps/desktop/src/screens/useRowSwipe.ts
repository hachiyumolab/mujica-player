// 指の端末で、曲の行を左へ払うと、その曲を「次に再生」に入れる。
// 払っている間は、行が指についてきて、右側から行き先の名前が出る。縦スクロールと、長押しの選択はそのまま使える。
import { useRef } from "react";
import type { PointerEvent } from "react";

const AXIS_PX = 12; // 縦か横かを決めるまでの動き
const COMMIT_PX = 80; // これだけ払って離したら、実行する
const COMMIT_RATIO = 0.35; // 行の幅が狭いときは、幅のこの割合
const DIAGONAL_RATIO = 0.6; // 斜めの払い（縦の動きが横の動きのこの割合を超える）は、スクロールとみなす
const OWN_ACTION = "button, a, input"; // ここから払い始めたときは、それぞれの操作を優先する

export function useRowSwipe() {
  const swiped = useRef(false);
  const cancel = useRef<() => void>(undefined);

  // action：実行する操作。label：払っている間に出す行き先の名前
  function start(event: PointerEvent<HTMLElement>, action: () => void, label: string) {
    cancel.current?.();
    swiped.current = false;
    if (event.pointerType !== "touch" || (event.target as Element).closest(OWN_ACTION)) return;
    const row = event.currentTarget;
    const { pointerId, clientX: x, clientY: y } = event;
    const commitAt = Math.min(COMMIT_PX, row.clientWidth * COMMIT_RATIO);
    let horizontal = false;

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
      const dx = x - e.clientX; // 左へ払った量
      const dy = Math.abs(e.clientY - y);
      if (!horizontal) {
        if (Math.max(Math.abs(dx), dy) < AXIS_PX) return;
        if (dx <= 0 || dy > dx * DIAGONAL_RATIO) return stop(); // 右への払いと、縦の動きは、ほかの操作に任せる
        horizontal = true;
        swiped.current = true;
        row.setAttribute("data-row-swiping", "");
        row.style.setProperty("--row-swipe-label", JSON.stringify(label)); // CSS の文字列として渡す
      }
      row.style.setProperty("--row-swipe", `${Math.min(Math.max(0, dx), row.clientWidth)}px`);
      row.toggleAttribute("data-row-swipe-ready", dx >= commitAt);
    };
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = x - e.clientX;
      const dy = Math.abs(e.clientY - y);
      stop();
      if (horizontal && dx >= commitAt && dy <= dx * DIAGONAL_RATIO) action();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", stop);
    cancel.current = stop;
  }

  // 払ったあとに指を離したときの「押した」を、行の操作として扱わないための印
  return { start, consumed: () => swiped.current };
}
