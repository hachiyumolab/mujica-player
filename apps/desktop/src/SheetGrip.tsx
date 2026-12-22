// 下から出るシートのつまみ。置いた場所の親の要素を、指で下げて閉じられるシートにする。
//   ・縦に動かすと、シートが指についてくる。中身がスクロールしている間は、スクロールを優先する（つまみからなら、いつでも動かせる）
//   ・十分に下げるか、下へ払って離すと、そのまま下へ滑って閉じる。足りなければ元へ戻る
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { reducedMotion } from "./device";
import { addSample, closesSheet, SHEET_AXIS_PX, SHEET_EASE, SHEET_SETTLE_MS, type SheetSample } from "./sheetDrag";

// 取り消された動き（もう一度つかんだなど）は、何もしない
const ignoreCancel = () => {};

// scrim：後ろの暗い膜。シートを下げた分だけ薄くする
export function SheetGrip({ onClose, scrim }: { onClose: () => void; scrim?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const grip = ref.current;
    const sheet = grip?.parentElement;
    if (!grip || !sheet) return;
    let start: { x: number; y: number } | null = null;
    let vertical = false;
    let offset = 0;
    let samples: SheetSample[] = [];
    let sliding: Animation[] = [];

    const place = (y: number) => {
      offset = y;
      sheet.style.transform = y > 0 ? `translateY(${y}px)` : "";
      if (scrim?.current) scrim.current.style.opacity = y > 0 ? String(Math.max(0, 1 - y / sheet.offsetHeight)) : "";
    };
    // 今の位置から y まで滑らせる
    const slideTo = async (y: number) => {
      const targets = [sheet, scrim?.current].filter((el) => !!el);
      const from = targets.map((el) => ({ transform: el.style.transform || "none", opacity: el.style.opacity || "1" }));
      place(y);
      if (reducedMotion()) return;
      sliding = targets.map((el, i) => el.animate([from[i], { transform: el.style.transform || "none", opacity: el.style.opacity || "1" }],
        { duration: SHEET_SETTLE_MS, easing: SHEET_EASE }));
      await Promise.all(sliding.map((animation) => animation.finished));
    };

    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      // つまみを出していない幅では、シートではない。中身がスクロールしている場所と、並べ替えのつまみなどは、その操作に任せる
      let blocked = e.touches.length !== 1 || !grip.offsetHeight || (e.target !== grip && sheet.scrollTop > 0);
      for (let el = e.target as Element | null; el && el !== sheet; el = el.parentElement) blocked ||= el.scrollTop > 0 || el.hasAttribute("data-swipe-ignore");
      start = blocked ? null : { x: touch.clientX, y: touch.clientY };
      vertical = false;
      samples = start ? addSample([], { y: start.y, at: e.timeStamp }) : [];
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const touch = e.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!vertical) {
        // 上への動きは中身のスクロール、横の動きはほかの操作に任せる
        if (Math.abs(dx) > Math.abs(dy) || (dy < 0 && e.target !== grip)) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) >= SHEET_AXIS_PX) start = null;
          return;
        }
        // 向きが決まる前でも、下向きならスクロールを始めさせない（始まると、あとから止められない）
        e.preventDefault();
        if (Math.abs(dy) < SHEET_AXIS_PX) return;
        vertical = true;
      }
      e.preventDefault();
      samples = addSample(samples, { y: touch.clientY, at: e.timeStamp });
      place(Math.max(0, dy));
    };
    const release = (canClose: boolean) => {
      if (!start) return;
      start = null;
      if (!vertical) return;
      if (canClose && closesSheet(offset, sheet.offsetHeight, samples)) {
        sheet.style.pointerEvents = "none";
        slideTo(window.innerHeight - sheet.getBoundingClientRect().top + offset).then(() => close.current(), ignoreCancel);
      } else slideTo(0).catch(ignoreCancel);
    };
    const onEnd = () => release(true);
    const onCancel = () => release(false);
    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd, { passive: true });
    sheet.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      sliding.forEach((animation) => animation.cancel());
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onCancel);
    };
  }, [scrim]);

  return <div ref={ref} className="sheet-grip" aria-hidden="true" />;
}
