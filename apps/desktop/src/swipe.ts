// 2 本指の横スワイプの向きと、実行までの量（画面から切り離して、テストできるようにしている）。

// 指を動かした向き。right＝指を右へ（戻る・前の曲）、left＝指を左へ（進む・次の曲）
export type SwipeDir = "left" | "right";
export type SwipeProgress = { dir: SwipeDir; ratio: number };

// 横にこれだけ動いたら実行する（px。トラックパッドで、軽く払うくらいの量）
export const SWIPE_TRIGGER_PX = 120;
export const PLAYER_SWIPE_TRIGGER_PX = 128;

// 表示を止める位置で距離も止める。確定できる距離に届いた操作は、戻しすぎても逆向きに送らない。
export function clampPlayerSwipe(deltaX: number, armedDirection: SwipeDir | null): number {
  const min = armedDirection === "left" ? 0 : -PLAYER_SWIPE_TRIGGER_PX;
  const max = armedDirection === "right" ? 0 : PLAYER_SWIPE_TRIGGER_PX;
  return Math.min(max, Math.max(min, deltaX));
}

const FLICK_SPEED = 0.3; // これより速く（px/ms）払って離したら、短くても確定する
const FLICK_MIN_PX = 32; // 速くても、これより短い動きは確定しない（押したときの指のぶれ）
const SAMPLES_MS = 100; // 離す直前の、この間の動きで速さを測る

// 指の位置の合計と時刻
export type SwipeSample = { x: number; at: number };

export function addSwipeSample(samples: SwipeSample[], sample: SwipeSample): SwipeSample[] {
  return [...samples, sample].filter(({ at }) => sample.at - at <= SAMPLES_MS);
}

// 離したときの横の速さ（px/ms）。動きを止めてから離したら 0
export function releaseSpeed(samples: SwipeSample[], at: number): number {
  const recent = samples.filter((sample) => at - sample.at <= SAMPLES_MS);
  const first = recent[0];
  const last = recent[recent.length - 1];
  return first && last.at > first.at ? (last.x - first.x) / (at - first.at) : 0;
}

// 途中でしきい値を超えても、確定は離したときの位置と速さで決める。戻しながら離したら、確定しない
export function playerSwipeAtRelease(deltaX: number, speed = 0): SwipeDir | null {
  const flicked = Math.abs(deltaX) >= FLICK_MIN_PX && Math.abs(speed) >= FLICK_SPEED && Math.sign(speed) === Math.sign(deltaX);
  return flicked || Math.abs(deltaX) >= PLAYER_SWIPE_TRIGGER_PX ? swipeDirection(deltaX) : null;
}

// 上へ払ったか（縦の動きがはっきりしていて、十分に動かしたとき）
export function isSwipeUp(up: number, side: number): boolean {
  return up >= 40 && up >= Math.abs(side) * 1.5;
}

// プレーヤーでは斜めの出だしを保留し、はっきりした軸が分かった時点で固定する。
export function playerSwipeAxis(deltaX: number, deltaY: number): "horizontal" | "vertical" | null {
  const x = Math.abs(deltaX);
  const y = Math.abs(deltaY);
  if (x >= 12 && x >= y * 1.1) return "horizontal";
  if (y >= 24 && y >= x * 1.5) return "vertical";
  return null;
}

// 横の動きの合計から、指の向きを決める。
// macOS の標準（ナチュラルなスクロール）では、指を右へ動かすと deltaX は負になる（OS の「戻る」と同じ向き）
export function swipeDirection(totalDeltaX: number): SwipeDir {
  return totalDeltaX < 0 ? "right" : "left";
}
