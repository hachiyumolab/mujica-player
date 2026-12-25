// 「次に再生」の曲を左へ払って外す。曲のボタンだけが対象で、並べ替えのつまみや縦スクロールはそのまま使える。
import { useEffect, useRef } from "react";
import type { PointerEvent, MouseEvent, KeyboardEvent } from "react";

const AXIS_PX = 12;
const REMOVE_PX = 80;
const DIAGONAL_RATIO = 0.6;

type Drag = {
  id: number;
  x: number;
  y: number;
  row: HTMLElement;
  button: HTMLButtonElement;
  remove: () => void;
  horizontal: boolean;
};

// 離すと消える所まで動かしたか
const reaches = (dx: number, button: HTMLElement) => dx >= Math.min(REMOVE_PX, button.clientWidth * 0.45);

export function useQueueSwipeRemove() {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const reset = () => {
    const current = drag.current;
    if (!current) return;
    current.row.removeAttribute("data-queue-swiping");
    current.row.style.removeProperty("--queue-swipe-distance");
    drag.current = null;
  };
  useEffect(() => reset, []);

  const props = (remove?: () => void) => remove ? {
    "data-queue-swipe-target": "",
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      reset();
      if (!event.isPrimary) return;
      suppressClick.current = false;
      if (event.pointerType !== "touch") return;
      const button = event.currentTarget;
      const row = button.closest("li");
      if (!row) return;
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, row, button, remove, horizontal: false };
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      const dx = current.x - event.clientX;
      const dy = Math.abs(event.clientY - current.y);
      if (!current.horizontal) {
        if (Math.max(Math.abs(dx), dy) < AXIS_PX) return;
        if (dx <= 0 || dy > dx * DIAGONAL_RATIO) {
          // 横へ指を動かした操作が、曲を押す操作としても実行されないようにする。
          suppressClick.current = Math.abs(dx) >= AXIS_PX;
          reset();
          return;
        }
        current.horizontal = true;
        suppressClick.current = true;
      }
      current.row.setAttribute("data-queue-swiping", reaches(dx, current.button) ? "remove" : ""); // 離すと消える所まで届いたら、色を変える
      current.row.style.setProperty("--queue-swipe-distance", `${Math.min(Math.max(0, dx), current.button.clientWidth)}px`);
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      const dx = current.x - event.clientX;
      const dy = Math.abs(event.clientY - current.y);
      reset();
      if (!current.horizontal) return;
      event.preventDefault();
      if (reaches(dx, current.button) && dy <= dx * DIAGONAL_RATIO) current.remove();
    },
    onPointerCancel: reset,
    onLostPointerCapture: reset,
    onClickCapture: (event: MouseEvent<HTMLButtonElement>) => {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    // キーボードからも、曲を選んで Delete で外せる。
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== "Delete") return;
      event.preventDefault();
      event.stopPropagation();
      remove();
    },
  } : {};
  return { props, cancel: reset }; // cancel：長押しでメニューが開いたとき、払う操作をやめる
}
