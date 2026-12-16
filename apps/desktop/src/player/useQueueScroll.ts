// 再生済みの曲を上に並べた一覧を、「現在」の位置（data-queue-now を付けた行）に合わせる。再生キューと再生画面で共通。
// 開いたときは「現在」が先頭に来て、上へスクロールすると再生済みの曲が見える。
// 曲が変わったときは、「現在」を見ていれば付いていき、ほかの場所を見ていれば動かさない。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const NEAR_PX = 4; // この差までは、同じ位置とみなす

export function useQueueScroll<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const following = useRef(true);
  const [above, setAbove] = useState(false); // 「現在」より上（再生済みの曲）が見えているか

  const measure = useCallback(() => {
    const el = ref.current;
    const now = el?.querySelector("[data-queue-now]");
    if (!el || !now) return null;
    const target = now.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    // 下に並ぶ曲が少ないと、「現在」を先頭まで上げられない。そのときは、いちばん下を「現在」の位置とする
    return { el, target, rest: Math.min(target, el.scrollHeight - el.clientHeight) };
  }, []);

  const align = useCallback(() => {
    const at = measure();
    if (!at) return;
    if (following.current) at.el.scrollTop = at.rest;
    setAbove(at.el.scrollTop < at.target - NEAR_PX);
  }, [measure]);

  useLayoutEffect(align); // 曲や並びが変わって描き直したら、表示の前に合わせる
  // 画面の幅が変わって、隠れていた一覧が出てきたときにも合わせる（一覧はあとから出ることもあるので、描くたびに見張り直す）
  useEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(align);
    watch.observe(ref.current);
    return () => watch.disconnect();
  });

  const onScroll = () => {
    const at = measure();
    if (!at) return;
    following.current = Math.abs(at.el.scrollTop - at.rest) < NEAR_PX;
    setAbove(at.el.scrollTop < at.target - NEAR_PX);
  };
  // 一覧から曲を選んだら、その曲の位置へ移る
  const follow = () => { following.current = true; };

  return { ref, above, onScroll, follow };
}
