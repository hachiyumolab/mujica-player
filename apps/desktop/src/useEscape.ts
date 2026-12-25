// Esc（とスマホの戻る操作）で閉じる。開いている間だけ、閉じる処理を積み上げに載せる（順番は escapeStack.ts）。
// modal：窓（aria-modal）とメニューは true。再生画面・キュー・曲の選択などは false
import { useEffect, useRef } from "react";
import { TOUCH } from "./device";
import { openerNow, pushEscape } from "./escapeStack";

export function useEscape(onEscape: () => void, { active = true, modal = true }: { active?: boolean; modal?: boolean } = {}): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  // 開く前の場所は、中の入力欄などにフォーカスが移る前（描いている途中）に覚える
  const open = active && modal;
  const opened = useRef<{ from: Element | null } | null>(null);
  if (open && !opened.current) opened.current = { from: openerNow() };
  if (!open) opened.current = null;
  useEffect(() => {
    if (!active) return;
    const opener = opened.current?.from ?? null;
    const remove = pushEscape(() => latest.current(), modal, opener);
    return () => {
      remove();
      // 閉じたら、開く前の場所に戻す。ほかへ移っていれば触らない。指の端末では、入力欄に戻すとキーボードが出てしまうので、何もしない
      if (!TOUCH && opener instanceof HTMLElement && opener.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
    };
  }, [active, modal]);
}
