// 開いている窓・メニュー・途中の操作の「閉じる（やめる）」を、開いた順に積む。
// Esc とスマホの戻る操作は、ここ 1 か所で受けて、いちばん上の 1 つだけを閉じる。
// 部品ごとに Esc を待つと、どれが先に受け取るかが登録の順番で決まってしまうため、順番をここで決める。
//   ・窓（aria-modal）とメニューは modal。下の画面の操作（ショートカット・戻るの払い）を止め、ほかより先に閉じる
//   ・再生画面・キュー・曲の選択・ゲームの出題中などは modal でない。閉じる順番は、後から開いたものが先
type Entry = { close: () => void; modal: boolean };
const stack: Entry[] = [];
const watchers = new Set<() => void>(); // 開いた・閉じたの知らせ先

/** 閉じる処理を積む。返した関数で取り除く */
export function pushEscape(close: () => void, modal: boolean): () => void {
  const entry = { close, modal };
  stack.push(entry);
  watchers.forEach((notify) => notify());
  return () => {
    const index = stack.indexOf(entry);
    if (index >= 0) stack.splice(index, 1);
    watchers.forEach((notify) => notify());
  };
}

/** いちばん上の 1 つを閉じる。閉じるものが無ければ false */
export function closeTopEscape(): boolean {
  let top: Entry | undefined;
  for (let index = stack.length - 1; index >= 0 && !top; index--) if (stack[index].modal) top = stack[index];
  top ??= stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** 開いた・閉じたときに知らせる。返した関数でやめる */
export function watchEscape(notify: () => void): () => void {
  watchers.add(notify);
  return () => {
    watchers.delete(notify);
  };
}

/** 閉じられるものが 1 つでも開いているか */
export function hasEscape(): boolean {
  return stack.length > 0;
}

/** 下の画面の操作を止める窓・メニューが開いているか */
export function hasModal(): boolean {
  return stack.some((entry) => entry.modal);
}

// 入力欄などがその場で Esc を使ったとき（preventDefault 済み）と、日本語の変換中は、何もしない
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (closeTopEscape()) event.preventDefault();
  });
}
