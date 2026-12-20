// スマホ・タブレットのブラウザの「戻る」を、アプリ内の画面を戻す操作につなぐ。
// 戻れるものがある間は履歴を 1 段用意し、OS と指の払いの両方から同じ処理を使う。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BACK_OVERLAY } from "./backSwipe";

const MOBILE = typeof navigator !== "undefined" && (/Android|iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export function useMobileBack(canBack: boolean, back: () => void) {
  const armed = useRef(false);
  const pending = useRef<"gesture" | "disarm" | null>(null);
  const latest = useRef(back);
  latest.current = back;
  const [generation, setGeneration] = useState(0);
  const poppedAt = useRef(-Infinity); // OS の「戻る」を受け取った時刻

  useLayoutEffect(() => {
    if (!MOBILE || pending.current) return;
    if (canBack && !armed.current) {
      window.history.pushState({ mujica: true }, "");
      armed.current = true;
    } else if (!canBack && armed.current) {
      // ボタンで最初の画面まで戻った場合も、戻るために置いた段を片付ける。
      pending.current = "disarm";
      window.history.back();
    }
  }, [canBack, generation]);

  useEffect(() => {
    if (!MOBILE) return;
    const onPop = () => {
      if (!armed.current) return;
      armed.current = false;
      poppedAt.current = performance.now();
      const disarming = pending.current === "disarm";
      pending.current = null;
      if (!disarming) {
        // 窓やメニューが開いていれば、Esc と同じように閉じる。
        if (document.querySelector(BACK_OVERLAY)) {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        } else latest.current();
      }
      // 戻った先にも履歴があるなら、次の「戻る」のための段を用意する。
      setGeneration((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return useCallback(() => {
    if (pending.current) return; // 履歴が移る途中に、もう一度戻らない。
    // 1 回の払いを、OS の戻る（端末の払い）とアプリの払いの両方が受け取ったときは、2 段戻らない
    if (performance.now() - poppedAt.current < 700) return;
    if (MOBILE && armed.current) {
      pending.current = "gesture";
      window.history.back();
    } else latest.current();
  }, []);
}
