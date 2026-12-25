// OS 標準のスクロールバーを隠し、中身の上に細いつまみを浮かせて描く（別のアプリの同じ名前の部品を移したもの）。
// 使い方は、スクロールする要素の最後の子として置くだけ。置いた場所の親が対象になる。レイアウトの幅は使わない。
// スクロール中とドラッグ中、マウスを端に寄せたときに見せる。つまみは、指でもマウスでもつかんで動かせる。
// 上の一部を、ほかの要素が覆っているときは、覆われた高さ（px）を host の data-covered-top に書いておく。つまみは、見えている範囲の中だけを動く。
//
// つまみは、スクロールする要素の中ではなく、隣に描く。中に置くと、指で速く送ったときに、位置の計算が届くまで中身と一緒に流れて、
// 逆の向きへ跳ねて見える（iPhone は、画面のスクロールを JavaScript より先に進めるため）。
// 画面に固定した窓（メニューなど）と dialog だけは、隣に置くと重なりや場所が合わないので、中に描く。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { thumbMetrics, scrollForThumb } from "./scrollThumb";
import "./OverlayScrollbar.css";

const HIDE_MS = 900; // スクロールが止まってから隠すまで
const HIDE_TOUCH_MS = 1600; // 指では、止まってからつかみに行く間を長めに取る
const EDGE_PX = 16; // マウスがこの距離まで端に寄ったら、つまみを見せる

type Props = {
  axis?: "x" | "y";
  as?: "div" | "li"; // 一覧（ol・ul）の中では li にする
};

