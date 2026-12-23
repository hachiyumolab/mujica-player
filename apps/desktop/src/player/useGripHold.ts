// 並べ替えのつまみ（≡）の押し方。指では、少し押さえてからつかむ。先に動いたら、つかまずにスクロールさせる。
// 触れてすぐつかむと、画面の右端をスクロールしただけで曲順が変わってしまう。マウスは、押してすぐつかむ。
import { useEffect, useRef } from "react";
import type { PointerEvent } from "react";

const HOLD_MS = 250; // 長押しのメニュー（450ms）より短く、スクロールで触れる時間より長い
const MOVE_PX = 10; // これより動いたら、スクロールとみなす

// つかんだときの指の位置と、つまみ
export type GripPress = Pick<PointerEvent<HTMLElement>, "button" | "pointerId" | "clientX" | "clientY" | "currentTarget">;

export function useGripHold() {
  const held = useRef(false); // つかんでから、その指を離すまで
  const cancel = useRef<() => void>(undefined);

  // つかんでいる間は、画面をスクロールさせない。iOS は、触れたあとに付けた touchmove では止められないので、先に付けておく
  useEffect(() => {
    const release = () => { held.current = false; };
    const move = (e: TouchEvent) => { if (held.current && e.cancelable) e.preventDefault(); };
    window.addEventListener("touchstart", release, { capture: true, passive: true });
    window.addEventListener("touchmove", move, { capture: true, passive: false });
    window.addEventListener("touchend", release, true);
    window.addEventListener("touchcancel", release, true);
    return () => {
      cancel.current?.();
      window.removeEventListener("touchstart", release, true);
      window.removeEventListener("touchmove", move, true);
      window.removeEventListener("touchend", release, true);
      window.removeEventListener("touchcancel", release, true);
    };
  }, []);

  return function start(event: PointerEvent<HTMLElement>, grab: (press: GripPress) => void) {
    event.preventDefault();
    event.stopPropagation();
    cancel.current?.();
    const { button, pointerId, clientX, clientY, currentTarget } = event;
    const press = { button, pointerId, clientX, clientY, currentTarget };
    if (event.pointerType !== "touch") return grab(press);
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (Math.hypot(e.clientX - clientX, e.clientY - clientY) > MOVE_PX) stop();
      press.clientY = e.clientY; // 押さえている間に少しずれても、つかんだ行が跳ばないように
    };
    const up = (e: globalThis.PointerEvent) => { if (e.pointerId === pointerId) stop(); };
    const stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      cancel.current = undefined;
    };
    const timer = window.setTimeout(() => {
      stop();
      held.current = true;
      grab(press);
    }, HOLD_MS);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    cancel.current = stop;
  };
}
