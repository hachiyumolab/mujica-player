// スマホ・タブレットのブラウザの「戻る」を、アプリ内の画面を戻す操作につなぐ。
// 戻れるものがある間は履歴を 1 段用意し、OS と指の払いの両方から同じ処理を使う。
// ホーム画面から開いた iPhone・iPad では、履歴を使わない（理由は device.ts）。
// 窓・メニュー・選択などが開いていれば、戻る操作は、そのいちばん上を閉じる（順番は escapeStack.ts）。
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { USE_BROWSER_HISTORY } from "./device";
import { closeTopEscape, hasEscape, watchEscape } from "./escapeStack";

// canLeave：1 つ上の画面があるか。無くても、窓・メニュー・選択などが開いている間は、閉じるための段を用意する。
// back：戻る処理。画面が移ったら true、止められた（ゲームの確認の窓を出したなど）・戻る先が無いなら false。
// 返す関数は、戻る操作をして、その結果（閉じた・移ったら true）を返す
export function useMobileBack(canLeave: boolean, back: () => boolean): () => Promise<boolean> {
  const closable = useSyncExternalStore(watchEscape, hasEscape);
  const canBack = canLeave || closable;
  const armed = useRef(false);
  const pending = useRef<"gesture" | "disarm" | null>(null);
  const waiting = useRef<((handled: boolean) => void) | null>(null); // 指の払いから履歴を戻したとき、結果を待っている人
  const latest = useRef(back);
  latest.current = back;
  const [generation, setGeneration] = useState(0);

  useLayoutEffect(() => {
    if (!USE_BROWSER_HISTORY || pending.current) return;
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
    if (!USE_BROWSER_HISTORY) return;
    const onPop = () => {
      if (!armed.current) return;
      armed.current = false;
      const disarming = pending.current === "disarm";
      pending.current = null;
      const handled = !disarming && (closeTopEscape() || latest.current());
      waiting.current?.(handled);
      waiting.current = null;
      // 戻った先にも履歴があるなら、次の「戻る」のための段を用意する。
      setGeneration((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return useCallback(() => new Promise<boolean>((resolve) => {
    if (pending.current) {
      resolve(false); // 履歴が移る途中に、もう一度戻らない。
    } else if (armed.current) {
      pending.current = "gesture";
      waiting.current = resolve; // 結果は、履歴が戻った（popstate）ときに返す
      window.history.back();
    } else {
      resolve(closeTopEscape() || latest.current());
    }
  }), []);
}
