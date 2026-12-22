// 並び替えで、つかんでから離すまでの描画（React を通さず、行の transform を直接動かす）。
// つかんだ行はポインターに付いてきて、ほかの行は入る場所をあける。離すと、入る場所へ滑ってから順番を入れ替える。
// どこに入れるかの計算は queueSortLayout.ts、つかむ・選ぶの判断は useQueueSort.ts。
import { flushSync } from "react-dom";
import { reducedMotion } from "../device";
import { planSort, type FlowItem, type SortPlan } from "./queueSortLayout";

const EDGE_PX = 40; // 端からこの距離に入ったら、一覧を自動で送る
const SCROLL_SPEED = 900; // 自動で送る速さの上限（px/秒）。端に近いほど速い
const SLIDE = "transform 160ms ease";
const STACK_PX = 4; // まとめて動かすとき、後ろに重ねる行をずらす量
const STACK_MAX = 2; // 後ろに見せる行の数

// まとめて動かす曲数の印（見た目は QueueGrip.css）
export function showDragCount(el: HTMLElement, count: number) {
  el.setAttribute("data-drag-count", "");
  el.style.setProperty("--drag-count", JSON.stringify(String(count))); // CSS の文字列として渡す
}

type Options = {
  scope: HTMLElement; // スクロールする一覧
  grabbedId: number; // ポインターでつかんだ行
  pointerY: number;
  ids: () => number[]; // 動かす行（つかんでいる間に一覧が変わることがあるので、使うたびに読む）
  move: (ids: number[], target: number, after: boolean) => void;
  onEnd: () => void; // 片付いたとき（move より先に呼ぶ）
};

export type SortDrag = {
  pointTo: (y: number) => void;
  release: (apply: boolean) => void; // apply が偽なら、元の場所へ戻す
  refresh: () => void; // 一覧が描き直されたので、測り直す
  stop: () => void; // すぐに片付ける（離したあとなら、入れ替えまで済ませる）
};

