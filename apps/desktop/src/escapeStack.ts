import { isComposingKey } from "./keyboard";

// 開いている窓・メニュー・途中の操作の「閉じる（やめる）」を、開いた順に積む。
// Esc とスマホの戻る操作は、ここ 1 か所で受けて、いちばん上の 1 つだけを閉じる。
// 部品ごとに Esc を待つと、どれが先に受け取るかが登録の順番で決まってしまうため、順番をここで決める。
//   ・窓（aria-modal）とメニューは modal。下の画面の操作（ショートカット・戻るの払い）を止め、ほかより先に閉じる
//   ・再生画面・キュー・曲の選択・ゲームの出題中などは modal でない。閉じる順番は、後から開いたものが先
// opener：窓やメニューを開く前にフォーカスがあった場所。閉じたら戻す
type Entry = { close: () => void; modal: boolean; opener: Element | null };
const stack: Entry[] = [];
const watchers = new Set<() => void>(); // 開いた・閉じたの知らせ先

/** 閉じる処理を積む。返した関数で取り除く */
export function pushEscape(close: () => void, modal: boolean, opener: Element | null = null): () => void {
  const entry = { close, modal, opener };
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

/** 窓やメニューを開くときに、閉じたあとに戻る場所を調べる。メニューの項目から開いた窓は、メニューを開いた場所に戻る */
export function openerNow(): Element | null {
  const current = document.activeElement;
  const top = stack.filter((entry) => entry.modal).pop();
  return top && current?.closest(".menu") ? top.opener : current;
}

// Tab を、開いている窓の中だけで回す。メニューの中では、メニューを閉じる
const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]";
function keepTabInside(event: KeyboardEvent): void {
  if (!hasModal()) return;
  const layer = [...document.querySelectorAll<HTMLElement>("[aria-modal='true']:not(dialog), .menu[role='menu']")].pop();
  if (!layer) return;
  if (layer.matches(".menu")) {
    event.preventDefault();
    closeTopEscape();
    return;
  }
  const items = [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.offsetParent);
  const at = items.indexOf(document.activeElement as HTMLElement);
  const edge = event.shiftKey ? 0 : items.length - 1;
  if (at >= 0 && at !== edge) return;
  event.preventDefault();
  items[event.shiftKey ? items.length - 1 : 0]?.focus();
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
    if (event.defaultPrevented || isComposingKey(event)) return;
    if (event.key === "Tab") keepTabInside(event);
    if (event.key !== "Escape") return;
    if (closeTopEscape()) event.preventDefault();
  });
}
