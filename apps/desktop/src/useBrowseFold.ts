// スマホ：一覧を下へ送ると、ページ名の行と、検索と並べ替えの行を、スクロールした分だけ少しずつたたむ。
// 上へ戻すと、戻した分だけ出てくる（指の動きについてくる）。途中で止まったときは、近いほう（出す・たたむ）へ寄せる。
//
// 作りの要点：行をたたんでも、本文（.content）の大きさは変えない。
// 本文は、最初から「全部たたんだときの大きさ」にしておき（上を行の高さだけ広げ、同じ高さの余白で今の見た目に合わせる）、
// 行は transform で動かし、本文は見える範囲（clip-path）だけを変える。
// 下の件数の行はたたまない。本文を下へ広げても、一覧の表は枠からはみ出して並ぶので、下の余白がスクロールできる長さに入らず、
// 最後の行が件数の行に隠れてしまう（上は、余白が必ず入る）。
// 高さを変えると、スクロールできる長さが変わって位置が押し戻され、たたんだ行がすぐ戻ってしまう。
// 動きは対象の要素に直接書く（アプリ全体の CSS 変数にすると、書くたびに全要素の見た目を計算し直して重くなる）
import { useEffect, useRef, type RefObject } from "react";
import { foldDistance, foldParts, foldStep, snapTarget, type FoldHeights, type FoldState } from "./browseFold";
import { reducedMotion } from "./device";

const SNAP_AFTER_MS = 140; // スクロールが止まったとみなすまでの時間（スクロールの終わりを知らせる出来事が、古い端末には無い）
const SNAP_MS = 200; // 出し切る・たたみ切るまでの動きの長さ

type Parts = {
  title: HTMLElement | null; // ページ名の行
  chips: HTMLElement[]; // 残す行（切り替えのチップ）。ページ名の行がたたまれた分だけ上がる
  head: HTMLElement | null; // 一覧の見出しの置き場所（検索と並べ替えの行を含む）
  tools: HTMLElement | null; // 検索・並べ替え・再生の行
};

// main：本文（.content）を包む画面。戻る操作の間は、後ろにもう 1 つ画面があるので、その中だけを探す
function partsOf(main: HTMLElement | null | undefined): Parts {
  const find = (selector: string) => main?.querySelector<HTMLElement>(selector) ?? null;
  const title = find(".tab-head-row");
  return {
    title,
    chips: Array.from(title?.parentElement?.children ?? []).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== title),
    head: find(".content-head"),
    tools: find(".content-head .lib-browse-head"),
  };
}

// たたんでいないときの、各行の高さ（transform は高さに影響しないので、いつ測ってもよい）。ページ名の行は、下のあきも含める
function measure(parts: Parts): FoldHeights {
  const gap = parts.title?.parentElement ? parseFloat(getComputedStyle(parts.title.parentElement).rowGap) || 0 : 0;
  return {
    title: parts.title ? parts.title.offsetHeight + gap : 0,
    tools: parts.tools?.offsetHeight ?? 0,
  };
}

const px = (value: number) => `${value}px`;
const rise = (el: HTMLElement | null, move: number) => { if (el) el.style.transform = move ? `translateY(${px(-move)})` : ""; };

// たたむ量（offset）に合わせて、各行と本文の見える範囲を書く。値は整数の px にそろえる（境目に 1 点のすき間ができないように）
function paint(parts: Parts, content: HTMLElement, h: FoldHeights, offset: number) {
  const { title, tools } = foldParts(offset, h);
  if (parts.title) {
    rise(parts.title, title);
    parts.title.style.opacity = offset ? String(1 - title / (h.title || 1)) : "";
  }
  for (const chip of parts.chips) rise(chip, title);
  // 一覧の見出しの置き場所は、その中の行（検索の行の下の、表の列見出しなど）ごと、ページ名と検索の行がたたまれた分だけ上がる
  rise(parts.head, title + tools);
  if (parts.tools) {
    // 検索の行は、切り替えのチップの下へ潜り込む。潜ったぶんを切り取って薄くする
    parts.tools.style.clipPath = tools ? `inset(${px(tools)} 0 0 0)` : "";
    parts.tools.style.opacity = tools ? String(1 - tools / (h.tools || 1)) : "";
  }
  // 本文は、行がかぶさっていない範囲だけを見せる（行の下を、一覧の中身が通らないように）
  const covered = foldDistance(h) - offset;
  content.style.clipPath = foldDistance(h) ? `inset(${px(covered)} 0 0 0)` : "";
  content.dataset.coveredTop = String(covered); // スクロールバーのつまみが、見えている範囲だけを動くように（OverlayScrollbar）
}

