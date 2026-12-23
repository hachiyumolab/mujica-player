// 曲の表で描く行数。数千曲でも重くならないよう、スクロールに合わせて足していく。
import { useEffect, useState, type RefObject } from "react";

const ROW_STEP = 300; // 一度に描く行数

// page：今のページ（一覧の種類と、開いているアルバムなど）。filter：検索・並べ替え・絞り込みの条件。
// saved：ページごとの、描いていた行数（戻ったときに使う）
export function useRowLimit(page: string, filter: string, saved: RefObject<Map<string, number>>, total: number) {
  // ページを移ったときは、そのページで前に描いていた行数にする。足りないと、App が覚えた深い位置まで戻れない。
  // 検索・並べ替えなどが変わったら、最初の行数に戻す（曲の情報を読み直したときなどには戻さない。スクロールの位置が飛んでしまうため）。
  // 位置を戻すのは描いた直後なので、useEffect では間に合わず、描いている途中で決める
  const [rowLimit, setRowLimit] = useState(() => saved.current.get(page) ?? ROW_STEP);
  const [rowsFor, setRowsFor] = useState({ page, filter });
  if (rowsFor.page !== page || rowsFor.filter !== filter) {
    saved.current.set(rowsFor.page, rowLimit);
    setRowsFor({ page, filter });
    setRowLimit(rowsFor.page !== page ? saved.current.get(page) ?? ROW_STEP : ROW_STEP);
  }

  // 表の下端の目印。ref ではなく state に持つ：
  // ホームなど、表が無い画面から曲の一覧へ移ったときに、目印が現れたことを知って、見張りを作れるようにするため
  const [moreEl, setMoreEl] = useState<HTMLElement | null>(null);
  // 目印が見えてきたら（少し手前から）、続きの行を描く
  useEffect(() => {
    if (!moreEl) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setRowLimit((n) => n + ROW_STEP);
      },
      { root: moreEl.closest(".content"), rootMargin: "800px 0px" },
    );
    observer.observe(moreEl);
    return () => observer.disconnect();
  }, [moreEl, rowLimit, total]);

  // その行まで描く。すでに描いていれば true
  function showRow(index: number): boolean {
    if (index < rowLimit) return true;
    setRowLimit(index + ROW_STEP);
    return false;
  }

  return { rowLimit, setMoreEl, showRow };
}
