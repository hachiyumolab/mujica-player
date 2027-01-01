// 曲の行の「…」メニュー（右クリックでも開く）。
// 曲ごとの操作（プレイリストに追加・タグの読み直し・ライブラリから外す など）は、ここにまとめる。
// 画面に常にボタンを並べると、どの曲に効くのか分かりにくく、押せないボタンばかりになるため。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEscape } from "../useEscape";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckIcon } from "../icons";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { SheetGrip } from "../SheetGrip";
import { TOUCH } from "../device";
import { placePanel } from "./ChoiceSelect";

export type MenuEntry =
  // dopa は、D.P.G.K. モードの光り方を直接決めるとき
  // icon は、指の端末のメニューで、名前の前に出す
  | { kind: "item"; label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean; keepOpen?: boolean; checked?: boolean; dopa?: string }
  | { kind: "heading"; label: string }
  | { kind: "content"; content: ReactNode } // 評価のボタンなど、押しても閉じないもの
  | { kind: "divider" };

type Props = {
  x: number; // 開く位置（画面の座標）
  y: number;
  above?: boolean; // 真なら、y を下端にして上向きに開く（画面の下のほうにあるボタンから開くとき）
  // 画面に見えているボタンから開くメニューか。スマホでも下のシートにせず、ボタンのすぐそばに開く
  // （押した場所から目を動かさずに選べるように）
  anchor?: boolean;
  // このメニューを開いたボタン。もう一度押すとボタンが閉じるので、外側を押したことにはしない
  // （先に閉じてしまうと、続けて届くクリックで、また開く）
  opener?: HTMLElement;
  // 長押しで開いたとき、押したもの（カードや行）。そのすぐ隣に開き、押したものだけを明るく残す。
  // 下のシートにすると、画面の下のほうを押したときに、押したものがシートに隠れる
  pressed?: HTMLElement;
  panel?: string; // 項目を並べたメニューではなく、開いたまま続けて操作するパネルのとき、その名前（読み上げに使う）
  cascade?: boolean; // D.P.G.K.モードで、開いたときに、項目へ上から順に光を走らせるか（行を払って開いたとき）
  entries: MenuEntry[];
  onClose: () => void;
};

const EDGE = 8; // 画面の端から離す距離
const GAP = 6; // 押したものとメニューの間

// 押したものの、画面に見えている範囲（一覧の端で切れているカードは、見えている分だけ）
function litArea(el: HTMLElement): CSSProperties {
  const r = el.getBoundingClientRect();
  let { left, top, right, bottom } = r;
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowY === "visible") continue;
    const clip = box.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

// 押したものを隠さない場所。上下の広いほうに開き、上下に入りきらず横が空いていれば（横向きのスマホなど）横に開く
function placeByPressed(el: HTMLElement, width: number, height: number): CSSProperties {
  const { left, top, bottom, maxHeight } = placePanel(el, width, height);
  const r = el.getBoundingClientRect();
  if (maxHeight < height) {
    const right = r.right + GAP;
    const beside = right + width <= window.innerWidth - EDGE ? right : r.left - GAP - width;
    if (beside >= EDGE) return { left: beside, top: Math.max(EDGE, Math.min(r.top, window.innerHeight - EDGE - height)), transformOrigin: beside === right ? "left" : "right" };
  }
  // 上に開くときはノッチ、下に開くときはホームバーに重ねない
  return { left, top, bottom, maxHeight: `calc(${maxHeight}px - env(safe-area-inset-${bottom === undefined ? "bottom" : "top"}))`,
    transformOrigin: bottom === undefined ? "top" : "bottom" };
}

