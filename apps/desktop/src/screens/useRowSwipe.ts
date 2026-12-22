// 指の端末で、表の行を横へ払って実行する操作（量と操作の対応は rowSwipe.ts）。
// 払っている間は行が指についてきて、空いた側に行き先の名前が出る。離しても実行されない間は地味な色、届いたら濃い色にする。
// 届いて離すと、行は払った向きへ流れていき、反対側から戻ってくる。届かずに離すと、元の位置へ戻る。
// 縦スクロールと、長押しの選択はそのまま使える。画面の左端からの払いは「戻る」（useBackSwipe）なので、行は動かさない。
import { useRef } from "react";
import type { PointerEvent } from "react";
import { flushSync } from "react-dom";
import { startsAtBackEdge } from "../backSwipe";
import { reducedMotion } from "../device";
import { SWIPE_LABEL_PX, swipeStage } from "./rowSwipe";

const AXIS_PX = 12; // 縦か横かを決めるまでの動き
const DIAGONAL_RATIO = 0.6; // 斜めの払い（縦の動きが横の動きのこの割合を超える）は、スクロールとみなす
const BACK_MS = 200; // 元の位置へ戻る動きの長さ
const LEAVE_MS = 200; // 払った向きへ流れていく動きの長さ
const RETURN_MS = 280; // 反対側から戻ってくる動きの長さ
const READ_MS = 160; // 行き先の名前を読めるように、流れ切ったところで止めておく長さ

export type Point = { x: number; y: number }; // 画面の座標
// label：払っている間に出す行き先の名前。run に渡すのは、払った行の真ん中の位置（演出の出どころに使う）
type RowAction = { label: string; run: (at: Point) => void };
// 払う量の少ない順に並べる
export type RowSwipeActions = { right: RowAction[]; left: RowAction[] };

const shift = (x: number) => `translateX(${x}px)`;

export function useRowSwipe() {
  const swiped = useRef(false);
  const cancel = useRef<() => void>(undefined);

  function start(event: PointerEvent<HTMLElement>, actions: RowSwipeActions) {
    cancel.current?.();
    swiped.current = false;
    if (event.pointerType !== "touch" || startsAtBackEdge(event.clientX)) return;
    const row = event.currentTarget;
    const { pointerId, clientX: x, clientY: y } = event;
    const width = row.clientWidth;
    let side: "right" | "left" | null = null; // 払う向き。決まったら、離すまで変えない
    let distance = 0;
    let animation: Animation | undefined;

    const release = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", abort);
    };
    const clear = () => {
      release();
      animation?.cancel();
      row.style.removeProperty("transform");
      for (const name of ["--row-swipe-width", "--row-swipe-indent", "--row-swipe-label"]) row.style.removeProperty(name);
      for (const name of ["data-row-swiping", "data-row-swipe-band", "data-row-swipe-stage"]) row.removeAttribute(name);
      cancel.current = undefined;
    };
    const show = (stage: number) => {
      if (!side || row.dataset.rowSwipeStage === String(stage)) return;
      row.dataset.rowSwipeStage = String(stage);
      row.style.setProperty("--row-swipe-label", JSON.stringify(actions[side][Math.max(0, stage)].label)); // CSS の文字列として渡す
    };
    const slide = (from: number, to: number, options: KeyframeAnimationOptions) => {
      row.style.transform = shift(to);
      animation = row.animate([{ transform: shift(from) }, { transform: shift(to) }], options);
      return animation.finished;
    };
    const sign = () => (side === "left" ? -1 : 1);
    const goBack = () => slide(sign() * distance, 0, { duration: BACK_MS, easing: "ease-out" });
    const flowThrough = async (run: () => void) => {
      // 実行すると一覧を描き直す。動きと重なると途切れて見えるので、流れ切ってから実行し、描き終えてから次の動きを始める。
      // 次の払いが始まって動きが取り消されたときも、実行はする
      await slide(sign() * distance, sign() * width, { duration: LEAVE_MS, easing: "ease-out" }).finally(() => flushSync(run));
      // 名前の帯を行の反対側へ付け替え、帯が流れていくのを追って、行が入ってくるように見せる
      row.dataset.rowSwipeBand = side === "left" ? "before" : "after";
      await slide(-sign() * width, 0, { duration: RETURN_MS, delay: READ_MS, fill: "backwards", easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
    };

    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!side) {
        const dx = Math.abs(e.clientX - x);
        const dy = Math.abs(e.clientY - y);
        if (Math.max(dx, dy) < AXIS_PX) return;
        if (dy > dx * DIAGONAL_RATIO) return clear(); // 縦の動きは、スクロールに任せる
        side = e.clientX > x ? "right" : "left";
        swiped.current = true;
        row.dataset.rowSwiping = side;
        row.dataset.rowSwipeBand = side === "left" ? "after" : "before";
        row.style.setProperty("--row-swipe-width", `${width}px`);
        row.style.setProperty("--row-swipe-indent", `${width - SWIPE_LABEL_PX}px`); // 名前を、行に接する側へ寄せる余白
      }
      distance = Math.min(Math.max(0, sign() * (e.clientX - x)), width);
      row.style.transform = shift(sign() * distance);
      show(swipeStage(distance, actions[side].length));
    };
    const finish = (stage: number) => {
      release();
      if (!side) return clear();
      const box = row.getBoundingClientRect();
      const at = { x: box.left - sign() * distance + width / 2, y: box.top + box.height / 2 };
      const action = stage < 0 ? null : actions[side][stage];
      if (reducedMotion()) {
        clear();
        action?.run(at);
        return;
      }
      (action ? flowThrough(() => action.run(at)) : goBack()).then(clear, () => {}); // 次の払いが始まって取り消されたときは、そちらが片付ける
    };
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId === pointerId) finish(side ? swipeStage(distance, actions[side].length) : -1);
    };
    const abort = (e: globalThis.PointerEvent) => {
      if (e.pointerId === pointerId) finish(-1);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", abort);
    cancel.current = clear;
  }

  // 払ったあとに指を離したときの「押した」を、行の操作として扱わないための印
  return { start, consumed: () => swiped.current };
}
