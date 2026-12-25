// 長い曲の表で、見えている所の前後の行だけを描く。残りは同じ高さのすき間を空けておくので、
// 表の長さは最初から全曲分になり、スクロールバーのつまみの大きさと位置が途中で変わらない。
import { useEffect, useState, type RefObject } from "react";
import { DRAW_ALL_ROWS, drawnRows, FIRST_WINDOW, windowAt, type RowWindow } from "./rowWindow";

// page：今のページ（一覧の種類と、開いているアルバムなど）。filter：検索・並べ替え・絞り込みの条件。
// saved：ページごとの、描いていた範囲（戻ったときに使う）
export function useRowWindow(page: string, filter: string, saved: RefObject<Map<string, RowWindow>>, total: number) {
  // ページを移ったときは、そのページで前に描いていた範囲から始める（App が覚えた位置に戻したとき、空白から始まらないように）。
  // 位置を戻すのは描いた直後なので、useEffect では間に合わず、描いている途中で決める
  const [rows, setRows] = useState(() => saved.current.get(page) ?? FIRST_WINDOW);
  const [rowsFor, setRowsFor] = useState({ page, filter });
  if (rowsFor.page !== page || rowsFor.filter !== filter) {
    saved.current.set(rowsFor.page, rows);
    setRowsFor({ page, filter });
    setRows((rowsFor.page !== page && saved.current.get(page)) || { ...FIRST_WINDOW, rowHeight: rows.rowHeight });
  }

  // ref ではなく state に持つ：ホームなど、表が無い画面から移ったときに、表が現れたことを知るため
  const [table, setTable] = useState<HTMLTableElement | null>(null);
  useEffect(() => {
    const scroller = table?.closest<HTMLElement>(".content");
    if (!table || !scroller || total <= DRAW_ALL_ROWS) return;
    // 指で触れている行や、運んでいる行を消すと、離したことが届かなくなる。その間は、描いた行を減らさない
    let touching = false;
    let dragging = false;
    const update = () => {
      const row = table.tBodies[0]?.querySelector<HTMLElement>("tr[data-id]");
      const rowHeight = row?.getBoundingClientRect().height;
      if (!rowHeight) return; // 隠れている
      const above = scroller.getBoundingClientRect().top - table.tBodies[0].getBoundingClientRect().top;
      setRows((cur) => windowAt(cur, { above, view: scroller.clientHeight, rowHeight, total, held: touching || dragging }));
    };
    const onTouch = (event: TouchEvent) => { touching = event.touches.length > 0; if (!touching) update(); };
    const onDrag = (event: DragEvent) => { dragging = event.type === "dragstart"; if (!dragging) update(); };
    const observer = new ResizeObserver(update); // 行の高さ（ジャケットの大きさ）や、本文の大きさが変わったとき
    observer.observe(table);
    observer.observe(scroller);
    scroller.addEventListener("scroll", update, { passive: true });
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) table.addEventListener(type, onTouch, { passive: true });
    for (const type of ["dragstart", "dragend"] as const) table.addEventListener(type, onDrag);
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", update);
      for (const type of ["touchstart", "touchend", "touchcancel"] as const) table.removeEventListener(type, onTouch);
      for (const type of ["dragstart", "dragend"] as const) table.removeEventListener(type, onDrag);
    };
  }, [table, total]);

  const drawn = drawnRows(rows, total);
  // その行を描く。すでに描いていれば true
  function showRow(index: number): boolean {
    if (index >= drawn.start && index < drawn.end) return true;
    setRows((cur) => windowAt(cur, { above: index * cur.rowHeight, view: 0, rowHeight: cur.rowHeight, total, held: false }));
    return false;
  }

  return { rows: { ...drawn, rowHeight: rows.rowHeight }, setTable, showRow };
}
