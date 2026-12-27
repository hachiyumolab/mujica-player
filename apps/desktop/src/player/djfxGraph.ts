// イコライザーと Dpgk-Remix 用の再生器を Web Audio に通す。接続した再生器は
// 元の出力に戻せず、CORS で読めない音は無音になる。通常再生用の再生器とは分けて使う。
//
// 通したあとは、再生器の音量（volume）は 1 のままにして、音量は作業場所で掛ける（setDeckVolume）。
import workletUrl from "./djfx.worklet.ts?worker&url";
import type { FxCommand, FxReport, FxTimeline } from "./djfxEngine";
import { createServerProbe } from "./djfxCors";
import { loadBaseUrl } from "../qiDrive/settings";
import { attachAudioContext } from "./audioOutput";
import { DEFAULT_EQ, type Equalizer } from "./equalizer";
import { createEqualizer } from "./equalizerGraph";

const SERVER_AUDIO = /^(https?:\/\/[^/?#]+)\/api\/v1\/library\/tracks\/[^/?#]+\/audio(?:[?#]|$)/;
const LOCAL_FILE = /^(?:asset:\/\/localhost|https?:\/\/asset\.localhost)\//;
const MAX_LATENCY = 0.15;
const RESUME_WAIT_MS = 300;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Graph = {
  context: AudioContext;
  output: GainNode;
  sources: MediaElementAudioSourceNode[];
  gains: GainNode[];
  node: AudioWorkletNode | null;
  loadingRemix: boolean;
  equalizer: ReturnType<typeof createEqualizer>;
  analyser: AnalyserNode; // スピーカーへ出る音を読むだけ（再生の経路には入れない）
  spectrum: Float32Array<ArrayBuffer>;
};

let decks: HTMLAudioElement[] = [];
let graph: Graph | null = null;
let building = false;
let wanted = false;
let remixWanted = false;
let unavailable = false; // 接続した再生器は元の出力へ戻せないため、故障した組は再使用しない
const failedListeners = new Set<() => void>();
const readyListeners = new Set<() => void>();
let equalizer = DEFAULT_EQ;

export function setGraphEqualizer(next: Equalizer): void {
  equalizer = next;
  graph?.equalizer.update(next);
}

export function onFxReady(listener: () => void): () => void {
  readyListeners.add(listener);
  if (graph?.context.state === "running") listener();
  return () => readyListeners.delete(listener);
}

// 接続済みの処理経路に切り替えられるか。許可のない音源は通常再生を続ける。
export function canRerouteToFx(deck: HTMLAudioElement, src: string): boolean {
  return !!graph && graph.context.state === "running" && !decks.includes(deck) && canUseFxSource(src);
}

function notifyFxReady(): void {
  readyListeners.forEach((listener) => listener());
}

/** 音声処理を続けられないとき、現在の曲を通常の再生器へ引き継ぐ。 */
export function onFxUnavailable(listener: () => void): () => void {
  failedListeners.add(listener);
  return () => failedListeners.delete(listener);
}

export function fxUnavailable(deck: HTMLAudioElement): boolean {
  return unavailable && decks.includes(deck);
}

/** 音声処理の停止中は、再生器の時計が進んでも、音が出たとはみなさない。 */
export function fxOutputReady(deck: HTMLAudioElement): boolean {
  return !fxUnavailable(deck) && (!graph || !decks.includes(deck) || graph.context.state === "running");
}

function disableGraph(pair: HTMLAudioElement[], context: AudioContext): void {
  if (decks !== pair || unavailable) return;
  unavailable = true;
  graph = null;
  void context.close().catch(() => {});
  failedListeners.forEach((listener) => listener());
}
const levels = new WeakMap<HTMLAudioElement, number>(); // 最後に決めた音量（通したあとは、再生器の volume は 1 のまま）
const corsLoad = new WeakMap<HTMLAudioElement, boolean>(); // 今読み込んでいる音を、CORS で読んでいるか
// サーバーごとの、CORS で読めるか。確かめは自動で、「読めない」も一定の時間がたてば自動で確かめ直す（djfxCors.ts）
const probe = createServerProbe((server) =>
  fetch(`${server}/api/v1/health`, { mode: "cors", cache: "no-store" }).then((response) => response.ok), undefined, undefined, notifyFxReady);
const arrivals: number[] = [];
let latency = 0; // 再生器の時刻と、作業場所に音が届く時刻のずれ（測って直す）

/** 音の場所が、CORS で読めるか。サーバーなら、確かめ終わるまで null */
export function corsCapable(src: string): boolean | null {
  if (!src || src.startsWith("blob:") || LOCAL_FILE.test(src)) return true;
  try {
    if (new URL(src, location.href).origin === location.origin) return true;
  } catch {
    return false;
  }
  const server = SERVER_AUDIO.exec(src)?.[1];
  if (!server) return false;
  return probe.status(server);
}

/** 再生器に音を読み込ませる直前に呼ぶ。CORS で読める場所なら、CORS で読む */
export function prepareSource(deck: HTMLAudioElement, src: string): void {
  const capable = decks.includes(deck) && (SERVER_AUDIO.test(src) || LOCAL_FILE.test(src));
  deck.crossOrigin = capable ? "anonymous" : null;
}

/** 音を読み込む前に、DJ の技専用の再生器へ渡せるかを決める。CORS の確認中は通常再生する。 */
export function canUseFxSource(src: string): boolean {
  return wanted && !unavailable && typeof AudioContext !== "undefined" && corsCapable(src) === true;
}

/** 音声処理用の再生器を登録する */
export function registerDecks(first: HTMLAudioElement, second: HTMLAudioElement): void {
  if (decks.includes(first) && decks.includes(second)) return;
  if (graph) {
    void graph.context.close().catch(() => {});
    graph = null;
  }
  decks = [first, second];
  unavailable = false;
  const pair = decks;
  for (const deck of pair) {
    deck.addEventListener("loadstart", () => {
      const src = deck.getAttribute("src") ?? "";
      const crossOrigin = deck.crossOrigin === "anonymous";
      corsLoad.set(deck, crossOrigin || (corsCapable(src) === true && !SERVER_AUDIO.test(src) && !LOCAL_FILE.test(src)));
      void route();
    });
    // 作業場所が止まっていたら、再生のたびに動かし直す（OS の音の都合で止まることがある）
    deck.addEventListener("play", () => {
      if (decks !== pair) return;
      if (graph && graph.context.state !== "running") resumeGraph(pair, graph.context);
      void route();
    });
  }
  void route();
}

/** Dpgk-Remix またはイコライザーを使うとき、通せる状態になったらつなぐ */
export function wantFx(on: boolean, remix: boolean): void {
  wanted = on;
  remixWanted = remix;
  if (on) {
    // 曲を読み込む前に、接続先のサーバーを確かめておく（確かめ終わる前に読み込んだ 1 曲目は、CORS で読めず、技の対象から外れてしまうため）
    const base = loadBaseUrl().trim().replace(/\/+$/, "");
    if (/^https?:\/\//.test(base)) probe.status(base);
    for (const deck of decks) corsCapable(deck.getAttribute("src") ?? "");
    void route();
    if (graph?.context.state === "running") notifyFxReady();
    else if (graph) resumeGraph(decks, graph.context);
  }
}

// 2 つの再生器を作業場所に通す。通してよい条件がそろうまでは、何もしない
async function route(): Promise<void> {
  if (graph) { void prepareRemix(graph); return; }
  if (building || unavailable || !wanted || decks.length !== 2 || typeof AudioContext === "undefined") return;
  // どちらの再生器も、空か、CORS で読んだ音を持っていること
  const pair = decks;
  const sourcesReady = () => pair.every((deck) => !deck.getAttribute("src") || corsLoad.get(deck) === true);
  if (!sourcesReady()) return;
  building = true;
  let context: AudioContext | undefined;
  let connected = false;
  try {
    const fxContext = new AudioContext({ latencyHint: "playback" });
    context = fxContext;
    // 再生の操作の直後（ここに来るのと同じ流れ）に動かし始める。部品の読み込みを待ってからだと、操作のきっかけが切れることがある
    const resumed = context.state === "running" ? Promise.resolve() : context.resume().catch(() => {});
    // 選んでいる出力先（スピーカー・USB オーディオなど）に、作業場所の音も出す
    await attachAudioContext(fxContext);
    // 操作のきっかけが無いと、動かす（resume）の返事がずっと来ないことがある。少し待って、だめなら次の再生のときにやり直す
    if (context.state !== "running") await Promise.race([resumed, wait(RESUME_WAIT_MS)]);
    // 動いていない作業場所に通すと、音が出なくなる。動かせなければ、通さず次の機会に
    if (context.state !== "running" || unavailable || !wanted || decks !== pair || !sourcesReady()) return;
    // EQ は標準の音声ノードだけで動かす。Remix の準備を待たずに通常再生できる。
    const output = fxContext.createGain();
    const eq = createEqualizer(fxContext, output);
    eq.update(equalizer, true);
    const gains = pair.map((deck) => {
      const gain = fxContext.createGain();
      gain.gain.value = levels.get(deck) ?? deck.volume;
      gain.connect(output);
      return gain;
    });
    const sources = pair.map((deck, index) => {
      const source = fxContext.createMediaElementSource(deck);
      connected = true;
      source.connect(gains[index]);
      deck.volume = 1;
      return source;
    });
    const analyser = fxContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.3;
    eq.output.connect(analyser);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const active: Graph = { context: fxContext, output, sources, gains, node: null, loadingRemix: false, equalizer: eq, analyser, spectrum };
    graph = active;
    fxContext.addEventListener("statechange", () => {
      if (graph?.context === fxContext && fxContext.state !== "running" && pair.some((deck) => !deck.paused)) {
        resumeGraph(pair, fxContext);
      }
    });
    notifyFxReady();
    void prepareRemix(active);
  } catch {
    // 接続の途中で失敗した再生器は、直接出力には戻せない。
    if (connected && context) disableGraph(pair, context);
  } finally {
    if (context && graph?.context !== context) void context.close().catch(() => {});
    building = false;
  }
}

// Remix を使うときだけ処理部品を読み込む。読み込めなければ、音が流れる基本の経路を保つ。
async function prepareRemix(active: Graph): Promise<void> {
  if (!remixWanted || active.node || active.loadingRemix || typeof AudioWorkletNode === "undefined") return;
  active.loadingRemix = true;
  try {
    await active.context.audioWorklet.addModule(workletUrl);
    if (graph !== active || !remixWanted) return;
    const node = new AudioWorkletNode(active.context, "mujica-djfx", { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] });
    node.port.onmessage = (event: MessageEvent<FxReport>) => noteReport(event.data);
    node.connect(active.output);
    active.sources.forEach((source, index) => {
      node.port.postMessage({ type: "volume", deck: index, value: active.gains[index].gain.value } satisfies FxCommand);
      source.connect(node, 0, index);
    });
    active.sources.forEach((source, index) => source.disconnect(active.gains[index]));
    active.node = node;
    node.addEventListener("processorerror", () => {
      if (graph === active) disableGraph(decks, active.context);
    });
  } catch {
    // Remix を読み込めないときも、通常のつなぎ方とイコライザーは使える。
  } finally {
    active.loadingRemix = false;
  }
}

// 再生中の作業場所が停止したら、再開の結果を待つ。答えが返らない場合も
// 再生器だけが進み続けるため、通常再生に引き継ぐまでの上限を設ける。
function resumeGraph(pair: HTMLAudioElement[], context: AudioContext): void {
  if (context.state === "closed") { disableGraph(pair, context); return; }
  const resume = context.resume().catch(() => {});
  void Promise.race([resume, wait(RESUME_WAIT_MS)]).then(() => {
    if (graph?.context === context && context.state !== "running") disableGraph(pair, context);
  });
}

function send(command: FxCommand): void {
  graph?.node?.port.postMessage(command);
}

// 次の曲が届いた遅れを集めて、切り替えの瞬間の時刻を直す
function noteReport(report: FxReport): void {
  if (report.type !== "arrival") return;
  arrivals.unshift(latency + report.late);
  arrivals.length = Math.min(arrivals.length, 5);
  const sorted = [...arrivals].sort((a, b) => a - b);
  latency = Math.max(0, Math.min(MAX_LATENCY, sorted[Math.floor(sorted.length / 2)]));
}

/** 実際に出ている音（技・イコライザーを通したあと）の周波数ごとの強さ。playing の中に作業場所を通さない再生器があれば null */
export function readOutputSpectrum(playing: HTMLAudioElement[]): { db: Float32Array; sampleRate: number } | null {
  if (!graph || graph.context.state !== "running" || playing.some((deck) => !decks.includes(deck))) return null;
  graph.analyser.getFloatFrequencyData(graph.spectrum);
  return { db: graph.spectrum, sampleRate: graph.context.sampleRate };
}

/** DJ の技を掛けられる状態か */
export function fxReady(from: HTMLAudioElement, to: HTMLAudioElement): boolean {
  return !!graph?.node && graph.context.state === "running" && decks.includes(from) && decks.includes(to);
}

/** 再生器の音量を決める。作業場所に通していれば作業場所で、そうでなければ再生器で掛ける */
export function setDeckVolume(deck: HTMLAudioElement, value: number): void {
  levels.set(deck, value);
  const index = decks.indexOf(deck);
  if (graph && index >= 0) {
    graph.gains[index].gain.value = value;
    send({ type: "volume", deck: index, value });
  } else deck.volume = value;
}

/** 再生器の今の音量（作業場所に通していても、決めた値を返す） */
export function deckLevel(deck: HTMLAudioElement): number {
  return graph && decks.includes(deck) ? levels.get(deck) ?? 0 : deck.volume;
}

/** 技を始める。switchIn は、今から切り替えの瞬間までの秒 */
export function startFx(timeline: FxTimeline, from: HTMLAudioElement, to: HTMLAudioElement, switchIn: number): boolean {
  const f = decks.indexOf(from);
  const t = decks.indexOf(to);
  if (!graph || graph.context.state !== "running" || f < 0 || t < 0 || f === t) return false;
  const { context } = graph;
  const switchFrame = Math.round((context.currentTime + switchIn + latency) * context.sampleRate);
  send({ type: "start", timeline, from: f, to: t, switchFrame });
  return true;
}

/** 技を途中でやめる（一時停止・シーク・曲の選び直し） */
export function cancelFx(): void {
  send({ type: "cancel" });
}
