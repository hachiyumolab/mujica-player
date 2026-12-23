// リズムゲームの描画（draw.ts・stage.ts）で共通に使う、小さな道具。
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const smooth = (v: number) => { const u = clamp(v, 0, 1); return u * u * (3 - 2 * u); };
export const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;
export const make = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

/** 真ん中から外へ消える、丸い明かりの絵 */
export function soft(size: number, stops: [number, string][]) {
  const c = make(size, size), g = c.getContext("2d")!, r = size / 2, grad = g.createRadialGradient(r, r, 0, r, r, r);
  stops.forEach(([p, color]) => grad.addColorStop(p, color));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** 板の形：消失点（cx, yv）から、判定ライン（yj）の左右 hw まで広がる三角形。near は、画面の下端での大きさ */
export type View = { W: number; H: number; cx: number; yv: number; yj: number; hw: number; near: number };

export const FAR = 0.03; // いちばん奥の大きさ（判定ラインを 1 とする）
/** あと dt 秒で判定ラインに着くものの大きさ。残り時間に対して指数で縮める（本物の遠近法だと、手前で速すぎて目で追えない） */
export const scaleAt = (dt: number, lead: number) => Math.exp((-Math.log(1 / FAR) * dt) / lead);

/** 描く範囲を、板の外側だけにする */
export function outsideBoard(g: CanvasRenderingContext2D, { W, H, cx, yv, yj, hw, near }: View) {
  const top = FAR * 0.3;
  g.beginPath();
  g.rect(0, 0, W, H);
  for (const [i, [side, s]] of ([[-1, top], [1, top], [1, near], [-1, near]] as const).entries()) g[i ? "lineTo" : "moveTo"](cx + side * hw * s, yv + (yj - yv) * s);
  g.closePath();
  g.clip("evenodd");
}
