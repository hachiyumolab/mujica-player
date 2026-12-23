// リズムゲームの画面の描画。消失点は画面の上端の中央で、すべての部品がそこへ向かって細くなる（要件の 2 章）。
import { GLYPH } from "./glyphs";
import { currentMotif, drawShard } from "../../dopagakiBackdrop";
import { laneAt, type Hit, type Note } from "./judge";

const TAU = Math.PI * 2;
const FAR = 0.03;
const FOG_END = 0.43;
const BOARD = [0.8, 0.48, 0.34]; // 板の濃さ：奥・中ほど・手前。ノーツとのコントラスト比 7 を保てる範囲
const ZONE = [0.955, 1.045] as const; // 判定の枠

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (v: number) => { const u = clamp(v, 0, 1); return u * u * (3 - 2 * u); };
const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;
const make = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

type Tone = { face: string; rim: string; side: string; glow: string; band: string };
type Word = { img: HTMLCanvasElement; w: number; h: number; pad: number };

// その色相の、淡い色
const pastel = (hue: number) => `#${[0, 8, 4].map((n) => {
  const k = (n + hue / 30) % 12;
  return Math.round(255 * (0.84 - 0.155 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
}).join("")}`;

/** ジャケットの明るい部分の明るさと、いちばん効いている色から作る淡い色 */
function measure(img: HTMLImageElement) {
  const c = make(24, 24), g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 24, 24);
  const data = g.getImageData(0, 0, 24, 24);
  const px = data.data;
  const lights: number[] = [];
  let sum = 0, hx = 0, hy = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [r, gr, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255], max = Math.max(r, gr, b), d = max - Math.min(r, gr, b);
    const l = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    sum += l;
    lights.push(l);
    if (d < 0.08) continue;
    const h = (max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4) * (TAU / 6);
    hx += Math.cos(h) * d;
    hy += Math.sin(h) * d;
  }
  const light = sum / 576;
  const color = pastel(((Math.atan2(hy, hx) * 360) / TAU + 360) % 360);
  const tint = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < px.length; i += 4) {
    const gray = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2], k = Math.min(1.6, 0.17 / Math.max(0.02, light));
    for (let j = 0; j < 3; j += 1) px[i + j] = clamp((gray + (px[i + j] - gray) * 1.7) * k * 0.8 + tint[j] * 0.034, 0, 255);
    px[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  const glow = tint.map((v) => (v / 255) ** 2.2);
  return { wash: c, peak: lights.sort((a, b) => a - b)[547], color, even: Math.min(1, 0.42 / (0.2126 * glow[0] + 0.7152 * glow[1] + 0.0722 * glow[2])) };
}

export type Frame = {
  now: number; // 曲の時刻（秒）
  notes: Note[];
  lead: number; // 奥から手前まで何秒か
  beat: number; // 拍の弾み（0〜1）
  bpm: number;
  offset: number;
  score: number;
  combo: number;
  progress: number; // 曲のどこまで来たか（0〜1）
};

