// 横に並べた棚（はみ出す分は横にスクロール）。onExpand を渡すと、「すべて表示」で折り返した一覧に開ける
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./Shelf.css";
import { TOUCH } from "../device";
import { BackIcon } from "../icons";
import { t } from "../i18n";
import { OverlayScrollbar } from "../OverlayScrollbar";

const SHELF_MAX = 30; // 横に並べる数。残りは「すべて表示」で見せる

export function Shelf<T>({ title, items, tile, tileWidth = 152, expanded = false, onExpand, left = 0, onLeft }: {
  title: string;
  items: T[];
  tile: (item: T) => ReactNode;
  tileWidth?: number;
  expanded?: boolean;
  onExpand?: () => void; // 開く・折りたたむ
  left?: number; // 表示したときの、横の位置（ほかのページから戻ったときのため）
  onLeft?: (left: number) => void;
}) {
  // 左右に続きがあるか（パソコンで、前後へ動かす矢印を出す）
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ prev: false, next: false });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const prev = el.scrollLeft > 1;
    const next = el.scrollLeft < el.scrollWidth - el.clientWidth - 1;
    setMore((cur) => (cur.prev === prev && cur.next === next ? cur : { prev, next }));
  }, []);
  useLayoutEffect(() => {
    if (row.current) row.current.scrollLeft = left;
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!row.current) return;
    const watch = new ResizeObserver(measure);
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [measure, items.length, expanded]);
  // 端で切れているタイルが次に見えるように、1 枚分だけ重ねて動かす
  const step = tileWidth + 20;
  const move = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * Math.max(step, row.current.clientWidth - step), behavior: "smooth" });

  if (items.length === 0) return null;
  const overflowing = more.prev || more.next || items.length > SHELF_MAX;
  return (
    <section className="shelf" aria-label={title} style={{ "--shelf-tile": `${tileWidth}px` } as CSSProperties}>
      <div className="shelf-head">
        <h2 className="shelf-title">{title}</h2>
        {onExpand && (expanded || overflowing) && (
          <button type="button" className="link" aria-expanded={expanded} onClick={onExpand}>{t(expanded ? "lib.collapse" : "lib.showAllBtn")}</button>
        )}
        {!TOUCH && !expanded && (more.prev || more.next) && (
          <div className="nav-hist shelf-moves">
            <button type="button" disabled={!more.prev} aria-label={t("home.shelfPrev")} title={t("home.shelfPrev")} onClick={() => move(-1)}><BackIcon /></button>
            <button type="button" disabled={!more.next} aria-label={t("home.shelfNext")} title={t("home.shelfNext")} onClick={() => move(1)}><BackIcon className="flip" /></button>
          </div>
        )}
      </div>
      {expanded ? <div className="shelf-grid">{items.map(tile)}</div> : (
        <div className="shelf-row" ref={row} onScroll={(e) => { measure(); onLeft?.(e.currentTarget.scrollLeft); }}>
          {items.slice(0, SHELF_MAX).map(tile)}
          <OverlayScrollbar axis="x" />
        </div>
      )}
    </section>
  );
}
