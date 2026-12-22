// 表の行を横へ払った量と、離したときに実行する操作の対応（画面から切り離して、テストできるようにしている）。
// 行き先の名前を出す幅と、1 つ目の操作に決まる量は同じ。名前が全部見えたところで、離せば実行される状態になる。
export const SWIPE_LABEL_PX = 88;

// 向きごとの操作は、払う量の少ない順に並べる。何番目に届いたかを返す（まだ届いていなければ -1）
export function swipeStage(distance: number, actions: number): number {
  return Math.min(Math.floor(distance / SWIPE_LABEL_PX), actions) - 1;
}
