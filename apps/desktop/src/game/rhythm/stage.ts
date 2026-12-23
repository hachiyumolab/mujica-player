// リズムゲームの背景。D.P.G.K. モードの「限界突破」を描く（docs/rhythm-game-spec.md の 10 章）。
// ノーツとレーンを見にくくしないよう、線や粒は板の外側だけに出す。板の中には、ジャケットと、Orb のぼんやりした明かりだけが透ける。
// 漂うもの（音符・魚など）のほかは、曲の時刻だけで形が決まる。巻き戻しても、同じ時刻なら同じ絵になる。
import { drawBackdrop, drawShard, motifOf } from "../../dopagakiBackdrop";
import { drawLimitRibbons, themedCenter } from "../../dopagakiCenter";
import { createDrifters, drawDrifter } from "../../dopagakiDrifters";
import { beamsAt, LASER_PATTERNS, segment, veilEnvelope } from "../../dopagakiLaser";
import { dopaLevels, dropEnvelope, LASER_MS, LIMIT_BREAK_INTENSITY } from "../../dopagakiSpace";
import type { Palette } from "../../player/artworkPalette";
import type { AudioProfile } from "../../player/audioProfile";
import { addSpectrumAt, SPECTRUM_BANDS } from "../../player/spectrum";
import { make, outsideBoard, rgba, scaleAt, smooth, soft, type View } from "./paint";

const TAU = Math.PI * 2;
const LIMIT = dopaLevels(LIMIT_BREAK_INTENSITY);
const LAT = 14, LON = 26; // Orb の網目
const FRONT = { yaw: 0, pitch: 0 };

/** その瞬間の曲の様子。motion は音の強さとサビの位置（サーバーの測定結果。無ければ拍だけで動く） */
export type Moment = {
  now: number; // 曲の時刻（秒）
  lead: number; // 奥から手前まで何秒か
  bpm: number;
  offset: number; // 最初の小節の頭（秒）
  meter: number; // 1 小節の拍の数
  motion: AudioProfile["motion"] | null;
};

/** 拍の弾み（0〜1）。速い曲は 2 拍に 1 回にして、1 秒に 3 回を超える明滅を作らない */
export function beatPulse(now: number, bpm: number, offset: number) {
  const span = (60 / bpm) * (bpm > 150 ? 2 : 1);
  return Math.exp(-((((now - offset) / span) % 1 + 1) % 1) * span * 5);
}

