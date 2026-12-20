// 指の横払いを、アプリの戻る操作につなぐ。
import { useEffect, useRef } from "react";
import { BACK_OVERLAY, backSwipeAxis, canStartBackSwipe, isBackSwipe, keepsTouch } from "./backSwipe";

type Options = {
  enabled: boolean;
  anywhere: boolean; // スマホの詳細画面では画面内からの右払いも使える
  onBack: () => void;
};

export function useBackSwipe(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const { enabled, anywhere } = options;

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; id: number } | null = null;
    let axis: ReturnType<typeof backSwipeAxis> = null;
    const cancel = () => { start = null; axis = null; };
    const onStart = (e: TouchEvent) => {
      cancel();
      const t = e.touches[0];
      if (e.touches.length !== 1 || !canStartBackSwipe(t.clientX, anywhere) || keepsTouch(e.target) || document.querySelector(BACK_OVERLAY)) return;
      start = { x: t.clientX, y: t.clientY, id: t.identifier };
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      // 再生画面を下へ閉じる操作などが先に指をつかんだら、その操作に任せる。
      if (e.defaultPrevented && axis !== "back") { cancel(); return; }
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.identifier !== start.id) { cancel(); return; }
      axis ??= backSwipeAxis(t.clientX - start.x, t.clientY - start.y);
      if (axis === "other") { cancel(); return; }
      if (axis === "back") {
        // 横払いと決まったら、ブラウザの横方向の既定動作との重複を防ぐ。
        if (!e.cancelable) { cancel(); return; }
        e.preventDefault();
      }
    };
    const onEnd = (e: TouchEvent) => {
      const from = start;
      const horizontal = axis === "back";
      cancel();
      const t = e.changedTouches[0];
      if (!from || !t || t.identifier !== from.id || e.touches.length !== 0 || !horizontal || document.querySelector(BACK_OVERLAY)) return;
      if (isBackSwipe(t.clientX - from.x, t.clientY - from.y)) latest.current.onBack();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("popstate", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", cancel);
      window.removeEventListener("popstate", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [enabled, anywhere]);
}