export function startSortDrag({ scope, grabbedId, pointerY, ids, move, onEnd }: Options): SortDrag {
  const slide = reducedMotion() ? "none" : SLIDE;
  let elements: HTMLElement[] = [];
  let flow: FlowItem[] = [];
  let flags: boolean[] = []; // 動かす行か
  let grabbed = 0; // つかんだ行が、elements の何番目か
  let lead = 0; // 入れる場所の上端から、つかんだ行までの距離
  let state: "dragging" | "settling" | "done" = "dragging";
  let target: SortPlan | null = null; // 離したあとに入れる場所

  const contentTop = () => scope.getBoundingClientRect().top - scope.scrollTop;

  function reset() {
    for (const el of elements) {
      el.removeAttribute("data-dragging");
      el.removeAttribute("data-drag-count");
      for (const name of ["transition", "transform", "z-index", "opacity", "--drag-count"]) el.style.removeProperty(name);
    }
  }

  // 行と見出しの場所を測る。つかんだ行が動かせなくなっていれば（今の曲になったなど）false
  function measure(): boolean {
    reset();
    const moving = new Set(ids());
    if (!moving.has(grabbedId)) return false;
    elements = Array.from(scope.querySelectorAll<HTMLElement>("[data-queue-id], [data-queue-anchor]"));
    const origin = contentTop();
    flow = elements.map((el) => {
      const box = el.getBoundingClientRect();
      const { marginTop, marginBottom } = getComputedStyle(el);
      const { queueId, queueFixed, queueAnchor } = el.dataset;
      return {
        top: box.top - origin - parseFloat(marginTop),
        height: box.height + parseFloat(marginTop) + parseFloat(marginBottom),
        id: queueId === undefined ? null : Number(queueId),
        kind: queueFixed !== undefined ? "current" : queueId !== undefined ? "row" : queueAnchor === "label" ? "label" : "note",
      };
    });
    flags = flow.map(({ kind, id }) => kind === "row" && id !== null && moving.has(id));
    grabbed = flow.findIndex(({ id }) => id === grabbedId);
    if (grabbed < 0) return false;
    // 選んだ行が多くても、入る場所が画面の外に出ないように、離れる距離に上限を付ける
    lead = Math.min(scope.clientHeight / 2, flow.reduce((sum, item, i) => sum + (flags[i] && i < grabbed ? item.height : 0), 0));
    elements.forEach((el, i) => {
      if (!flags[i]) {
        el.style.transition = slide;
        return;
      }
      el.setAttribute("data-dragging", "");
      el.style.zIndex = i === grabbed ? "3" : "2";
    });
    if (moving.size > 1) showDragCount(elements[grabbed], moving.size);
    return true;
  }

  const place = (i: number, top: number) => { elements[i].style.transform = `translateY(${top - flow[i].top}px)`; };

  // つかんだ行の上端。見えている範囲から出さない
  function ghostTop(): number {
    const { height } = flow[grabbed];
    const end = flow[flow.length - 1];
    const lowest = Math.min(end.top + end.height, scope.scrollTop + scope.clientHeight) - height;
    return Math.min(Math.max(pointerY - contentTop() - grip, scope.scrollTop), lowest);
  }

  function paint() {
    const top = ghostTop();
    const plan = planSort(flow, flags, top - lead);
    let depth = 0;
    elements.forEach((el, i) => {
      if (!flags[i]) place(i, flow[i].top + (plan?.shifts[i] ?? 0));
      else if (i === grabbed) place(i, top);
      else {
        depth += 1;
        place(i, top + Math.min(depth, STACK_MAX) * STACK_PX);
        el.style.opacity = depth > STACK_MAX ? "0" : "";
      }
    });
  }

  // 端に近づいたら、一覧を送る。上へは「現在」の位置でいったん止め、一覧の外まで引き上げたときだけ、再生済みへ送る
  // （次に再生の先頭へ入れようとしただけで、再生済みへ流れていかないように）
  function autoScroll(seconds: number) {
    const box = scope.getBoundingClientRect();
    const over = Math.min(0, pointerY - box.top - EDGE_PX) || Math.max(0, pointerY - box.bottom + EDGE_PX);
    let step = Math.max(-1, Math.min(1, over / EDGE_PX)) * SCROLL_SPEED * seconds;
    const now = scope.querySelector<HTMLElement>("[data-queue-now]");
    const rest = now ? flow[elements.indexOf(now)]?.top : undefined;
    if (rest !== undefined && step < 0 && pointerY >= box.top && scope.scrollTop > rest - 1) {
      step = Math.max(step, Math.min(0, rest - scope.scrollTop));
    }
    if (step) scope.scrollTop += step;
  }

  function finish() {
    if (state === "done") return;
    state = "done";
    window.cancelAnimationFrame(frame);
    reset();
    scope.removeAttribute("data-queue-sorting");
    onEnd();
    if (target) move(ids(), target.targetId, target.after);
  }

  let last = performance.now();
  const tick = (now: number) => {
    autoScroll(Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
    paint();
    frame = window.requestAnimationFrame(tick);
  };

  measure();
  const grip = pointerY - contentTop() - flow[grabbed].top; // つかんだ行の上端から、ポインターまで
  scope.setAttribute("data-queue-sorting", "");
  let frame = window.requestAnimationFrame(tick);

  return {
    pointTo: (y) => { pointerY = y; },
    release(apply) {
      if (state !== "dragging") return;
      state = "settling";
      window.cancelAnimationFrame(frame);
      target = apply ? planSort(flow, flags, ghostTop() - lead) : null;
      let top = target?.slotTop ?? 0;
      elements.forEach((el, i) => {
        el.style.transition = slide;
        el.style.opacity = "";
        if (!flags[i]) return place(i, flow[i].top + (target?.shifts[i] ?? 0));
        place(i, target ? top : flow[i].top);
        top += flow[i].height;
      });
      // 滑り終わるのを待つ（動きが無ければ、すぐ終わる）。並びの入れ替えと、ずらしの解除は、同じ 1 コマに収める
      void Promise.allSettled(elements.flatMap((el) => el.getAnimations()).map((a) => a.finished)).then(() => flushSync(finish));
    },
    refresh() {
      if (state === "settling" || !measure()) finish();
    },
    stop: finish,
  };
}
