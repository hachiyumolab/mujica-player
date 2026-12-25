// 実行中の OS に合わせて、同じ操作を案内するキー表記を変える。
export const IS_MAC = /Mac/i.test(globalThis.navigator?.platform ?? "");

export function commandKey(key: string, isMac = IS_MAC): string {
  return isMac ? `⌘${key}` : `Ctrl+${key}`;
}

// キーを自分で使う入力欄。スライダーが使うのは矢印などだけなので、含めない（音量を触ったあとも、スペースで止められるように）
const TYPING = "input:not([type='range']), textarea, select, [role='textbox'], [role='combobox']";

// 漢字の変換に使うキーか。Safari 系は、変換をやめる Esc を変換が終わったあとに送り、isComposing が付かないので、keyCode でも見分ける
export function isComposingKey(event: { isComposing: boolean; keyCode: number }): boolean {
  return event.isComposing || event.keyCode === 229;
}

// 文字を入力する欄や、選択肢の欄の中か（中なら、一覧や再生のキー操作として受け取らない）
// 検索欄へ移るキー（/ か ⌘F）
export function isFindKey(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) ? e.key === "f" || e.key === "F" : e.key === "/" && !isTyping(e.target);
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || !!target.closest(TYPING));
}

// 文字入力中や修飾キーとの組み合わせを、単独の文字キーとして扱わない。
export function playerLetterOf(event: Pick<KeyboardEvent,
  "key" | "defaultPrevented" | "repeat" | "isComposing" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string | undefined {
  if (event.defaultPrevented || event.repeat || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return undefined;
  return /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : undefined;
}
