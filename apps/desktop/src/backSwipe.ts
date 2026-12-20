// 画面の左端から右へ払うと、戻る。スマホの詳細画面では従来の画面内からの払いも使える。
export const BACK_SWIPE_EDGE_PX = 24;
export const BACK_SWIPE_MIN_PX = 56;
const DIAGONAL_RATIO = 0.6;
const AXIS_PX = 12;

export function canStartBackSwipe(x: number, anywhere: boolean): boolean {
  return anywhere || x <= BACK_SWIPE_EDGE_PX;
}

// 縦スクロールを始めた指は、途中で横へ動いても戻る操作にはしない。
export function backSwipeAxis(dx: number, dy: number): "back" | "other" | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX) return null;
  return dx > 0 && Math.abs(dy) <= dx * DIAGONAL_RATIO ? "back" : "other";
}

export function isBackSwipe(dx: number, dy: number): boolean {
  return dx >= BACK_SWIPE_MIN_PX && Math.abs(dy) <= dx * DIAGONAL_RATIO;
}

export const BACK_OVERLAY = "[role='dialog'], [role='alertdialog'], [role='menu'], [aria-modal='true'], .queue";

// 横スクロールの列・つまみ・入力欄・窓など、その場所の操作を優先したい場所か。
// 下のプレーヤーの上では、横に払うと曲送りなので、ページを戻さない
const IGNORED = "[data-swipe-ignore], input, textarea, select, dialog, [aria-modal='true'], [role='menu'], .player, .now-next ol, .queue";
export function keepsTouch(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.matches(IGNORED)) return true;
    const overflow = getComputedStyle(el).overflowX;
    if ((overflow === "auto" || overflow === "scroll") && el.scrollWidth > el.clientWidth + 1) return true;
  }
  return false;
}
