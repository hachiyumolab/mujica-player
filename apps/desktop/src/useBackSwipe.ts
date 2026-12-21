// 指の横払いを、アプリの戻る操作につなぐ。
// 左端から払うと、メインの画面が指についてくる。離したときに十分引いていれば、画面を右へ送り出して 1 つ前へ戻り、
// 前の画面が左から滑り込む。足りなければ、画面は元の位置へ戻る。
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { BACK_OVERLAY, backSwipeAxis, canStartBackSwipe, commitsBack, keepsTouch } from "./backSwipe";

type Options = {
  enabled: boolean;
  anywhere: boolean; // スマホの詳細画面では画面内からの右払いも使える
  onBack: () => void;
  pane: () => HTMLElement | null; // 指についてくる画面。null なら、ついてこずに指を離した時点で戻る
  pageKey: string; // 今のページを表す文字。変わったら、戻る操作で画面が切り替わったとみなす
};

const SLIDE_MS = 200; // 画面を送り出す・戻す時間
const GIVE_UP_MS = 600; // 戻る操作のあと、ページが切り替わらなければ（確認の窓が出たなど）、画面を元の位置へ戻す

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clearPane(pane: HTMLElement) {
  pane.style.transform = "";
  pane.style.transition = "";
  pane.classList.remove("back-dragging");
}

export function useBackSwipe(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const { enabled, anywhere, pageKey } = options;
  // 戻ると決めて、画面を右へ送り出した画面。ページが切り替わるのを待って、前の画面を滑り込ませる
  const leaving = useRef<{ pane: HTMLElement; timer: number } | null>(null);

  const settle = useCallback((changed: boolean) => {
    const current = leaving.current;
    if (!current) return;
    leaving.current = null;
    window.clearTimeout(current.timer);
    const { pane } = current;
    if (changed) {
      clearPane(pane);
      pane.classList.add("back-enter");
      pane.addEventListener("animationend", () => pane.classList.remove("back-enter"), { once: true });
    } else {
      pane.style.transition = `transform ${SLIDE_MS}ms ease-out`;
      pane.style.transform = "";
      window.setTimeout(() => clearPane(pane), SLIDE_MS);
    }
  }, []);
  useLayoutEffect(() => settle(true), [pageKey, settle]);

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; id: number } | null = null;
    let axis: ReturnType<typeof backSwipeAxis> = null;
    let pane: HTMLElement | null = null; // 指についてきている画面
    let last = { x: 0, t: 0 }; // 直近の 2 回の指の位置（離したときの速さを出す）
    let before = last;
    // この払いの間に、OS の「戻る」を受け取ったか。受け取っていれば、OS がすでに戻したので、アプリは戻さない
    let osBack = false;
    const dropPane = (animate: boolean) => {
      const dropped = pane;
      pane = null;
      if (!dropped) return;
      if (!animate || reducedMotion()) { clearPane(dropped); return; }
      dropped.style.transition = `transform ${SLIDE_MS}ms ease-out`;
      dropped.style.transform = "";
      window.setTimeout(() => clearPane(dropped), SLIDE_MS);
    };
    const cancel = () => { start = null; axis = null; dropPane(true); };
    // OS の「戻る」と重なったときは、画面を動かさず、すぐ元に戻す
    const cancelNow = () => { start = null; axis = null; dropPane(false); };
    const onPop = () => { osBack = true; cancelNow(); };
    const onStart = (e: TouchEvent) => {
      cancel();
      const t = e.touches[0];
      if (e.touches.length !== 1 || !canStartBackSwipe(t.clientX, anywhere) || keepsTouch(e.target) || document.querySelector(BACK_OVERLAY)) return;
      start = { x: t.clientX, y: t.clientY, id: t.identifier };
      osBack = false;
      last = before = { x: t.clientX, t: e.timeStamp };
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      // 再生画面を下へ閉じる操作などが先に指をつかんだら、その操作に任せる。
      if (e.defaultPrevented && axis !== "back") { cancel(); return; }
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.identifier !== start.id) { cancel(); return; }
      axis ??= backSwipeAxis(t.clientX - start.x, t.clientY - start.y);
      if (axis === "other") { cancel(); return; }
      if (axis === "back") {
        // 横払いと決まったら、ブラウザの横方向の既定動作との重複を防ぐ。
        if (!e.cancelable) { cancel(); return; }
        e.preventDefault();
        if (leaving.current) return; // 前の戻る操作の送り出しが終わるまで待つ
        pane ??= latest.current.pane();
        if (pane) {
          pane.classList.add("back-dragging");
          pane.style.transition = "none";
          pane.style.transform = `translateX(${Math.max(0, t.clientX - start.x)}px)`;
        }
        before = last;
        last = { x: t.clientX, t: e.timeStamp };
      }
    };
    const onEnd = (e: TouchEvent) => {
      const from = start;
      const horizontal = axis === "back";
      const dragged = pane;
      start = null;
      axis = null;
      const t = e.changedTouches[0];
      if (!from || !t || t.identifier !== from.id || e.touches.length !== 0 || !horizontal || document.querySelector(BACK_OVERLAY)) { dropPane(true); return; }
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      const speed = last.t > before.t ? (last.x - before.x) / (last.t - before.t) : 0;
      const width = dragged?.offsetWidth ?? window.innerWidth;
      if (!commitsBack(dx, dy, speed, width)) { dropPane(true); return; }
      if (!dragged || reducedMotion()) { dropPane(false); latest.current.onBack(); return; }
      // 画面を右へ送り出し、終わってから戻る。ページが切り替わったら、前の画面を滑り込ませる
      pane = null;
      dragged.style.transition = `transform ${SLIDE_MS}ms ease-in`;
      dragged.style.transform = `translateX(${width}px)`;
      const entry = { pane: dragged, timer: 0 };
      leaving.current = entry;
      window.setTimeout(() => {
        if (leaving.current !== entry) return;
        if (!osBack) latest.current.onBack();
        entry.timer = window.setTimeout(() => settle(false), GIVE_UP_MS);
      }, SLIDE_MS);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("popstate", onPop);
    window.addEventListener("blur", cancelNow);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", cancel);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("blur", cancelNow);
      dropPane(false);
    };
  }, [enabled, anywhere, settle]);
}
