// 指で使う端末の長押し。どの一覧でも、1 回押すと再生・開く、長押しでメニュー（複数を選ぶのは、メニューの「選択」から）。
import { useEffect, useRef } from "react";
import type { PointerEvent } from "react";

// マウスのように「乗せる」操作ができない端末（スマホ・タブレット）

const HOLD_MS = 450; // 端末の長押し（約 500ms）より先に反応する
const MOVE_PX = 10; // これより動いたら、スクロールとみなす
const GRIP = ".queue-grip"; // 並べ替えのつまみは、つまむ操作を優先する

export type HoldPoint = { x: number; y: number; pressed: HTMLElement }; // 指の位置と、押したもの（start を付けた要素）

export function useLongPress() {
  const fired = useRef(false);
  const holding = useRef(false); // 長押しが決まってから、その指を離すまで
  const cancel = useRef<() => void>(undefined);

  // 長押しが決まった指は、離すまで何も動かさない。動きをスクロールやスワイプに渡すと、開いたメニューが閉じてしまう。
  // iOS は、指が触れたあとに付けた touchmove ではスクロールを止められないので、先に付けておく
  useEffect(() => {
    const begin = (e: TouchEvent) => {
      if (e.touches.length === 1) holding.current = false; // 押していた行が消えると、離したことが届かない
    };
    const move = (e: Event) => {
      if (!holding.current) return;
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };
    // 離しても、押した扱いにしない（開いたメニューがすぐ閉じたり、タイルが開いたりしないように）
    const end = (e: TouchEvent) => {
      if (holding.current && e.type === "touchend" && e.cancelable) e.preventDefault();
      holding.current = false;
    };
    const options = { capture: true, passive: false };
    window.addEventListener("touchstart", begin, { capture: true, passive: true });
    window.addEventListener("touchmove", move, options);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("touchend", end, options);
    window.addEventListener("touchcancel", end, true);
    return () => {
      window.removeEventListener("touchstart", begin, true);
      window.removeEventListener("touchmove", move, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("touchend", end, true);
      window.removeEventListener("touchcancel", end, true);
    };
  }, []);

  // ignore：ここから押し始めたときは、長押しにしない
  function start(event: PointerEvent<HTMLElement>, action: (at: HoldPoint) => void, ignore = GRIP) {
    cancel.current?.();
    fired.current = false;
    if (event.pointerType !== "touch" || (event.target as Element).closest(ignore)) return;
    const { clientX: x, clientY: y, currentTarget: pressed } = event;
    const move = (e: globalThis.PointerEvent) => {
      if (Math.hypot(e.clientX - x, e.clientY - y) > MOVE_PX) stop();
    };
    const stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    const timer = window.setTimeout(() => {
      stop();
      fired.current = true;
      holding.current = true;
      action({ x, y, pressed });
    }, HOLD_MS);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    cancel.current = stop;
  }

  // 直前の押しが長押しだったか（指を離したあとの「押した」を、二重に扱わないため）
  function consumed() {
    const value = fired.current;
    fired.current = false;
    return value;
  }

  return { start, consumed };
}
