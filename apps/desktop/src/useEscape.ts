// Esc で閉じる。ほかの「Esc で閉じる・外す」に重ねて効かせないよう、使った Esc には印を付け、印の付いた Esc は無視する。
// 受け取る順番：document で待つもの（確認の窓・一覧の窓）が先、window で待つもの（再生画面・曲の情報）が後。
// 再生画面の上に確認の窓を出したとき、まず確認の窓だけが閉じるのは、この順番による
import { useEffect } from "react";

export function useEscape(onEscape: () => void, on: "document" | "window" = "document"): void {
  useEffect(() => {
    const target: Document | Window = on === "document" ? document : window;
    const onKey = (e: Event) => {
      if ((e as KeyboardEvent).key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onEscape();
    };
    target.addEventListener("keydown", onKey);
    return () => target.removeEventListener("keydown", onKey);
  }, [onEscape, on]);
}