export function OverlayScrollbar({ axis = "y", as: Tag = "div" }: Props) {
  const markerRef = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<{ host: HTMLElement; inside: boolean } | null>(null);
  const [thumb, setThumb] = useState<HTMLDivElement | null>(null);
  const [active, setActive] = useState(false);

  useLayoutEffect(() => {
    const host = markerRef.current?.parentElement;
    if (host) setPlace({ host, inside: host instanceof HTMLDialogElement || getComputedStyle(host).position === "fixed" });
  }, []);

  useEffect(() => {
    if (!place || !thumb) return;
    const { host: el, inside } = place;
    const vertical = axis === "y";
    let dragging = false;
    let hovering = false;
    let hideTimer: number | undefined;
    let endDrag: (() => void) | undefined;

    el.classList.add("overlay-scroll-host");

    const covered = () => (vertical ? Number(el.dataset.coveredTop) || 0 : 0);
    const position = () => (vertical ? el.scrollTop : el.scrollLeft);
    const metrics = () => thumbMetrics({
      view: vertical ? el.clientHeight - covered() : el.clientWidth,
      content: vertical ? el.scrollHeight : el.scrollWidth,
      scrolled: position(),
    });
    const scrollToPosition = (value: number) => {
      if (vertical) el.scrollTop = value;
      else el.scrollLeft = value;
    };

    // clamp は中身の増減のときだけ。スクロール中に詰めると、端で弾む動き（macOS・iOS）を打ち消してしまう
    const update = (clamp: boolean) => {
      // 画面の幅によって、スクロールしない指定に戻る要素もある
      const overflow = vertical ? getComputedStyle(el).overflowY : getComputedStyle(el).overflowX;
      // 中に描いたつまみは中身の高さに数えられるので、外して測る（中身が減ったときに、つまみの分だけ、何も無いところが残らないように）
      if (clamp && inside) thumb.style.display = "none";
      const m = metrics();
      if ((!dragging && overflow !== "auto" && overflow !== "scroll") || !m.needed) {
        thumb.style.display = "none";
        return;
      }
      // 中身が減って、もう存在しない位置を指していたら、最後の位置まで詰める
      if (clamp && position() > m.max) scrollToPosition(m.max);
      thumb.style.display = "";
      thumb.style[vertical ? "height" : "width"] = `${m.length}px`;
      const along = covered() + m.offset + (inside ? position() : 0);
      const left = inside ? 0 : el.offsetLeft + el.clientLeft;
      const top = inside ? 0 : el.offsetTop + el.clientTop;
      thumb.style.transform = vertical
        ? `translate(${left + el.clientWidth - thumb.offsetWidth}px, ${top + along}px)`
        : `translate(${left + along}px, ${top + el.clientHeight - thumb.offsetHeight}px)`;
    };

    const show = (hideAfter: number) => {
      setActive(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        if (!dragging && !hovering) setActive(false);
      }, hideAfter);
    };
    const touch = window.matchMedia("(hover: none)").matches;
    const onScroll = () => {
      update(false);
      show(touch ? HIDE_TOUCH_MS : HIDE_MS);
    };
    const hover = (near: boolean) => {
      if (near === hovering) return;
      hovering = near;
      if (near) update(false);
      show(HIDE_MS);
    };
    const onMouseMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !vertical) return;
      hover(el.getBoundingClientRect().right - event.clientX <= EDGE_PX);
    };
    const onEnter = (event: PointerEvent) => { if (event.pointerType === "mouse") hover(true); };
    const onLeave = () => hover(false);

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation(); // 後ろの画面の払う操作などに渡さない
      dragging = true;
      setActive(true);
      thumb.setPointerCapture(event.pointerId);
      thumb.dataset.dragging = "";
      // 指で払った勢いが残っていると、つまみの動きと取り合いになるので、つかんでいる間は、指のスクロールを止める
      if (event.pointerType === "touch") el.style[vertical ? "overflowY" : "overflowX"] = "hidden";
      const start = vertical ? event.clientY : event.clientX;
      const startAt = covered() + metrics().offset;
      const move = (e: PointerEvent) => {
        if (e.pointerId !== event.pointerId) return;
        // つかんでいる間に、上の行がたたまれたり、続きが届いたりするので、そのつど測る
        scrollToPosition(scrollForThumb(metrics(), startAt + (vertical ? e.clientY : e.clientX) - start - covered()));
      };
      endDrag = () => {
        dragging = false;
        delete thumb.dataset.dragging;
        el.style.removeProperty(vertical ? "overflow-y" : "overflow-x");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", endDrag!);
        window.removeEventListener("pointercancel", endDrag!);
        endDrag = undefined;
        show(touch ? HIDE_TOUCH_MS : HIDE_MS);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", endDrag);
      window.addEventListener("pointercancel", endDrag);
    };
    // つまみを押して離しただけのときに、後ろの画面を閉じるなどの操作が動かないようにする
    const onClick = (event: MouseEvent) => event.stopPropagation();
    const refresh = () => update(true);

    refresh();
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("pointermove", onMouseMove, { passive: true });
    el.addEventListener("pointerleave", onLeave);
    thumb.addEventListener("pointerenter", onEnter);
    thumb.addEventListener("pointerleave", onLeave);
    thumb.addEventListener("pointerdown", onPointerDown);
    thumb.addEventListener("click", onClick);
    window.addEventListener("resize", refresh);

    // 要素自身の大きさと、中身の大きさの両方を見張る（高さが固定の要素は、中身が減っても自身は変わらないため）
    const sizeWatch = new ResizeObserver(refresh);
    const observe = () => {
      sizeWatch.disconnect();
      sizeWatch.observe(el);
      for (const child of el.children) if (child !== thumb) sizeWatch.observe(child);
    };
    observe();
    const contentWatch = new MutationObserver((records) => {
      if (records.some((record) => record.target === el && record.type === "childList")) observe();
      refresh();
    });
    contentWatch.observe(el, { childList: true, subtree: true, characterData: true });

    return () => {
      endDrag?.();
      window.clearTimeout(hideTimer);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointermove", onMouseMove);
      el.removeEventListener("pointerleave", onLeave);
      thumb.removeEventListener("pointerenter", onEnter);
      thumb.removeEventListener("pointerleave", onLeave);
      thumb.removeEventListener("pointerdown", onPointerDown);
      thumb.removeEventListener("click", onClick);
      window.removeEventListener("resize", refresh);
      sizeWatch.disconnect();
      contentWatch.disconnect();
      el.classList.remove("overlay-scroll-host");
    };
  }, [axis, place, thumb]);

  return (
    <>
      <Tag ref={(node: HTMLElement | null) => { markerRef.current = node; }} hidden />
      {place?.host.parentElement && createPortal(
        <div ref={setThumb} className={`overlay-scrollbar overlay-scrollbar-${axis}`} data-state={active ? "active" : "idle"} data-swipe-ignore="" aria-hidden="true" />,
        place.inside ? place.host : place.host.parentElement,
      )}
    </>
  );
}