// たたんだときの大きさ。本文の上を、行の高さだけ広げる（CSS が --fold-top を読む）
function reserve(content: HTMLElement, h: FoldHeights) {
  content.style.setProperty("--fold-top", px(foldDistance(h)));
}

// onFolded：たたみ切ったかどうか（切ったら、行を操作できないようにする。CSS の browse-folded）
export function useBrowseFold(enabled: boolean, content: RefObject<HTMLElement | null>, resetKey: string, onFolded: (folded: boolean) => void) {
  const reset = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    const state: FoldState = { offset: 0, last: 0, dir: 0 };
    let heights: FoldHeights = { title: 0, tools: 0 };
    let touching = false;
    let idle = 0;
    let tween = 0;
    let folded = false;
    const el = () => content.current;
    const findParts = () => partsOf(el()?.parentElement);

    const apply = (offset: number) => {
      const body = el();
      if (!body) return;
      state.offset = Math.round(offset);
      paint(findParts(), body, heights, state.offset);
      const full = state.offset >= foldDistance(heights) && state.offset > 0;
      if (full !== folded) onFolded((folded = full));
    };
    // 行の高さが変わった・行が現れたり消えたりしたときに測り直す（たたむ量は変わらないように、出した状態に戻す）
    const remeasure = () => {
      const body = el();
      if (!body) return;
      heights = measure(findParts());
      reserve(body, heights);
      apply(Math.min(state.offset, foldDistance(heights)));
    };
    const stopTween = () => { window.cancelAnimationFrame(tween); tween = 0; };
    const snap = () => {
      if (touching) return;
      const from = state.offset;
      const to = snapTarget(state, heights);
      if (to === from) return;
      if (reducedMotion()) { apply(to); return; }
      const begin = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - begin) / SNAP_MS);
        apply(from + (to - from) * t * t * (3 - 2 * t)); // 動き出しも、止まるときも、なめらかに
        tween = t < 1 ? window.requestAnimationFrame(step) : 0;
      };
      tween = window.requestAnimationFrame(step);
    };
    const armSnap = () => { window.clearTimeout(idle); idle = window.setTimeout(snap, SNAP_AFTER_MS); };

    // 本文は、接続の画面のあとから現れることもあるので、文書全体でスクロールを受け取り、本文のものだけを見る
    const onScroll = (event: Event) => {
      const body = el();
      if (!body || event.target !== body) return;
      stopTween();
      const range = body.scrollHeight - body.clientHeight;
      const typing = !!document.activeElement?.closest(".lib-browse-head");
      const next = foldStep(state, body.scrollTop, range, heights, typing);
      state.last = next.last;
      state.dir = next.dir;
      if (next.offset !== state.offset) apply(next.offset);
      armSnap();
    };
    const onTouchStart = () => { touching = true; stopTween(); window.clearTimeout(idle); };
    const onTouchEnd = () => { touching = false; armSnap(); };

    reset.current = () => { stopTween(); state.last = el()?.scrollTop ?? 0; state.offset = 0; state.dir = 0; remeasure(); };
    remeasure();
    // 本文の大きさは、行が現れたり高さが変わったりすると変わる。そのたびに、測り直す
    const observer = new ResizeObserver(remeasure);
    for (const target of [el(), ...Object.values(findParts()).flat()]) if (target) observer.observe(target);
    const body = el();
    // 行そのものが現れたり消えたりしたとき（ページを移ったとき）も、測り直す
    const watcher = new MutationObserver(() => {
      observer.disconnect();
      for (const target of [el(), ...Object.values(findParts()).flat()]) if (target) observer.observe(target);
      remeasure();
    });
    const main = body?.parentElement;
    if (main) watcher.observe(main, { childList: true });
    for (const slot of main?.querySelectorAll<HTMLElement>(".content-head, .content-foot") ?? []) watcher.observe(slot, { childList: true });

    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.clearTimeout(idle);
      stopTween();
      observer.disconnect();
      watcher.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchEnd);
      // スマホ幅でなくなったら、書いたものを消す
      const parts = findParts();
      for (const target of [el(), parts.title, parts.head, parts.tools, ...parts.chips]) {
        target?.style.removeProperty("transform");
        target?.style.removeProperty("clip-path");
        target?.style.removeProperty("opacity");
      }
      el()?.style.removeProperty("--fold-top");
      delete el()?.dataset.coveredTop;
      reset.current = () => {};
      onFolded(false);
    };
  }, [enabled, content, onFolded]);

  // ページを移ったら、出しておく
  useEffect(() => reset.current(), [resetKey]);
}
