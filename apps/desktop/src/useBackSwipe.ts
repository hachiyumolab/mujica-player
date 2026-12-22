// 指の横払いを、アプリの戻る操作につなぐ。
// 左端から払うと、メインの画面が指についてきて、後ろに 1 つ前の画面が見える。離したときに十分引いていれば、
// 画面を右へ送り出してから戻る。足りなければ、画面は元の位置へ戻る。
// 後ろの画面は、払っている間だけ App が描く本物の画面（写しではない）。位置だけを、ここで手前の画面にそろえる。
// 動きの終わりは、時間ではなく Web Animations の完了（finished）で受け取る。
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { backSwipeAxis, behindStyle, commitsBack, keepsTouch, startsAtBackEdge } from "./backSwipe";
import { reducedMotion } from "./device";
import { hasModal } from "./escapeStack";

type Options = {
  enabled: boolean;
  onBack: () => Promise<boolean>; // 戻る操作。閉じた・移ったら true、止められたら false
  pane: () => HTMLElement | null; // 指についてくる画面。null なら、ついてこずに指を離した時点で戻る
  onBehind: (shown: boolean) => void; // 後ろの画面を出す・しまう
  pageKey: string; // 今のページを表す文字。変わったら、戻る操作で画面が切り替わったとみなす
};

const SLIDE_MS = 200; // 画面を送り出す・元へ戻す動きの長さ

function clearPane(pane: HTMLElement) {
  pane.style.transform = "";
  pane.classList.remove("back-dragging");
}

// 画面を今の位置から x へ滑らせる。終わった位置は style に残す
function slideTo(pane: HTMLElement, x: number, easing: string): Animation {
  const from = pane.style.transform || "none";
  const to = x === 0 ? "none" : `translateX(${x}px)`;
  pane.style.transform = x === 0 ? "" : to;
  return pane.animate([{ transform: from }, { transform: to }], { duration: SLIDE_MS, easing });
}

// 取り消された動き（次の払いが始まったなど）は、何もしない
const ignoreCancel = () => {};

export function useBackSwipe(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const { enabled, pageKey } = options;
  const leaving = useRef<HTMLElement | null>(null); // 戻ると決めて、右へ送り出した画面
  const arrived = useRef(false); // 今のページへ、画面を送り出して来たか（来たなら、もう見えていたので、入ってくる動きは付けない）
  const behind = useRef<HTMLElement | null>(null);
  const position = useRef({ x: 0, width: 0 }); // 手前の画面の今の位置（後ろの画面は遅れて現れるので、現れたときに合わせる）
  const behindRef = useCallback((el: HTMLElement | null) => {
    behind.current = el;
    if (el) Object.assign(el.style, behindStyle(position.current.x, position.current.width));
  }, []);
  // 手前と後ろの画面を、x まで一緒に滑らせる
  const slideBoth = useCallback((pane: HTMLElement, x: number, easing: string) => {
    const { x: from, width } = position.current;
    position.current.x = x;
    const back = behind.current;
    if (back) {
      Object.assign(back.style, behindStyle(x, width));
      back.animate([{ ...behindStyle(from, width) }, { ...behindStyle(x, width) }], { duration: SLIDE_MS, easing });
    }
    return slideTo(pane, x, easing).finished;
  }, []);
  // 画面を元の位置に置き、後ろの画面をしまう
  const reset = useCallback((pane: HTMLElement) => {
    clearPane(pane);
    latest.current.onBehind(false);
  }, []);
  const slideHome = useCallback((pane: HTMLElement) => {
    if (reducedMotion()) reset(pane);
    else slideBoth(pane, 0, "ease-out").then(() => reset(pane), ignoreCancel);
  }, [reset, slideBoth]);

  const settle = useCallback((changed: boolean) => {
    const pane = leaving.current;
    leaving.current = null;
    if (changed) arrived.current = pane !== null;
    if (!pane) return;
    // ページが変わったら、手前の画面が、後ろに見えていた画面と同じ中身になっている。その場で入れ替える
    if (changed) reset(pane);
    else slideHome(pane); // 戻れなかった（止められた）
  }, [reset, slideHome]);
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
      if (animate) slideHome(dropped);
      else reset(dropped);
    };
    const cancel = () => { start = null; axis = null; dropPane(true); };
    // OS の「戻る」と重なったときは、画面を動かさず、すぐ元に戻す
    const cancelNow = () => { start = null; axis = null; dropPane(false); };
    const onPop = () => { osBack = true; cancelNow(); };
    const onStart = (e: TouchEvent) => {
      cancel();
      const t = e.touches[0];
      if (e.touches.length !== 1 || !startsAtBackEdge(t.clientX) || keepsTouch(e.target) || hasModal()) return;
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
        if (!pane) {
          pane = latest.current.pane();
          if (pane) {
            for (const el of [pane, behind.current]) el?.getAnimations().forEach((animation) => animation.cancel()); // 戻りかけの動きを止めて、指に合わせる
            pane.classList.add("back-dragging");
            position.current.width = pane.offsetWidth;
            latest.current.onBehind(true);
          }
        }
        if (pane) {
          const x = Math.max(0, t.clientX - start.x);
          position.current.x = x;
          pane.style.transform = `translateX(${x}px)`;
          if (behind.current) Object.assign(behind.current.style, behindStyle(x, position.current.width));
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
      if (!from || !t || t.identifier !== from.id || e.touches.length !== 0 || !horizontal || hasModal()) { dropPane(true); return; }
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      const speed = last.t > before.t ? (last.x - before.x) / (last.t - before.t) : 0;
      const width = dragged?.offsetWidth ?? window.innerWidth;
      if (!commitsBack(dx, dy, speed, width)) { dropPane(true); return; }
      if (!dragged || reducedMotion()) { dropPane(false); void latest.current.onBack(); return; }
      // 画面を右へ送り出し、送り出し終えてから戻る。ページが切り替わったら、後ろの画面と入れ替える（settle）
      pane = null;
      leaving.current = dragged;
      slideBoth(dragged, width, "ease-out").then(async () => {
        if (leaving.current !== dragged) return; // ページが切り替わった（OS の戻るで切り替わった場合も含む）
        // OS の戻るを受け取ったのにページが変わっていなければ、止められた（ゲームの結果の画面など）。
        // OS の戻るの処理（popstate）は、送り出しの終わりより前に、描画まで済んでいる
        if (osBack || !(await latest.current.onBack())) settle(false);
      }, ignoreCancel);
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
  }, [enabled, settle, reset, slideBoth, slideHome]);

  return { behindRef, arrived };
}