// 毎回同じ並びになる、粒の素
const pick = (i: number, n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
const SEEDS = Array.from({ length: 200 }, (_, i) => ({ x: pick(i, 1), y: pick(i, 2), z: 0.25 + pick(i, 3) * 0.75, phase: pick(i, 4) * 6.3 }));
const SHARDS = Array.from({ length: 90 }, (_, i) => ({ angle: pick(i, 5) * TAU, orbit: 1.3 + pick(i, 6) * 1.1, lift: (pick(i, 7) - 0.5) * 0.9, speed: 0.4 + pick(i, 8) * 0.9 }));

export function createStage(bg: HTMLCanvasElement, view: View, look: { palette: Palette; white: string; light: string; even: number }) {
  const { W, H, cx, yv, yj, hw } = view;
  const { palette, white, light, even } = look;
  const ratio = Math.min(1.25, window.devicePixelRatio || 1); // 奥の景色なので、ノーツより粗くてよい（少しぼけるほうが、ノーツが手前に見える）
  // 奥の景色と、Orb の 2 枚に分けて、1 コマずつ交互に描き直す（1 コマに描く量を半分にして、ノーツの動きを滑らかに保つ）
  const layers = [0, 1].map(() => make(W * ratio, H * ratio)), drawn = [NaN, NaN];
  let turn = 1, g: CanvasRenderingContext2D;
  const theme = document.documentElement.dataset.theme, motif = motifOf(theme);
  const clouds = palette.map((c) => soft(128, [[0, rgba(c, 0.8)], [0.35, rgba(c, 0.32)], [0.7, rgba(c, 0.07)], [1, rgba(c, 0)]]));
  const haze = soft(256, [[0, rgba(light, 0.2 * even)], [0.55, rgba(light, 0.23 * even)], [0.85, rgba(light, 0.1 * even)], [1, rgba(light, 0)]]);
  // 演出の色が白に近いほど、Orb の側を薄く重ねる（明るい線が動くと、点滅に見えるため）
  const glare = palette.reduce((sum, c) => sum + [0.2126, 0.7152, 0.0722].reduce((l, k, i) => l + k * (parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255) ** 2.2, 0), 0) / 3;
  const centerAlpha = Math.min(1, 0.4 / glare);
  const drifters = createDrifters();
  const bands = new Float32Array(SPECTRUM_BANDS);

  const spot = (img: HTMLCanvasElement, x: number, y: number, r: number, alpha: number, flat = 1) => {
    g.globalAlpha = Math.max(0, Math.min(1, alpha));
    g.drawImage(img, x - r, y - r * flat, r * 2, r * 2 * flat);
  };

  /** 背景を ctx に描く。描き直すのは約 30 コマ（ノーツは毎回描く）。quality は端末の余力（0〜1） */
  function draw(ctx: CanvasRenderingContext2D, moment: Moment, quality: number) {
    const due = [0, 1].filter((i) => !(Math.abs(moment.now - drawn[i]) < (quality > 0.6 ? 0.03 : 0.06)));
    // 初めの 1 回は両方、そのあとは、前と違うほうを先に
    for (const i of Number.isNaN(drawn[1]) ? due : due.filter((i) => due.length < 2 || i !== turn)) {
      turn = i;
      drawn[i] = moment.now;
      g = layers[i].getContext("2d")!;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
      [drawSky, drawCenter][i](moment, quality);
    }
    ctx.drawImage(layers[0], 0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = centerAlpha;
    ctx.drawImage(layers[1], 0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /** その時刻の、音の強さ・拍の弾み・サビの入りからの時間と、Orb の場所 */
  function read({ now, bpm, offset, motion }: Moment) {
    bands.fill(0);
    // 前後 0.1 秒の平均にする（値が細かく震えて、線がちらつかないように）
    if (motion) for (const shift of [-0.1, 0, 0.1]) addSpectrumAt(motion.spectrum, motion.stepSeconds, now + shift, 1 / 3, bands);
    const average = (from: number, to: number) => bands.subarray(from, to).reduce((sum, v) => sum + v, 0) / (to - from);
    const bass = average(0, 6), high = average(22, SPECTRUM_BANDS);
    const kick = beatPulse(now, bpm, offset) * (motion ? 0.4 + 0.6 * bass : 0.7);
    let since = Infinity, strength = 0; // サビの入り：いちばん近い入りからの秒数と、その強さ
    for (const hit of motion?.impacts ?? []) if (hit.time <= now) { since = now - hit.time; strength = hit.strength; }
    const R = H * 0.36 * (1 + 0.03 * kick + 0.08 * bass);
    const x0 = cx + (0.62 * Math.sin(now / 2.9) + 0.38 * Math.sin(now / 1.8)) * R * 0.72, y0 = H * 0.33 + (0.5 * Math.sin(now / 2.5) + 0.3 * Math.sin(now / 1.5)) * R * 0.3 - R * 0.06 * kick;
    return { clock: now * 1000, beat: 60 / bpm, bass, high, kick, since, strength, R, x0, y0 };
  }

  // 1 枚目：ジャケットと、奥の景色
  function drawSky(moment: Moment, quality: number) {
    const { now, lead, offset, meter } = moment, { clock, beat, bass, high, kick, since, strength, R, x0, y0 } = read(moment);
    // 拍のたびに、ジャケットが奥からせり出す
    const zoom = 1 + 0.014 * kick + LIMIT.punch * strength * Math.exp(-since / 0.32);
    g.drawImage(bg, cx * (1 - zoom), H * 0.4 * (1 - zoom), W * zoom, H * zoom);
    g.globalCompositeOperation = "lighter";
    spot(haze, x0, y0, R * 1.3, 0.85 + 0.15 * kick);

    g.save();
    outsideBoard(g, view); // ここから先は、板の外側だけ
    // 1. 星雲。低音でふくらむ
    const swell = 1 + 0.22 * bass + 0.05 * kick;
    spot(clouds[1], W * (0.1 + 0.05 * Math.sin(now / 7)), H * 0.4, W * 0.42 * swell, 0.62);
    spot(clouds[2], W * 0.9, H * (0.3 + 0.08 * Math.sin(now / 5.3)), W * 0.4 * swell, 0.55);
    spot(clouds[0], W * (0.5 + 0.24 * Math.sin(now / 6.1)), 0, W * 0.34 * swell, 0.6);
    // 2. スキンごとの景色（星・泡と波・木漏れ日と蛍・湯気・文字の雨）
    drawBackdrop(motif, { g, width: W, height: H, clock: clock * 1.3, ...FRONT, bass, high, power: 1, dark: true, colors: palette, ink: white, seeds: SEEDS });
    // 3. 拍ごとの輪。小節の線と同じ速さで奥から流れてきて、光のトンネルになる
    for (let k = Math.ceil((now - offset - lead * 0.12) / beat); k * beat + offset < now + lead * 1.4; k += 1) {
      const s = scaleAt(k * beat + offset - now, lead), head = ((k % meter) + meter) % meter === 0;
      g.globalAlpha = smooth((s - 0.05) / 0.45) * smooth((1.5 - s) / 0.4) * (head ? 0.85 : 0.32);
      g.strokeStyle = head ? palette[(((k / meter) % 3) + 3) % 3] : light;
      g.lineWidth = (head ? 2.6 : 1) * s + 0.3;
      g.beginPath();
      g.ellipse(cx, yv, hw * 1.45 * s, (yj - yv) * 1.38 * s, 0, 0, Math.PI); // 板の角を通る大きさ
      g.stroke();
    }
    // 4. 消失点から左右へ流れる光の筋。サビの入りでは、長く伸びる（ワープ）
    const warp = strength * Math.max(0, 1 - since / (LIMIT.warpMs / 1000)) ** 2;
    for (let i = 0; i < 120 * quality; i += 1) {
      const p = (pick(i, 11) + now / (lead * (2.2 + pick(i, 12) * 2))) % 1, s = Math.exp(-3.4 * (1 - p)) * 1.2;
      const angle = (pick(i, 13) * 0.8 - 0.03) * (i % 2 ? 1 : -1), far = Math.hypot(W / 2, H) * (0.5 + pick(i, 14) * 0.7) * s;
      const x = Math.cos(angle) * (i % 2 ? far : -far), y = Math.abs(Math.sin(angle)) * far, tail = 0.84 - 0.08 * kick - 0.5 * warp;
      g.globalAlpha = smooth((s - 0.06) / 0.5) * (0.25 + 0.45 * pick(i, 15));
      g.strokeStyle = i % 3 ? white : palette[(i / 3) % 3];
      g.lineWidth = 0.4 + 0.8 * s * pick(i, 16);
      g.beginPath();
      g.moveTo(cx + x * tail, yv + y * tail);
      g.lineTo(cx + x, yv + y);
      g.stroke();
    }
    // 5. 板の両わきを流れる光の柱。1/4 拍ごとに並び、音の高さごとの強さで伸びる
    for (let k = Math.ceil((now - offset) / (beat / 4)); k * (beat / 4) + offset < now + lead * 1.1; k += 1) {
      const s = scaleAt(k * (beat / 4) + offset - now, lead), y = yv + (yj - yv) * s;
      const tall = H * s * (0.04 + 0.55 * bands[(((k * 7) % SPECTRUM_BANDS) + SPECTRUM_BANDS) % SPECTRUM_BANDS]);
      const up = g.createLinearGradient(0, y, 0, y - tall);
      up.addColorStop(0, white);
      up.addColorStop(0.25, palette[((k % 3) + 3) % 3]);
      up.addColorStop(1, rgba(palette[((k % 3) + 3) % 3], 0));
      g.fillStyle = up;
      g.globalAlpha = smooth((s - 0.05) / 0.4);
      for (const side of [-1, 1]) g.fillRect(cx + side * hw * s * 1.07 - s, y - tall, 0.6 + 1.8 * s, tall);
    }
    // 6. 漂うもの（音符・魚・ロケットなど）。左右どちらかの空いている側を通る
    for (const drifter of drifters(theme, clock, LIMIT_BREAK_INTENSITY)) {
      g.save();
      g.translate(drifter.tint % 2 ? W * 0.62 : 0, 0);
      drawDrifter(g, drifter, clock, W * 0.38, H * 0.95, palette, white, true);
      g.restore();
    }
    // 7. サビの入りに 1 回だけ、板の外側が明るくなり、横に光が伸びる
    const veil = strength * veilEnvelope(since * 1000);
    if (veil > 0.01) {
      spot(clouds[0], cx, H * 0.2, W * 0.75, veil * 0.8);
      spot(clouds[2], x0, y0, W * 0.6, veil, 0.03);
    }
    g.restore();
  }

  // 2 枚目：Orb と、その周りのもの
  function drawCenter(moment: Moment, quality: number) {
    const { now, offset } = moment, { clock, beat, bass, high, kick, since, strength, R, x0, y0 } = read(moment);
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    g.save();
    outsideBoard(g, view);
    // 8. レーザー。8 拍ごとに控えめに、サビの入りで大きく
    const lasers = (seconds: number, power: number, nth: number) => {
      const age = (seconds * 1000) / LASER_MS, glow = dropEnvelope(age) * power;
      if (glow < 0.01) return;
      g.lineCap = "round";
      for (const beam of beamsAt(LASER_PATTERNS[nth % LASER_PATTERNS.length], age, Math.round(3 + 5 * power * quality), FRONT, nth * 13.7 + 1)) {
        const line = segment(beam);
        if (!line) continue;
        const [ax, ay, bx, by] = [x0 + line.from.x * R, y0 + line.from.y * R, x0 + line.to.x * R, y0 + line.to.y * R];
        const fade = g.createLinearGradient(ax, ay, bx, by);
        fade.addColorStop(0, palette[beam.color]);
        fade.addColorStop(1, line.toward ? palette[beam.color] : rgba(palette[beam.color], 0));
        g.strokeStyle = fade;
        for (const [width, alpha] of [[8, 0.14], [1.5, 0.85]]) {
          g.globalAlpha = glow * alpha * beam.weight;
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(ax, ay);
          g.lineTo(bx, by);
          g.stroke();
        }
      }
    };
    const phrase = Math.floor((now - offset) / (beat * LIMIT.miniEvery));
    if (phrase > 0) lasers(now - offset - phrase * beat * LIMIT.miniEvery, 0.4, phrase);
    lasers(since, strength, Math.floor(now - since));
    // 9. Orb と、その周りの光の帯・破片・衝撃波。帯は拍で跳ねさせない（同じ場所を線が何度も通り、点滅になる）
    g.save();
    g.translate(x0, y0);
    g.scale(R, R);
    drawLimitRibbons(g, clock, 0, strength * Math.exp(-since / 0.5), palette, true, 5);
    g.restore();
    drawOrb(now, clock, kick, bass, high, x0, y0, R);
    g.strokeStyle = palette[2];
    for (let echo = 0; echo < LIMIT.echoes; echo += 1) {
      const p = (since - echo * 0.12) / 0.9;
      if (p < 0 || p >= 1) continue;
      g.globalAlpha = ((1 - p) * strength) / (1 + echo * 0.6);
      g.lineWidth = 1 + (1 - p) * 3;
      g.beginPath();
      g.arc(x0, y0, R * (1.2 + p * 3.2), 0, TAU);
      g.stroke();
    }
    for (let i = 0; i < SHARDS.length * quality; i += 1) {
      const shard = SHARDS[i], angle = shard.angle + (clock * 1.3 * shard.speed) / 5200, orbit = R * (shard.orbit + kick * 0.5 * shard.speed);
      g.save();
      g.translate(x0 + Math.cos(angle) * orbit, y0 + Math.sin(angle) * orbit * 0.42 + shard.lift * R);
      g.rotate(angle * 3);
      g.globalAlpha = Math.min(1, 0.3 + 0.5 * shard.speed * (0.5 + kick * 0.5));
      g.fillStyle = palette[i % 3];
      drawShard(g, motif, 2 + shard.speed * 3.5 * (1 + kick), i);
      g.restore();
    }
    g.restore();
  }

  // 主役の形。標準のスキンは網目の球体、ほかのスキンはそれぞれの形（カップ・葉・波など）
  function drawOrb(now: number, clock: number, kick: number, bass: number, high: number, x0: number, y0: number, R: number) {
    const color = g.createLinearGradient(0, 1, 0, -1);
    palette.forEach((c, i) => color.addColorStop(i / 2, c));
    let shape = themedCenter(theme, clock, bass, FRONT);
    if (!shape) {
      shape = { front: new Path2D(), back: new Path2D() };
      const yaw = Math.sin(now / 5.1) * 0.6, pitch = 0.35 + Math.sin(now / 4.3) * 0.2, spin = now * 0.3;
      const points = Array.from({ length: LAT + 1 }, (_, i) => Array.from({ length: LON }, (_, j) => {
        const phi = (i / LAT) * Math.PI, a = (j / LON) * TAU + spin;
        const spike = (i * 7 + j * 3) % 11 === 0 ? high * 0.5 * Math.sin(phi) : 0; // 高い音でとげが立つ
        const bump = 1 + (0.05 + 0.05 * kick + 0.14 * bass) * Math.sin(3 * a + now * 1.7) * Math.sin(phi) * Math.sin(2 * phi + now) + spike;
        let x = Math.sin(phi) * Math.cos(a) * bump, y = -Math.cos(phi) * bump, z = Math.sin(phi) * Math.sin(a) * bump;
        [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
        [y, z] = [y * Math.cos(pitch) + z * Math.sin(pitch), z * Math.cos(pitch) - y * Math.sin(pitch)];
        return { x: x * (1 + z / 4.5), y: y * (1 + z / 4.5), z };
      }));
      points.forEach((row, i) => row.forEach((a, j) => {
        for (const b of [row[(j + 1) % LON], points[i + 1]?.[j]]) {
          if (!b) continue;
          const path = a.z + b.z > 0 ? shape!.front : shape!.back;
          path.moveTo(a.x, a.y);
          path.lineTo(b.x, b.y);
        }
      }));
    }
    // 拍で、左右に色がずれる
    const strokes: [Path2D, number, string | CanvasGradient, number, number][] = [
      [shape.back, 0, color, 0.2, 0.7],
      [shape.front, (-LIMIT.chroma * kick) / R, palette[0], 0.35 * kick, 1],
      [shape.front, (LIMIT.chroma * kick) / R, palette[2], 0.35 * kick, 1],
      [shape.front, 0, color, 0.75 + 0.25 * kick, 1.2],
    ];
    for (const [path, shift, stroke, alpha, width] of strokes) {
      if (alpha < 0.04) continue;
      g.save();
      g.translate(x0 + shift * R, y0);
      g.scale(R, R);
      g.strokeStyle = stroke;
      g.globalAlpha = alpha;
      g.lineWidth = width / R;
      g.stroke(path);
      g.restore();
    }
  }

  return { draw };
}
