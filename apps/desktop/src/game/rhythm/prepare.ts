// 譜面と音声をそろえてから遊び始める。通信を中断したときは、古い要求の結果を使わない。
import type { ChartNote } from "./judge";

export const LEVELS = ["EASY", "NORMAL", "HARD", "EXTREME"] as const;
export type Level = typeof LEVELS[number];
/** offset は最初の小節の頭（秒）、meter は 1 小節の拍の数 */
export type Chart = { bpm: number; offset: number; meter: number; irregular: boolean; version: number } & Record<Level, ChartNote[]>;
/** 速さ 1.0× のときの、奥から手前までの時間（秒）。はっきり見えてから叩くまでは、この 4 割ほど */
export const LEAD: Record<Level, number> = { EASY: 4, NORMAL: 3.2, HARD: 2.6, EXTREME: 2.1 };
/** 選べる速さ（倍）。3.0× で、初めの版の 1.0× より少し速い */
export const SPEED = { min: 0.5, max: 3, step: 0.1 };

export async function loadChart(base: string, id: string, signal: AbortSignal, progress: (percent: number) => void): Promise<Chart> {
  signal.throwIfAborted();
  const url = `${base.replace(/\/+$/, "")}/api/v1/library/tracks/${encodeURIComponent(id)}/chart`;
  const polling = new AbortController();
  const cancel = () => polling.abort();
  signal.addEventListener("abort", cancel, { once: true });
  let timer = 0;
  // 進捗取得は一つずつ行い、譜面本体の取得が終われば停止する。
  const poll = async () => {
    try {
      const res = await fetch(`${url}/progress`, { signal: polling.signal, cache: "no-store" });
      if (res.ok) {
        const { percent } = await res.json();
        if (!polling.signal.aborted) progress(Math.max(0, Math.min(99, Number(percent) || 0)));
      }
    } catch {
      // 譜面本体の要求が失敗したときだけエラーを表示する。
    } finally {
      if (!polling.signal.aborted) timer = window.setTimeout(poll, 500);
    }
  };
  timer = window.setTimeout(poll, 500);
  try {
    const response = await fetch(url, { signal, cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const chart = await response.json() as Chart;
    if (!chart || !Number.isFinite(chart.bpm) || chart.bpm <= 0 || !Number.isFinite(chart.offset) ||
        !(chart.meter > 0) || !Number.isInteger(chart.version) ||
        !LEVELS.every((level) => Array.isArray(chart[level]) && chart[level].every((note, index, notes) =>
          note && ["tap", "hold", "slide"].includes(note.k) && Array.isArray(note.p) &&
          (note.k === "tap" ? note.p.length === 1 : note.p.length >= 2) &&
          note.p.every((point, i) => Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) &&
            point[0] >= 0 && point[0] <= 600_000 && Number.isInteger(point[1]) && point[1] >= 0 && point[1] < 6 &&
            (i === 0 || point[0] > note.p[i - 1][0])) &&
          (index === 0 || note.p[0][0] >= notes[index - 1].p[0][0])))) throw new Error("Invalid chart");
    signal.throwIfAborted();
    progress(100);
    return chart;
  } finally {
    polling.abort();
    signal.removeEventListener("abort", cancel);
    window.clearTimeout(timer);
  }
}

export async function readAudio(context: AudioContext, url: string, signal: AbortSignal, progress: (percent: number | null) => void): Promise<AudioBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const size = Number(response.headers.get("Content-Length"));
  let data: ArrayBuffer;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        bytes += value.byteLength;
        progress(size > 0 ? Math.min(99, Math.round(bytes / size * 100)) : null);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    data = merged.buffer;
  } else {
    data = await response.arrayBuffer();
  }
  signal.throwIfAborted();
  const decoded = await context.decodeAudioData(data);
  signal.throwIfAborted();
  progress(100);
  return decoded;
}

export function loadArt(url: string | null, signal: AbortSignal): Promise<HTMLImageElement | null> {
  if (!url || signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    const done = (art: HTMLImageElement | null) => {
      image.onload = image.onerror = null;
      signal.removeEventListener("abort", cancel);
      resolve(art);
    };
    const cancel = () => { done(null); image.removeAttribute("src"); };
    image.crossOrigin = "anonymous";
    image.onload = () => done(image);
    image.onerror = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    image.src = url;
  });
}

/** 入力の時刻を音声の時計に換算する（描画の遅れを含めない）。 */
export function audioEventTime(context: AudioContext, event: Event): number {
  return context.currentTime - (performance.now() - event.timeStamp) / 1000;
}
