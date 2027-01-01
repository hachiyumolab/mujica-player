// 端末と設定の判定。判定はここ 1 か所にまとめる（ファイルごとに書くと、判定が食い違う）

// 指で操作する端末か（マウスのように、指を浮かせて重ねる操作が無い）。スマホ・タブレット
export const TOUCH = typeof window !== "undefined" && !!window.matchMedia?.("(hover: none)").matches;

// スマホを横に持っているか。幅は 640px を超える機種が多いので、幅だけでは見分けられない。持ち替えると変わるので、使うたびに読む
export function phoneLandscape(): boolean {
  return TOUCH && window.matchMedia("(orientation: landscape) and (max-height: 500px)").matches;
}

// iPhone・iPad では、ブラウザの履歴に戻る先があると、左端からの払いで OS が画面全体を動かす。ページの側からは止められない。
// アプリの払いと同時に動くと画面が二重に見えるので、開き方ごとに、どちらか一方だけが受け持つ。
// navigator.standalone は iPhone・iPad だけにある値（ホーム画面から開いたら true、ブラウザのタブなら false）
const iosStandalone = typeof navigator === "undefined" ? undefined : (navigator as { standalone?: boolean }).standalone;
export const OS_BACK_SWIPE = iosStandalone === false; // タブ：前に見ていたサイトなども履歴にあるので、OS に任せる
export const USE_BROWSER_HISTORY = TOUCH && iosStandalone !== true; // ホーム画面から：履歴を積まず、アプリが受け持つ

// 「視差効果を減らす」（動きを減らす）の設定。アプリを開いたまま変えられるので、使うたびに読む
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}