export function TrackMenu({ x, y, above = false, anchor = false, opener, pressed, panel, cascade = false, entries, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ left: x, top: y });
  const [lit, setLit] = useState<CSSProperties>();
  // スマホでは、指の位置ではなく、画面の下から出すシートにする（指でメニューが隠れないように）
  const sheet = !anchor && !pressed && TOUCH && window.matchMedia("(max-width: 640px)").matches;
  const scrimRef = useRef<HTMLDivElement>(null);

  // 画面からはみ出す場合は、内側に寄せる（下にはみ出すなら、上に向けて開く。ボタンから開いたときは、そのボタンを隠さない）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (pressed) {
      // 再生キューの行は、曲が進むと無くなることがある。そのときは、今の場所のままにする
      if (!pressed.isConnected) return;
      setPos(placeByPressed(pressed, el.offsetWidth, el.scrollHeight + el.offsetHeight - el.clientHeight));
      setLit(litArea(pressed));
      return;
    }
    const r = el.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(x, window.innerWidth - r.width - EDGE));
    const below = window.innerHeight - EDGE - y;
    if (opener) {
      // 上下の広いほうに開き、入りきらない分はメニューの中でスクロールする
      const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
      const end = above ? y : opener.getBoundingClientRect().top - GAP; // 上に開くときの下端
      const inside = `min(${left}px, 100vw - ${r.width + EDGE}px - env(safe-area-inset-right))`; // 横に持ったスマホで、カメラの切り欠きに重ねない
      setPos(above || (height > below && end - EDGE > below)
        ? { left: inside, bottom: window.innerHeight - end, maxHeight: `calc(${end - EDGE}px - env(safe-area-inset-top))` }
        : { left: inside, top: y, maxHeight: `calc(${below}px - env(safe-area-inset-bottom))` });
      return;
    }
    setPos({ left, top: r.height > below ? Math.max(EDGE, y - r.height) : y });
    // entries：開いている間に一覧や項目が変わったら、置き直す
  }, [x, y, above, opener, pressed, entries]);

  useEscape(onClose);
  // 外側をクリック・スクロール・ウィンドウの大きさ変更で閉じる（Esc は useEscape）。
  // パネルは、操作すると後ろの一覧が縮んでスクロール位置が変わることがあるので、利用者のホイール操作だけで閉じる
  const scrollEvent = panel ? "wheel" : "scroll";
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      // 背景の薄い膜は、指を離したとき（click）に閉じる。下の画面に操作が抜けないように
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !opener?.contains(target) && target !== scrimRef.current) onClose();
    };
    const onScroll = (e: Event) => {
      // プレイリストが多いときは、メニューの中を最後までスクロールできるようにする。
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onClose);
    document.addEventListener(scrollEvent, onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onClose);
      document.removeEventListener(scrollEvent, onScroll, true);
    };
  }, [onClose, scrollEvent, opener]);

  // 開いたら最初の項目にフォーカスを移す（キーボードでも操作できるように）
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, []);

  // ↑↓ で項目を移る
  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  // 押したものが明るく残っているので、同じ名前の題は出さない（読み上げにだけ使う）
  const first = entries[0];
  const title = pressed && first?.kind === "heading" ? first.label : undefined;
  const menu = (
    <div
      ref={ref}
      className={`${sheet ? "menu sheet" : TOUCH ? "menu touch" : "menu"}${pressed ? " by-pressed" : ""}${cascade ? " cascade" : ""}`}
      role={panel ? "dialog" : "menu"}
      aria-label={panel ?? title}
      style={sheet ? undefined : pos}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {sheet && <SheetGrip onClose={onClose} scrim={scrimRef} />}
      {(title === undefined ? entries : entries.slice(1)).map((entry, i) => {
        if (entry.kind === "divider") return <div key={i} className="menu-div" role="separator" />;
        if (entry.kind === "content") return <div key={i}>{entry.content}</div>;
        if (entry.kind === "heading")
          return (
            <div key={i} className="menu-head">
              {entry.label}
            </div>
          );
        return (
          <button
            key={i}
            type="button"
            role={entry.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={entry.checked}
            data-dopa={entry.dopa}
            className={entry.danger ? "menu-item danger" : "menu-item"}
            disabled={entry.disabled}
            onClick={(e) => {
              // ダブルクリックの 2 回目では選ばない（1 回目で切り替わったメニューの、同じ場所の項目を押してしまうため）
              if (e.detail > 1 && !entry.keepOpen) return;
              entry.onSelect();
              if (!entry.keepOpen) onClose();
            }}
          >
            {/* 選べる並び順などは、今の選択に ✓ を付ける（✓ の分の幅は、付かない行にもとっておいて文字の頭をそろえる） */}
            {entry.checked !== undefined && <CheckIcon className={entry.checked ? "menu-check" : "menu-check off"} />}
            {TOUCH && entry.icon && <span className="menu-icon">{entry.icon}</span>}
            {entry.label}
          </button>
        );
      })}
      <OverlayScrollbar />
    </div>
  );
  // 開いた場所（一覧の見出しなど）の重なりの中に置くと、後ろの一覧の行がメニューより手前に描かれることがある。
  // いつもページのいちばん外（body）に描いて、ほかのすべての上に出す
  // 指の端末では、メニューの外を押したときは、メニューを閉じるだけにする（下の曲の行などは押したことにしない）。
  // シートは背景を暗くし、そのほかのメニューは、見えない膜で受ける（長押しのときは、押したものの周りを暗くする）
  if (!TOUCH) return createPortal(menu, document.body);
  return createPortal(
    <>
      <div ref={scrimRef} className={sheet ? "menu-scrim" : "menu-scrim clear"} aria-hidden="true" onClick={(e) => { e.stopPropagation(); onClose(); }} />
      {lit && <div className="menu-lit" aria-hidden="true" style={lit} />}
      {menu}
    </>,
    document.body,
  );
}
