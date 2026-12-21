// Esc（とスマホの戻る操作）で閉じる。開いている間だけ、閉じる処理を積み上げに載せる（順番は escapeStack.ts）。
// modal：窓（aria-modal）とメニューは true。再生画面・キュー・曲の選択などは false
import { useEffect, useRef } from "react";
import { pushEscape } from "./escapeStack";

export function useEscape(onEscape: () => void, { active = true, modal = true }: { active?: boolean; modal?: boolean } = {}): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    return pushEscape(() => latest.current(), modal);
  }, [active, modal]);
}
