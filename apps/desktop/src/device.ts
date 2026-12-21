// 端末と設定の判定。判定はここ 1 か所にまとめる（ファイルごとに書くと、判定が食い違う）

// 指で操作する端末か（マウスのように、指を浮かせて重ねる操作が無い）。スマホ・タブレット
export const TOUCH = typeof window !== "undefined" && !!window.matchMedia?.("(hover: none)").matches;

// 「視差効果を減らす」（動きを減らす）の設定。アプリを開いたまま変えられるので、使うたびに読む
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}
