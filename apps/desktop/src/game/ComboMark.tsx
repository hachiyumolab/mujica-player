// クイズの連続正解の「COMBO」。文字は端末のフォントを使わず、Muj¡c@R¡ZM と同じ細い線で描く。
import { useId, useLayoutEffect, useRef, type CSSProperties } from "react";
import { burstDopaGlitter } from "../dopagakiBus";
import { GLYPH } from "./rhythm/glyphs";
import "./ComboMark.css";

const WORD = "COMBO";
const ENTERS = ["draw", "focus", "track", "rise", "flip", "slide"] as const;
const EXITS = ["up", "blur", "spread"] as const;

/** 出し方。毎回、出方・消え方・並び・位置・傾き・大きさ・色の順を組み合わせて変える（規則正しく出さない） */
export type ComboLook = {
  n: number;
  dx: number; // ジャケットの大きさを 1 とした、中心からの横のずれ
  dy: number; // 同じく、縦のずれ
  rot: number; // 傾き（度）
  scale: number;
  big: boolean; // 5 の倍数は、ひときわ大きく
  side: 1 | -1; // ジャケットの左右どちらに出すか（横から入るときの向きにも使う）
  enter: (typeof ENTERS)[number] | "stamp";
  exit: (typeof EXITS)[number];
  stack: boolean; // 数字の下に「COMBO」を置く
  tint: number; // D.P.G.K. の色の順（1〜3）
};

/** 候補から 1 つ選ぶ。直前と同じものは避ける */
function pickOne<T>(list: readonly T[], avoid?: T): T {
  const pool = list.filter((item) => item !== avoid);
  return pool[Math.floor(Math.random() * pool.length)];
}

export function makeComboLook(n: number, previous: ComboLook | null): ComboLook {
  // 前回と反対の側に出やすくする（同じ側に続けて出ると、単調に見える）
  const side: 1 | -1 = previous && Math.random() < 0.7 ? (previous.side === 1 ? -1 : 1) : Math.random() < 0.5 ? -1 : 1;
  const big = n % 5 === 0;
  return {
    n,
    dx: side * (0.62 + Math.random() * 0.3),
    dy: -0.4 + Math.random() * 0.7,
    rot: (Math.random() - 0.5) * 8,
    scale: 1 + Math.min(n, 10) * 0.03,
    big,
    side,
    enter: big ? "stamp" : pickOne(ENTERS, previous?.enter as (typeof ENTERS)[number] | undefined),
    exit: pickOne(EXITS, previous?.exit),
    stack: Math.random() < 0.6,
    tint: pickOne([1, 2, 3], previous?.tint),
  };
}

export function ComboMark({ look }: { look: ComboLook }) {
  const ink = useId();
  const box = useRef<HTMLDivElement>(null);
  // D.P.G.K. の粒を、字の真ん中から飛ばす（出方の動きでずれない、置いた場所で測る）
  useLayoutEffect(() => {
    const { offsetParent, offsetLeft, offsetTop } = box.current!;
    const parent = offsetParent!.getBoundingClientRect();
    burstDopaGlitter({ kind: "correct", x: parent.left + offsetLeft, y: parent.top + offsetTop, count: look.n + 1 });
  }, [look]);
  const digits = String(look.n);
  const mid = (digits.length + WORD.length - 1) / 2;
  const strokes = (text: string, start: number) => [...text].map((char, i) => {
    const [width, path] = GLYPH[char];
    return (
      <i key={i} style={{ "--i": start + i, "--off": start + i - mid, "--w": width } as CSSProperties}>
        <svg viewBox={`-8 -8 ${width + 16} 116`}><path d={path} pathLength={1} /></svg>
      </i>
    );
  });
  return (
    <div ref={box} className="combo" role="status" aria-label={`${look.n} ${WORD}`}
      data-enter={look.enter} data-exit={look.exit} data-tint={look.tint} data-stack={look.stack ? "" : undefined} data-big={look.big ? "" : undefined}
      style={{ "--dx": look.dx, "--dy": look.dy, "--rot": `${look.rot}deg`, "--sc": look.scale, "--side": look.side, "--ink": `url(#${ink})` } as CSSProperties}>
      <svg className="combo-ink" aria-hidden="true">
        <linearGradient id={ink} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">
          <stop /><stop offset="0.5" /><stop offset="1" />
        </linearGradient>
      </svg>
      <b aria-hidden="true">{strokes(digits, 0)}</b>
      <span aria-hidden="true">{strokes(WORD, digits.length)}</span>
    </div>
  );
}
