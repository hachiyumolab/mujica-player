// スマホで、画面を縦に払ったら、入力中のキーボードを閉じる（メッセージや検索の画面と同じ動き）。
// 横の払い（戻る・曲送り）と、入力欄の中の操作（文字の選択など）では閉じない。
import { useEffect } from "react";

const DRAG_PX = 10;
const TEXT_FIELD = "input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='button']):not([type='submit']), textarea, [contenteditable='true']";

// 指の動きが、縦の払いか（小さなぶれと、斜めや横の動きは除く）
export function isVerticalDrag(dx: number, dy: number): boolean {
  return Math.abs(dy) >= DRAG_PX && Math.abs(dy) > Math.abs(dx);
}

export function useDismissKeyboard() {
  useEffect(() => {
    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, target: e.target } : null;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t || !isVerticalDrag(t.clientX - start.x, t.clientY - start.y)) return;
      const field = document.activeElement;
      if (field instanceof HTMLElement && field.matches(TEXT_FIELD) && !(start.target instanceof Node && field.contains(start.target))) field.blur();
      start = null; // 1 回の払いで閉じるのは 1 回だけ
    };
    const onEnd = () => { start = null; };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);
}
