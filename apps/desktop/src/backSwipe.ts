// 画面の左端から右へ払うと、戻る。端のほかから始めた払いは、曲の行（useRowSwipe）などの操作に任せる。
export const BACK_SWIPE_EDGE_PX = 24;
export const BACK_SWIPE_MIN_PX = 56;
const DIAGONAL_RATIO = 0.6;
const AXIS_PX = 12;

export function startsAtBackEdge(x: number): boolean {
  return x <= BACK_SWIPE_EDGE_PX;
}

// 縦スクロールを始めた指は、途中で横へ動いても戻る操作にはしない。
export function backSwipeAxis(dx: number, dy: number): "back" | "other" | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX) return null;
  return dx > 0 && Math.abs(dy) <= dx * DIAGONAL_RATIO ? "back" : "other";
}

export function isBackSwipe(dx: number, dy: number): boolean {
  return dx >= BACK_SWIPE_MIN_PX && Math.abs(dy) <= dx * DIAGONAL_RATIO;
}

// 画面が指についてくる戻る操作で、指を離したときに戻るか。
// 画面の幅の 3 割まで引いたか、速く払ったとき（px/ms）に戻る。引いた量が少ないまま離せば、画面は元の位置へ戻る
export const BACK_COMMIT_RATIO = 0.3;
export const BACK_FLICK_SPEED = 0.4;
export function commitsBack(dx: number, dy: number, speed: number, width: number): boolean {
  return isBackSwipe(dx, dy) && (dx >= width * BACK_COMMIT_RATIO || speed >= BACK_FLICK_SPEED);
}

// 手前の画面を x まで引いたときの、後ろの画面の見せ方。
// 手前より少しだけ遅れて動かし（幅の 3 割ずらした位置から始める）、手前の画面に覆われる部分は切り取る
// （どちらの画面も背景が透けるので、重ねると文字が混ざって見える）
const BEHIND_SHIFT = 0.3;
export function behindStyle(x: number, width: number): { transform: string; clipPath: string } {
  const covered = Math.max(0, width - x);
  return { transform: `translateX(${-covered * BEHIND_SHIFT}px)`, clipPath: `inset(0 ${covered * (1 - BEHIND_SHIFT)}px 0 0)` };
}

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
