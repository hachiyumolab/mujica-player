// 一覧の大きさ（タイルの幅・表のジャケット）を、スライダー・⌘＋ホイール・ピンチで変える。
import { useEffect, useRef, type RefObject } from "react";
import { t } from "../i18n";
import { THUMB_MAX, THUMB_MIN, TILE_MAX, TILE_MIN, clampSize, pinchColumns, wheelTileStep, type GridKind } from "./gridView";
import type { GridPrefs } from "./useGridPrefs";

type Zoom = { id: string; label: string; size: number; min: number; max: number; set: (size: number) => void };

export function useGridZoom({ active, rootRef, tileKind, thumbKind, prefs }: {
  active: boolean;
  rootRef: RefObject<HTMLElement | null>;
  tileKind: GridKind | null; // タイルで見せているページ
  thumbKind: GridKind | "songs" | null; // 表のジャケットの大きさを変えられるページ
  prefs: GridPrefs;
}): Zoom | null {
  // 下のスライダー・ピンチ・⌘＋ホイールで変える「大きさ」：タイルならタイルの幅、表なら行の左のジャケットの大きさ。
  // 表とタイルのどちらでもスライダーが同じ場所にあり、意味のある操作になる（切り替えても何も消えない・動かない）
  const zoom: Zoom | null =
    tileKind !== null
      ? { id: `tile.${tileKind}`, label: t("lib.tileSize"), size: prefs.tileSize[tileKind], min: TILE_MIN, max: TILE_MAX,
        set: (size) => prefs.setTileSize(tileKind, size) }
      : thumbKind !== null
        ? { id: `thumb.${thumbKind}`, label: t("lib.thumbSize"), size: prefs.thumbSize[thumbKind], min: THUMB_MIN, max: THUMB_MAX,
          set: (size) => prefs.setThumbSize(thumbKind, size) }
        : null;

  // 大きさを、⌘ / Ctrl＋ホイールと、トラックパッドのピンチでも変える（デスクトップの定番の操作）。
  // Mac の WebView（WebKit）はピンチを gesture のイベントで、ほかは Ctrl 付きのホイールで知らせるので、両方を受ける
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    if (!active || zoom === null) return;
    const scroller = rootRef.current?.closest<HTMLElement>(".content");
    if (!scroller) return;
    // 細かい動き（ゆっくりのピンチ）は 4px 刻みの丸めで消えてしまうので、丸める前の値を足し込んでおく
    let raw = zoomRef.current?.size ?? 0;
    const apply = (next: number) => {
      const z = zoomRef.current;
      if (!z) return;
      raw = Math.min(z.max, Math.max(z.min, next));
      const size = clampSize(raw, z.min, z.max);
      if (size !== z.size) z.set(size);
    };
    // スライダーなどで変わっていたら、足し込みを今の大きさに合わせ直す
    const current = () => {
      const z = zoomRef.current;
      if (z && Math.abs(raw - z.size) >= 4) raw = z.size;
      return raw;
    };
    // 指 2 本のピンチ（スマホ・タブレット）。スマホ幅のタイルは列の数を、それ以外は大きさを変える
    let fingers: { distance: number; size: number; cols: number } | null = null;
    const spread = (list: TouchList) => Math.hypot(list[0].clientX - list[1].clientX, list[0].clientY - list[1].clientY);
    const columnsNow = () => {
      const grid = rootRef.current?.querySelector(".lib-albums");
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const cols = tileKind !== null && scroller.closest(".app.mobile") ? columnsNow() : 0;
      fingers = { distance: spread(e.touches), size: current(), cols };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!fingers || e.touches.length !== 2) return;
      e.preventDefault();
      const scale = spread(e.touches) / fingers.distance;
      if (fingers.cols && tileKind !== null) {
        prefs.setTileCols(tileKind, pinchColumns(fingers.cols, scale));
      } else apply(fingers.size * scale);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) fingers = null;
    };
    let pinching = false; // gesture のイベントでピンチ中（同じ動きの Ctrl 付きホイールは無視する）
    let pinchBase = 0; // ピンチを始めたときの大きさ
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // ふつうのホイールは、そのままスクロール
      e.preventDefault();
      const z = zoomRef.current;
      // 1 目盛りの量は、範囲の広さに合わせる（タイルは 12px、ジャケットはそれより小さく）
      if (!pinching && z) apply(current() + wheelTileStep(e.deltaY) * ((z.max - z.min) / (TILE_MAX - TILE_MIN)));
    };
    // gesture のイベントは WebKit だけのもの（型が無いので、使う scale だけを読む）
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      pinching = true;
      pinchBase = current();
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (fingers) return; // 指の操作は、上の touch のイベントで受け取っている
      apply(pinchBase * ((e as Event & { scale?: number }).scale ?? 1));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      pinching = false;
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("gesturestart", onGestureStart);
    scroller.addEventListener("gesturechange", onGestureChange);
    scroller.addEventListener("gestureend", onGestureEnd);
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("gesturestart", onGestureStart);
      scroller.removeEventListener("gesturechange", onGestureChange);
      scroller.removeEventListener("gestureend", onGestureEnd);
    };
  }, [active, zoom?.id]);

  return zoom;
}