export function createRenderer(canvas: HTMLCanvasElement, art: HTMLImageElement | null, calm: boolean) {
  const ctx = canvas.getContext("2d")!;
  // 色は CSS のトークンから読む
  const style = getComputedStyle(canvas);
  const token = (name: string) => style.getPropertyValue(`--rg-${name}`).trim();
  const tone = (kind: string): Tone => ({ face: token(`${kind}-face`), rim: token(`${kind}-rim`), side: token(`${kind}-side`), glow: token(`${kind}-glow`), band: token(`${kind}-band`) });
  const TONE = { tap: tone("tap"), hold: tone("hold"), slide: tone("slide") };
  const WHITE = token("white");
  const look = art ? measure(art) : null;
  const LIGHT = look?.color ?? TONE.tap.glow;
  const even = look?.even ?? 1;
  const motif = currentMotif();
  TONE.tap.glow = LIGHT;

  let W = 0, H = 0, DPR = 1, cx = 0, yv = 0, yj = 0, hw = 0, near = 1;
  let bg: HTMLCanvasElement;
  let fades: Record<string, CanvasGradient> = {};
  let words: Record<string, Word> = {};
  let glyphCache = new Map<string, Word>();
  let halo: HTMLCanvasElement, star: HTMLCanvasElement, shards: HTMLCanvasElement[];
  let sparks: { x: number; y: number; vx: number; vy: number; size: number; shape: string; t: number; life: number; kind: Hit["kind"] }[] = [];
  let hits: { lane: number; t: number; kind: Hit["kind"]; power: number }[] = [];
  let judge: { j: Hit["judge"]; t: number } | null = null;
  let streak = -9, comboAt = -9, lastCombo = 0, last = 0;
  let particleScale = 1;
  const motes = Array.from({ length: 60 }, (_, i) => {
    const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    return { a: r(1) * TAU, d: 0.42 + r(2), p: r(3), w: 0.5 + r(4) * 0.9, star: r(5) < 0.16 };
  });

  const X = (lane: number, s: number) => cx + (lane / 3 - 1) * hw * s;
  const Y = (s: number) => yv + (yj - yv) * s;
  const fog = (s: number) => smooth((s - FAR) / (FOG_END - FAR));

  // 文字を 1 枚の絵にする
  function word(text: string, h: number, stops: string[], weight: number, gap = 34, down = false): Word {
    const k = (h / 100) * DPR, pad = h * 0.6 * DPR;
    let units = -gap;
    for (const ch of text) units += (GLYPH[ch]?.[0] ?? 40) + gap;
    const w = units * k + pad * 2, hh = h * DPR + pad * 2;
    const mask = make(w, hh), m = mask.getContext("2d")!;
    m.setTransform(k, 0, 0, k, pad, pad);
    m.lineWidth = weight;
    m.miterLimit = 2.2;
    for (const ch of text) {
      if (GLYPH[ch]) m.stroke(new Path2D(GLYPH[ch][1]));
      m.translate((GLYPH[ch]?.[0] ?? 40) + gap, 0);
    }
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = "source-in";
    const grad = down ? m.createLinearGradient(0, pad, 0, hh - pad) : m.createLinearGradient(pad, 0, w - pad, 0);
    stops.forEach((color, i) => grad.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, color));
    m.fillStyle = grad;
    m.fillRect(0, 0, w, hh);
    const out = make(w, hh), o = out.getContext("2d")!;
    o.shadowColor = rgba(token("word-shadow"), 0.7);
    o.shadowBlur = h * 0.3 * DPR;
    o.drawImage(mask, 0, 0);
    o.shadowBlur = h * 0.1 * DPR;
    o.drawImage(mask, 0, 0);
    return { img: out, w: w / DPR, h: hh / DPR, pad: pad / DPR };
  }
  const put = (sp: Word, x: number, y: number, scale = 1) => ctx.drawImage(sp.img, x - (sp.w * scale) / 2, y - (sp.h * scale) / 2, sp.w * scale, sp.h * scale);
  const digit = (d: string, h: number, stops: string[]) => {
    const key = `${d}-${Math.round(h)}`;
    let found = glyphCache.get(key);
    if (!found) glyphCache.set(key, (found = word(d, h, stops, stops.length > 1 ? 8 : 10, 34, stops.length > 1)));
    return found;
  };
  // 数字を左から並べる
  function number(value: string, x: number, y: number, h: number, stops: string[], center = false) {
    const step = h * 0.72;
    let at = center ? x - ((value.length - 1) * step) / 2 : x;
    for (const d of value) {
      put(digit(d, h, stops), at, y);
      at += step;
    }
  }

  function soft(size: number, stops: [number, string][]) {
    const c = make(size, size), g = c.getContext("2d")!, r = size / 2, grad = g.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(([p, color]) => grad.addColorStop(p, color));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function fade(color: string, alpha: number) {
    const g = ctx.createLinearGradient(0, Y(FAR), 0, Y(1));
    for (let i = 0; i <= 12; i += 1) g.addColorStop(i / 12, rgba(color, alpha * fog(FAR + ((1 - FAR) * i) / 12)));
    return g;
  }

  function resize(width: number, height: number) {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = width;
    H = height;
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    cx = W / 2;
    yv = H * -0.01;
    yj = H * 0.81;
    hw = Math.min(W * 0.4, H * 0.92);
    near = (H - yv) / (yj - yv) + 0.02;
    glyphCache = new Map();

    bg = make(W * DPR, H * DPR);
    const b = bg.getContext("2d")!;
    b.scale(DPR, DPR);
    b.imageSmoothingQuality = "high";
    b.fillStyle = token("backdrop");
    b.fillRect(0, 0, W, H);
    if (art && look) {
      const grow = (from: CanvasImageSource, size: number) => { const c = make(size, size), g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(from, 0, 0, size, size); return c; };
      b.drawImage(grow(grow(look.wash, 6), 128), -W * 0.1, (H - W * 1.2) / 2, W * 1.2, W * 1.2);
      const side = H * 0.8, left = cx - side / 2, upper = H * 0.06;
      b.drawImage(art, left, upper, side, side);
      b.fillStyle = rgba(token("art-shade"), clamp(1 - 0.32 / Math.max(0.02, look.peak), 0.25, 0.8));
      b.fillRect(left, upper, side, side);
    }
    const deep = b.createRadialGradient(cx, yv, 0, cx, yv, H * 0.8);
    for (let i = 0; i <= 10; i += 1) deep.addColorStop(i / 10, rgba(token("depth"), 0.92 * smooth(1 - i / 10)));
    b.fillStyle = deep;
    b.fillRect(0, 0, W, H);

    const glass = ctx.createLinearGradient(0, 0, 0, H);
    glass.addColorStop(0, rgba(token("board-far"), BOARD[0]));
    glass.addColorStop(0.4, rgba(token("board-mid"), BOARD[1]));
    glass.addColorStop(1, rgba(token("board-near"), BOARD[2]));
    fades = { glass, hair: fade(WHITE, 0.24), edge: fade(WHITE, 0.85) };
    for (const [kind, c] of Object.entries(TONE)) {
      fades[kind] = fade(c.band, 0.46);
      fades[`${kind}On`] = fade(c.band, 0.66);
      fades[`${kind}Edge`] = fade(c.face, 0.9);
    }
    halo = soft(128, [[0, rgba(WHITE, 0.9)], [0.12, rgba(WHITE, 0.5)], [0.35, rgba(LIGHT, 0.28)], [1, rgba(LIGHT, 0)]]);
    star = soft(64, [[0, rgba(WHITE, 1)], [0.25, rgba(LIGHT, 0.6)], [1, rgba(LIGHT, 0)]]);
    // 既存のスキンの破片を小さな絵にしておく。豆の割れ目の描画が背景を消さないよう、別のキャンバスを使う。
    shards = Array.from({ length: motif === "terminal" ? 4 : 1 }, (_, index) => {
      const c = make(64, 64), g = c.getContext("2d")!;
      g.translate(32, 32);
      g.fillStyle = LIGHT;
      g.strokeStyle = token("depth");
      drawShard(g, motif, 18, index);
      return c;
    });
    const size = H * 0.05;
    words = {
      ALL: word("ALL PERFECT", H * 0.085, [token("perfect-from"), WHITE, token("perfect-to")], 9),
      FULL: word("FULL COMBO", H * 0.085, [token("combo-from"), WHITE, token("combo-to")], 9),
      PERFECT: word("PERFECT", size, [token("perfect-from"), WHITE, token("perfect-to")], 11),
      GREAT: word("GREAT", size, [token("great-from"), WHITE, token("great-to")], 11),
      GOOD: word("GOOD", size, [token("good-from"), WHITE, token("good-to")], 11),
      MISS: word("MISS", size, [token("miss"), token("miss")], 10),
      COMBO: word("COMBO", H * 0.023, [WHITE], 12, 62),
      SCORE: word("SCORE", H * 0.021, [token("sub")], 13, 60),
      ...Object.fromEntries(["S", "A", "B", "C"].map((r) => [r, word(r, H * 0.022, [token("sub")], 13)])),
    };
  }

  function spray(x: number, kind: Hit["kind"], power: number, now: number) {
    const r = Math.random(), shape = r < 0.28 ? "star" : r < 0.44 ? "gem" : "line";
    sparks.push({ x, y: yj + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 70, vy: -H * (0.2 + Math.random() ** 1.6 * 1.15) * (0.6 + power * 0.5), size: shape === "line" ? 1 + Math.random() * 1.2 : 4 + Math.random() * 8, shape, t: now, life: 0.4 + Math.random() * 0.55, kind });
  }

  /** 判定が出たときの光と文字 */
  function effect(hit: Hit, now: number) {
    judge = { j: hit.judge, t: now };
    if (hit.judge === "MISS" || calm) return;
    const power = hit.relay ? 0.55 : { PERFECT: 1, GREAT: 0.7, GOOD: 0.45 }[hit.judge];
    // 同じレーンを連打しても、光を加算して白飛びさせない。
    const old = hits.find((item) => item.lane === hit.lane);
    if (old) Object.assign(old, { t: now, kind: hit.kind, power });
    else hits.push({ lane: hit.lane, t: now, kind: hit.kind, power });
    for (let i = 0; i < 26 * power * particleScale; i += 1) spray(X(hit.lane + 0.5, 1) + (Math.random() - 0.5) * (hw / 3) * 0.95, hit.kind, power, now);
  }

  function quad(a: number, b: number, s1: number, s2: number) {
    ctx.beginPath();
    ctx.moveTo(X(a, s1), Y(s1));
    ctx.lineTo(X(b, s1), Y(s1));
    ctx.lineTo(X(b, s2), Y(s2));
    ctx.lineTo(X(a, s2), Y(s2));
    ctx.closePath();
  }

  function outsideBoard() {
    const top = FAR * 0.3;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.moveTo(X(0, top), Y(top));
    ctx.lineTo(X(6, top), Y(top));
    ctx.lineTo(X(6, near), Y(near));
    ctx.lineTo(X(0, near), Y(near));
    ctx.closePath();
    ctx.clip("evenodd");
  }

  // 網目の球体。板の後ろでは網目を描かず、ぼんやりした明かりだけにする
  function drawOrb(now: number, beat: number) {
    const LAT = 14, LON = 26;
    const R = H * 0.36 * (1 + 0.05 * beat), yaw = Math.sin(now / 5.1) * 0.6, pitch = 0.35 + Math.sin(now / 4.3) * 0.2, spin = now * 0.22;
    const x0 = cx + (0.62 * Math.sin(now / 2.9) + 0.38 * Math.sin(now / 1.8)) * R * 0.72, y0 = H * 0.33 + (0.5 * Math.sin(now / 2.5) + 0.3 * Math.sin(now / 1.5)) * R * 0.3 - R * 0.05 * beat;
    const points = Array.from({ length: LAT + 1 }, (_, i) => Array.from({ length: LON }, (_, j) => {
      const phi = (i / LAT) * Math.PI, a = (j / LON) * TAU + spin;
      const bump = 1 + (0.05 + 0.1 * beat) * Math.sin(3 * a + now * 1.7) * Math.sin(phi) * Math.sin(2 * phi + now) + 0.05 * beat * Math.sin(7 * phi - now * 3);
      let x = Math.sin(phi) * Math.cos(a) * bump, y = -Math.cos(phi) * bump, z = Math.sin(phi) * Math.sin(a) * bump;
      [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
      [y, z] = [y * Math.cos(pitch) + z * Math.sin(pitch), z * Math.cos(pitch) - y * Math.sin(pitch)];
      const depth = 1 + z / 4.5;
      return { x: x0 + x * depth * R, y: y0 + y * depth * R, z };
    }));
    const color = ctx.createLinearGradient(x0 - R, y0 - R, x0 + R, y0 + R);
    color.addColorStop(0, token("orb-from"));
    color.addColorStop(0.5, LIGHT);
    color.addColorStop(1, token("orb-to"));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const blur = ctx.createRadialGradient(x0, y0, 0, x0, y0, R * 1.3);
    blur.addColorStop(0, rgba(LIGHT, 0.2 * even));
    blur.addColorStop(0.55, rgba(LIGHT, (0.2 + 0.05 * beat) * even));
    blur.addColorStop(0.85, rgba(LIGHT, 0.1 * even));
    blur.addColorStop(1, rgba(LIGHT, 0));
    ctx.fillStyle = blur;
    ctx.fillRect(0, 0, W, H);
    outsideBoard();
    ctx.strokeStyle = color;
    for (const front of [false, true]) {
      ctx.globalAlpha = front ? 0.42 + 0.2 * beat : 0.12;
      ctx.lineWidth = front ? 1 : 0.7;
      ctx.beginPath();
      for (let i = 0; i <= LAT; i += 1) {
        for (let j = 0; j < LON; j += 1) {
          for (const b of [points[i][(j + 1) % LON], points[i + 1]?.[j]]) {
            const a = points[i][j];
            if (b && a.z + b.z > 0 === front) {
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
            }
          }
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMotes(now: number, lead: number) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = WHITE;
    for (const m of motes) {
      const p = (m.p + now / (lead * 3.2)) % 1, s = Math.exp(-3.2 * (1 - p)) * 1.2, light = smooth((s - 0.06) / 0.5);
      const mx = Math.cos(m.a) * m.d * W * 0.7, my = Math.sin(m.a) * m.d * W * 0.42 + H * 0.45;
      const x = cx + mx * s, y = yv + my * s;
      if (m.star) {
        const r = 7 * s;
        ctx.globalAlpha = light * 0.5;
        ctx.drawImage(star, x - r, y - r, r * 2, r * 2);
        continue;
      }
      ctx.globalAlpha = light * 0.28;
      ctx.lineWidth = m.w;
      ctx.beginPath();
      ctx.moveTo(cx + mx * s * 0.95, yv + my * s * 0.95);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBoard(f: Frame, S: (dt: number) => number) {
    const top = FAR * 0.3;
    quad(0, 6, top, near);
    ctx.fillStyle = fades.glass;
    ctx.fill();
    // 叩いたレーンが淡く光る。続けて叩いても、重ねて明るくはしない
    const lit = new Map<number, { light: number; kind: Hit["kind"] }>();
    for (const h of hits) {
      const light = 0.3 * even * h.power * (1 - (f.now - h.t) / 0.45) ** 2;
      if (light > (lit.get(h.lane)?.light ?? 0)) lit.set(h.lane, { light, kind: h.kind });
    }
    for (const [lane, { light, kind }] of lit) {
      const g = ctx.createLinearGradient(0, yj, 0, Y(0.3));
      g.addColorStop(0, rgba(TONE[kind].glow, light));
      g.addColorStop(1, rgba(TONE[kind].glow, 0));
      quad(lane, lane + 1, 0.3, 1);
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.fillStyle = fades.hair;
    for (let l = 1; l < 6; l += 1) { quad(l - 0.005, l + 0.005, top, near); ctx.fill(); }
    ctx.strokeStyle = WHITE;
    const bar = (60 / f.bpm) * 4;
    for (let k = Math.ceil((f.now - f.offset - 0.15) / bar); k * bar + f.offset < f.now + f.lead * 1.6; k += 1) {
      const s = S(k * bar + f.offset - f.now);
      if (s > near) continue;
      ctx.globalAlpha = fog(s) * 0.3;
      ctx.lineWidth = 1.4 * s + 0.2;
      ctx.beginPath();
      ctx.moveTo(X(0, s), Y(s));
      ctx.lineTo(X(6, s), Y(s));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = fades.edge;
    for (const l of [0, 6]) { quad(l - 0.011, l + 0.011, top, near); ctx.fill(); }
    const run = (f.now - streak) / 0.9; // 50・100・200 コンボで、板の外側を光が走る
    if (run >= 0 && run < 1 && !calm) {
      ctx.save();
      outsideBoard();
      ctx.globalCompositeOperation = "lighter";
      const s = Math.exp(-3 * run), r = H * 0.34 * s + 12;
      ctx.globalAlpha = (1 - run) * 0.9;
      for (const l of [0, 6]) ctx.drawImage(halo, X(l, s) - r, Y(s) - r, r * 2, r * 2);
      ctx.restore();
    }
    quad(0, 6, ...ZONE);
    ctx.fillStyle = rgba(LIGHT, 0.08 + 0.06 * f.beat);
    ctx.fill();
    ctx.strokeStyle = LIGHT;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    for (let l = 1; l < 6; l += 1) { ctx.beginPath(); ctx.moveTo(X(l, ZONE[0]), Y(ZONE[0])); ctx.lineTo(X(l, ZONE[1]), Y(ZONE[1])); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.8;
    quad(0, 6, ...ZONE);
    ctx.stroke();
  }

  function slabPath(a: number, b: number, s1: number, s2: number, drop = 0) {
    const p = [[X(a, s1), Y(s1) + drop], [X(b, s1), Y(s1) + drop], [X(b, s2), Y(s2) + drop], [X(a, s2), Y(s2) + drop]];
    const r = Math.max(0.5, (Y(s2) - Y(s1)) * 0.3);
    ctx.beginPath();
    ctx.moveTo((p[3][0] + p[0][0]) / 2, (p[3][1] + p[0][1]) / 2);
    p.forEach(([x, y], i) => { const q = p[(i + 1) % 4]; ctx.arcTo(x, y, q[0], q[1], r); });
    ctx.closePath();
  }

  function slab(lane: number, s: number, kind: Hit["kind"], relay: boolean, toward: number) {
    const light = fog(s);
    if (light <= 0.01 || s > 1.2) return;
    const c = TONE[kind], unit = (hw / 3) * s, mid = lane + 0.5;
    ctx.globalAlpha = light;
    if (relay) {
      const x = X(mid, s), y = Y(s);
      const gem = (w: number, h: number, color: string) => { ctx.beginPath(); ctx.moveTo(x, y - unit * h); ctx.lineTo(x + unit * w, y); ctx.lineTo(x, y + unit * h); ctx.lineTo(x - unit * w, y); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); };
      slabPath(lane + 0.1, lane + 0.9, s * 0.986, s * 1.014);
      ctx.fillStyle = c.rim;
      ctx.fill();
      quad(lane + 0.12, lane + 0.88, s * 0.991, s * 1.003);
      ctx.fillStyle = c.face;
      ctx.fill();
      gem(0.19, 0.13, c.side);
      gem(0.165, 0.11, WHITE);
      ctx.globalAlpha = 1;
      return;
    }
    const a = lane + 0.05, b = lane + 0.95, s1 = s * 0.968, s2 = s * 1.032;
    slabPath(a, b, s1, s2, unit * 0.055);
    ctx.fillStyle = c.side;
    ctx.fill();
    slabPath(a, b, s1, s2);
    ctx.fillStyle = c.rim;
    ctx.fill();
    slabPath(a + 0.028, b - 0.028, s * 0.977, s * 1.021);
    const g = ctx.createLinearGradient(X(a, s), 0, X(b, s), 0);
    g.addColorStop(0, c.face);
    g.addColorStop(0.5, WHITE);
    g.addColorStop(1, c.face);
    ctx.fillStyle = g;
    ctx.fill();
    // 種類の印（色だけに頼らない）：ロングは横線、スライドは進む向きの矢印
    ctx.strokeStyle = c.rim;
    ctx.lineWidth = Math.max(0.6, unit * 0.018);
    ctx.lineCap = "round";
    if (toward) {
      ctx.beginPath();
      for (const o of [-0.09, 0.03]) { ctx.moveTo(X(mid + o * toward, s * 0.988), Y(s * 0.988)); ctx.lineTo(X(mid + (o + 0.06) * toward, s), Y(s)); ctx.lineTo(X(mid + o * toward, s * 1.011), Y(s * 1.011)); }
      ctx.stroke();
    } else if (kind === "hold") {
      ctx.beginPath();
      ctx.moveTo(X(mid - 0.14, s), Y(s));
      ctx.lineTo(X(mid + 0.14, s), Y(s));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // 押し続ける帯（ロングはまっすぐ、スライドは曲がる）
  function ribbon(n: Note, f: Frame, S: (dt: number) => number) {
    const start = n.pts[0][0], end = n.pts[n.pts.length - 1][0], on = n.pointer !== null;
    const from = Math.max(f.now, start), to = Math.min(end, f.now + f.lead * 1.5);
    if (to <= from || end < f.now) return;
    const steps = Math.max(8, Math.ceil((to - from) / 0.016));
    const mid = Array.from({ length: steps + 1 }, (_, i) => { const at = from + ((to - from) * i) / steps; return [laneAt(n.pts, at) + 0.5, S(at - f.now)]; });
    if (on) mid.unshift([mid[0][0], ZONE[1]]);
    const strip = (a: number, b: number, fill: CanvasGradient) => {
      ctx.beginPath();
      mid.forEach(([c, s], i) => (i ? ctx.lineTo(X(c + a, s), Y(s)) : ctx.moveTo(X(c + a, s), Y(s))));
      for (let i = mid.length - 1; i >= 0; i -= 1) ctx.lineTo(X(mid[i][0] + b, mid[i][1]), Y(mid[i][1]));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    strip(-0.4, 0.4, fades[on ? `${n.k}On` : n.k]);
    strip(-0.41, -0.395, fades[`${n.k}Edge`]);
    strip(0.395, 0.41, fades[`${n.k}Edge`]);
    if (on && !calm && Math.random() < 0.5 * particleScale) spray(X(laneAt(n.pts, f.now) + 0.5, 1) + (Math.random() - 0.5) * (hw / 3) * 0.7, n.k, 0.45, f.now);
  }

  function drawNotes(f: Frame, S: (dt: number) => number) {
    const items: { dt: number; lane: number; kind: Note["k"]; relay: boolean; toward: number }[] = [];
    for (const n of f.notes) {
      const first = n.pts[0][0], last = n.pts[n.pts.length - 1][0];
      if (first > f.now + f.lead * 1.5) break;
      if (last < f.now - 0.3 || n.next >= n.pts.length) continue;
      if (n.k !== "tap") ribbon(n, f, S);
      for (let i = n.next; i < n.pts.length; i += 1) {
        const [at, lane] = n.pts[i], dt = at - f.now;
        // 押し続ける帯の終わりには、横に切った端だけを見せる
        if (dt > f.lead * 1.5 || dt < -0.1) continue;
        items.push({ dt, lane, kind: n.k, relay: n.k === "slide" && i > 0 && i < n.pts.length - 1, toward: n.k === "slide" && i === 0 ? Math.sign(n.pts[1][1] - lane) : 0 });
      }
    }
    items.sort((a, b) => b.dt - a.dt);
    items.forEach((n, i) => { // 同時に押すノーツは、細い線でつなぐ
      const pair = items[i + 1];
      if (!pair || pair.dt !== n.dt || n.relay || pair.relay) return;
      const s = S(n.dt);
      ctx.globalAlpha = fog(s) * 0.85;
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.moveTo(X(n.lane + 0.5, s), Y(s));
      ctx.lineTo(X(pair.lane + 0.5, s), Y(s));
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
    for (const n of items) slab(n.lane, S(n.dt), n.kind, n.relay, n.toward);
  }

  function drawHits(now: number) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const lane = hw / 3;
    for (const h of hits) {
      const age = (now - h.t) / 0.45, x = X(h.lane + 0.5, 1), rest = (1 - age) ** 2;
      ctx.globalAlpha = clamp(rest * h.power * even, 0, 0.9);
      ctx.drawImage(halo, x - lane * 0.8, yj - lane * 0.3, lane * 1.6, lane * 0.6);
      if (calm) continue;
      // 両端から立つ、細い光の柱
      ctx.fillStyle = TONE[h.kind].glow;
      const tall = H * 0.22 * h.power * (0.5 + age);
      for (const edge of [-0.46, 0.46]) ctx.fillRect(x + edge * lane - 0.6, yj - tall, 1.2, tall);
    }
    for (const p of sparks) {
      const rest = 1 - (now - p.t) / p.life;
      ctx.globalAlpha = clamp(rest, 0, 1) * 0.9;
      if (p.shape === "star") {
        ctx.drawImage(star, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.shape === "gem" && motif !== "galaxy") {
        const shard = shards[Math.floor(p.size) % shards.length];
        ctx.drawImage(shard, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.shape === "gem") {
        ctx.strokeStyle = TONE[p.kind].glow;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - p.size);
        ctx.lineTo(p.x + p.size * 0.62, p.y);
        ctx.lineTo(p.x, p.y + p.size);
        ctx.lineTo(p.x - p.size * 0.62, p.y);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.strokeStyle = WHITE;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawHud(f: Frame) {
    const margin = Math.max(20, W * 0.055), top = H * 0.07;
    put(words.SCORE, margin + words.SCORE.w / 2 - words.SCORE.pad, top);
    number(String(Math.floor(f.score)).padStart(7, "0"), margin, top + H * 0.062, H * 0.043, [WHITE]);
    // 数字の下の細いバー。目盛りはランクの境目（70・80・90・95 万）
    const bar = H * 0.3, y = top + H * 0.11;
    ctx.fillStyle = rgba(WHITE, 0.16);
    ctx.fillRect(margin, y, bar, 2);
    ctx.fillStyle = LIGHT;
    ctx.fillRect(margin, y, bar * clamp(f.score / 1_000_000, 0, 1), 2);
    for (const [name, at] of [["C", 0.7], ["B", 0.8], ["A", 0.9], ["S", 0.95]] as const) {
      ctx.fillStyle = rgba(WHITE, 0.6);
      ctx.fillRect(margin + bar * at, y - 3, 1, 8);
      put(words[name], margin + bar * at, y + H * (name === "S" ? 0.052 : 0.028));
    }
    if (f.combo >= 2) {
      const x = W - margin - H * 0.14, pop = 1 + 0.12 * Math.max(0, 1 - (f.now - comboAt) / 0.14);
      ctx.save();
      ctx.translate(x, H * 0.38);
      ctx.scale(pop, pop);
      number(String(f.combo), 0, 0, H * 0.1, [token("combo-from"), token("combo-mid"), token("combo-to")], true);
      ctx.restore();
      put(words.COMBO, x, H * 0.38 + H * 0.095);
    }
    ctx.fillStyle = rgba(LIGHT, 0.7);
    ctx.fillRect(0, 0, W * clamp(f.progress, 0, 1), 2);
  }

  function draw(f: Frame) {
    const dt = clamp(f.now - last, 0, 0.1);
    last = f.now;
    // 描画が 60fps に届かないときは粒を減らし、ノーツの描画を優先する。
    if (dt > 0) particleScale = clamp(particleScale * 0.9 + (1 / 60 / dt) * 0.1, 0.25, 1);
    if (f.combo > lastCombo) {
      comboAt = f.now;
      if ([50, 100, 200].some((n) => lastCombo < n && f.combo >= n)) streak = f.now;
    }
    lastCombo = f.combo;
    for (const p of sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy *= 1 - 2.6 * dt; }
    sparks = sparks.filter((p) => f.now >= p.t && f.now - p.t < p.life).slice(-Math.round(200 * particleScale));
    hits = hits.filter((h) => f.now >= h.t && f.now - h.t < 0.45);
    // 残り時間に対して指数で縮める（本物の遠近法だと、手前で速すぎて目で追えない）
    const S = (t: number) => Math.exp((-Math.log(1 / FAR) * t) / f.lead);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    if (!calm) {
      drawMotes(f.now, f.lead);
      drawOrb(f.now, f.beat);
    }
    drawBoard(f, S);
    drawHits(f.now);
    if (judge && f.now >= judge.t && f.now - judge.t < 0.6) {
      const age = f.now - judge.t, scale = 1 + 0.16 * Math.max(0, 1 - age / 0.09);
      const y = H * 0.66;
      // ノーツが文字に重なる間は、文字を薄くする
      const covered = f.notes.some((n) => n.next < n.pts.length && Math.abs(Y(S(n.pts[n.next][0] - f.now)) - y) < H * 0.05 && n.pts[n.next][1] >= 1 && n.pts[n.next][1] <= 4);
      ctx.globalAlpha = (age < 0.45 ? 1 : 1 - (age - 0.45) / 0.15) * (covered ? 0.45 : 1);
      put(words[judge.j], cx, y, scale);
      ctx.globalAlpha = 1;
    }
    drawNotes(f, S);
    drawHud(f);
  }

  /** 全ノーツをつないだとき、光の輪と達成の文字を静かに広げる。画面を点滅させない。 */
  function celebrate(allPerfect: boolean, progress: number) {
    const opacity = smooth(progress / 0.2) * (1 - smooth((progress - 0.8) / 0.2));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    ctx.fillStyle = rgba(token("depth"), 0.55);
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    const radius = Math.hypot(W, H) * 0.35;
    ctx.globalAlpha = opacity * 0.12;
    ctx.drawImage(halo, cx - radius, H / 2 - radius, radius * 2, radius * 2);
    ctx.strokeStyle = LIGHT;
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i += 1) {
      const r = H * (0.12 + i * 0.045 + progress * 0.7);
      ctx.globalAlpha = opacity * (0.55 - i * 0.12);
      ctx.beginPath();
      ctx.ellipse(cx, H / 2, r * 1.7, r, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = opacity;
    put(words[allPerfect ? "ALL" : "FULL"], cx, H / 2, 0.94 + 0.06 * smooth(progress / 0.6));
    ctx.restore();
  }

  /** 画面の横の位置を、レーンの単位（0〜6）にする。板の外側は、いちばん端 */
  const laneX = (x: number) => clamp(((x - cx) / hw) * 3 + 3, 0, 5.999);

  /** 再開で曲が巻き戻るときに、判定済みの光を消す。得点とコンボは維持する。 */
  function reset(combo: number) {
    sparks = [];
    hits = [];
    judge = null;
    streak = comboAt = -9;
    lastCombo = combo;
    last = 0;
  }

  return { resize, draw, effect, laneX, reset, celebrate };
}
