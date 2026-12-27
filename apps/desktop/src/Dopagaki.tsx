import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, RefObject } from "react";
import { cachedProfile, loadAudioProfile, profileRetryAt, profileSettled, type AudioProfile } from "./player/audioProfile";
import { usePlayer } from "./player/PlayerContext";
import { readOutputSpectrum } from "./player/djfxGraph";
import { addSpectrumAt, liveBands, SPECTRUM_BANDS } from "./player/spectrum";
import { publishDopaFrame, silentFrame } from "./dopagakiBus";
import { effectSource } from "./library/savingStream";
import { mixPressKind, normalizeIntensity, pressKindOf, DEFAULT_DOPAGAKI_INTENSITY, MAX_DOPAGAKI_INTENSITY, MIN_DOPAGAKI_INTENSITY } from "./dopagakiSpace";
import "./Dopagaki.css";
import { burstDopaGlitter, lastDopaNav } from "./dopagakiBus";
import { deckLevel } from "./player/djfxGraph";
import { appHidden, watchAppVisibility } from "./appVisibility";
import { REDUCED_MOTION_QUERY, reducedMotion } from "./device";

const KEY = "mujica.dopagaki";
const LEVEL_TARGETS = ".dopa-layer, .player, .now"; // 音の強さ（--dopa-energy・--dopa-bass）で光る要素を含む、小さな範囲
const CHARGE_SECONDS = 0.7; // 盛り上がりの入りの、この秒数前から溜める
// オフにしたときに、フェードして消す要素（光だけ。本文と操作部品は読みやすいまま残す）。消え終えてから描画を外す
const EXIT_TARGETS = ".app :is(.dopa-space, .dopa-drifters, .dopa-dim, .dopa-veil, .dopa-layer, .dopa-pointer-trail, .dopa-spectrum)";
const EXIT_MS = 320;
export { MAX_DOPAGAKI_INTENSITY, MIN_DOPAGAKI_INTENSITY };

type DopagakiPreferences = { enabled: boolean; intensity: number };
const listeners = new Set<() => void>();

function loadPreferences(): DopagakiPreferences {
  const fallback = { enabled: false, intensity: DEFAULT_DOPAGAKI_INTENSITY };
  try {
    const saved = localStorage.getItem(KEY);
    // 以前の3段階は近い強さに引き継ぐ。
    if (saved === "normal") return { enabled: true, intensity: 35 };
    if (saved === "extra") return { enabled: true, intensity: 100 };
    const parsed = JSON.parse(saved ?? "null") as Partial<DopagakiPreferences> | null;
    if (typeof parsed?.enabled === "boolean" && typeof parsed.intensity === "number") {
      return { enabled: parsed.enabled, intensity: normalizeIntensity(parsed.intensity) };
    }
  } catch {
    // 保存値が読めなければ、初回と同じ設定で開く。
  }
  return fallback;
}

let preferences = loadPreferences();
let exiting: Animation[] | null = null; // フェードして消えている途中の動き
export function saveDopagaki(next: DopagakiPreferences) {
  if (next.enabled) {
    exiting?.forEach((animation) => animation.cancel());
    exiting = null;
  } else if (preferences.enabled && !reducedMotion()) {
    const fades = Array.from(document.querySelectorAll(EXIT_TARGETS), (element) =>
      element.animate({ opacity: 0 }, { duration: EXIT_MS, easing: "ease-out", fill: "forwards" }));
    exiting = fades;
    // すべて消え終えたら描画を外す（オンに戻して取り消したときは、何もしない）
    Promise.all(fades.map((fade) => fade.finished)).then(() => {
      if (exiting !== fades) return;
      exiting = null;
      listeners.forEach((listener) => listener());
    }, () => {});
  }
  preferences = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 保存できなくても現在の画面には反映する。
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDopagaki() {
  return useSyncExternalStore(subscribe, () => preferences);
}

// 見た目を切り替える側は、強さのスライダーを動かすたびに描き直さなくてよい。
export function useDopagakiEnabled() {
  return useSyncExternalStore(subscribe, () => preferences.enabled);
}

export function useDopagakiExiting() {
  return useSyncExternalStore(subscribe, () => exiting !== null);
}

function addEffect(layer: HTMLElement, className: string, styles: Record<string, string> = {}) {
  // 連打やドラッグ中も、残像が増え続けないようにする。
  if (layer.childElementCount >= 84) return;
  const effect = document.createElement("span");
  effect.className = className;
  for (const [name, value] of Object.entries(styles)) effect.style.setProperty(name, value);
  effect.addEventListener("animationend", () => effect.remove(), { once: true });
  layer.append(effect);
}

function atPoint(x: number, y: number) {
  return { left: `${x}px`, top: `${y}px` };
}

function windowVisible() {
  // フォーカスを失っただけでは止めず、アプリ自体が隠れた時（最小化・ほかの仮想デスクトップを含む）だけ休止する。
  return !appHidden();
}

// OS の「視差効果を減らす」がオンかどうか（切り替えにも追従する）
function useReducedMotion() {
  const [reduced, setReduced] = useState(() => reducedMotion());
  useEffect(() => {
    const media = window.matchMedia(REDUCED_MOTION_QUERY);
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

// 演出を出してよいか（オンで、視差効果を減らす設定でない）
export function useDopagakiActive() {
  const enabled = useDopagakiEnabled();
  const exiting = useDopagakiExiting();
  const reduced = useReducedMotion();
  return (enabled || exiting) && !reduced;
}

// 曲のつなぎ方を選んだときの縁の光（Dopagaki.css）。クラスと、その動きの名前
const MIX_RIMS = ["dopa-mixing", "dopa-unmixing", "dopa-remixing"];
const MIX_RIM_ANIMATIONS = new Set(["dopa-fader", "dopa-mix-settle", "dopa-remix-edge"]);

// arrived：今のページへ、画面を指で送り出して来たか（中身はもう見えていたので、入ってくる動きを付けない）
export function DopagakiEffects({ page, nowOpen, arrived }: { page: object; nowOpen: boolean; arrived: RefObject<boolean> }) {
  const { intensity } = useDopagaki();
  const { current, isPlaying } = usePlayer();
  const layerRef = useRef<HTMLDivElement>(null);
  const strength = useRef(intensity / 100);
  strength.current = intensity / 100;
  const active = useDopagakiActive();
  const trackId = current?.id;
  const previous = useRef({ page, nowOpen, trackId });

  useEffect(() => {
    const layer = layerRef.current;
    if (!active || !layer) return;
    const effects = layer;
    // 縁の光は、CSS の動き（::after）が終わったら外す
    const rimSurfaces = new Set<HTMLElement>();
    function celebrateMix(option: HTMLElement, surface: HTMLElement) {
      const kind = mixPressKind(option.getAttribute("data-mix"));
      if (!kind || !windowVisible()) return;
      burstDopaGlitter({ kind: "press", press: kind, row: surface });
      const rim = kind === "mix-off" ? "dopa-unmixing" : kind === "automix" ? "dopa-mixing" : "dopa-remixing";
      if (surface.classList.contains(rim)) {
        // 同じつなぎ方を続けて選んだときは、光を最初からやり直す
        for (const animation of surface.getAnimations({ subtree: true })) {
          if (animation instanceof CSSAnimation && MIX_RIM_ANIMATIONS.has(animation.animationName)) animation.currentTime = 0;
        }
        return;
      }
      surface.classList.remove(...MIX_RIMS);
      surface.classList.add(rim);
      rimSurfaces.add(surface);
    }
    const rimEnded = (event: AnimationEvent) => {
      if (!MIX_RIM_ANIMATIONS.has(event.animationName) || !(event.target instanceof HTMLElement)) return;
      event.target.classList.remove(...MIX_RIMS);
      rimSurfaces.delete(event.target);
    };
    document.addEventListener("animationend", rimEnded);
    document.addEventListener("animationcancel", rimEnded);

    // ラジオの change を拾うと、ラベルのクリックでも矢印キーでも一度だけ光る。
    function change(event: Event) {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "radio" || !input.checked) return;
      const option = input.closest<HTMLElement>('label[data-dopa="automix"][data-mix]');
      const surface = input.nextElementSibling;
      if (option && surface instanceof HTMLElement) celebrateMix(option, surface);
    }

    function click(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const mixer = target?.closest<HTMLElement>('[data-dopa="automix"][data-mix]');
      if (mixer) {
        if (mixer instanceof HTMLButtonElement && !mixer.disabled && mixer.getAttribute("aria-pressed") !== "true") {
          celebrateMix(mixer, mixer);
        }
        return;
      }
      const button = target?.closest("button, a, [role=button], [role=menuitem], [role=tab]");
      if (!button || button.matches(':disabled, [aria-disabled="true"]') || !windowVisible()) return;
      const box = button.getBoundingClientRect();
      const x = event.detail === 0 ? box.left + box.width / 2 : event.clientX;
      const y = event.detail === 0 ? box.top + box.height / 2 : event.clientY;
      const point = atPoint(x, y);
      const power = strength.current;
      if (event.detail === 0) bounce(button); // キーボードで押したときも、沈んで戻る
      // 再生・曲送り・シャッフル・リピート・削除は、それぞれの形で光る（描くのは DopagakiTrail）
      const kind = pressKindOf(button.getAttribute("data-dopa"));
      if (kind !== "default") {
        // シャッフル・曲の評価は、オンとオフで形を変える。ここは切り替わる前に呼ばれるので、押された状態ならオフになる
        // （メニューの項目は aria-checked で、押された状態を持つ）
        const toggled = button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-checked") === "true";
        const press = toggled && kind === "shuffle" ? "shuffle-off"
          : toggled && kind === "like" ? "like-off"
            : toggled && kind === "dislike" ? "dislike-off"
              : toggled && kind === "star" ? "star-off"
                : toggled && kind === "rating" ? "rating-off" : kind;
        burstDopaGlitter({ kind: "press", press, x, y, row: button, stars: Number(button.getAttribute("data-stars")) || undefined });
        return;
      }
      addEffect(effects, "dopa-ring", point);
      addEffect(effects, "dopa-ring dopa-ring-echo", point);
      const rays = 3 + Math.round(power * 8);
      for (let i = 0; i < rays; i += 1) {
        const angle = (i + Math.random() * 0.65) / rays * 2 * Math.PI;
        const distance = (16 + 68 * power) * (0.65 + Math.random() * 0.4);
        addEffect(effects, "dopa-spark", {
          ...point,
          "--dx": `${Math.cos(angle) * distance}px`,
          "--dy": `${Math.sin(angle) * distance}px`,
          "--angle": `${angle}rad`,
          "--ray-color": `var(--fx-${i % 3 + 1})`,
        });
      }
    }
    // 押した瞬間に沈み、離すと弾んで戻る。大きいボタンほど沈みを浅くする（transform は使わず scale で、元の位置合わせを崩さない）
    const sinking = new WeakMap<Element, Animation>();
    function depthOf(button: Element) {
      const box = button.getBoundingClientRect();
      // 小さいボタンは 8%（100 以上は 12%）まで、大きいボタンは 6px ぶんだけ沈む
      return Math.min(0.08 + (strength.current >= 1 ? 0.04 : 0), 6 / Math.max(24, box.width, box.height)) * (0.6 + 0.4 * Math.min(1, strength.current));
    }
    function pressable(target: EventTarget | null) {
      const button = target instanceof Element ? target.closest("button, a, [role=button], [role=menuitem], [role=tab]") : null;
      return button && !button.matches(':disabled, [aria-disabled="true"]') ? button : null;
    }
    function bounce(button: Element) {
      sinking.get(button)?.cancel();
      sinking.delete(button);
      const depth = depthOf(button);
      button.animate(
        [{ scale: `${1 - depth}` }, { scale: `${1 + depth * 0.45}`, offset: 0.45 }, { scale: `${1 - depth * 0.1}`, offset: 0.75 }, { scale: "1" }],
        { duration: 340, easing: "ease-out" },
      );
    }
    function sink(event: PointerEvent) {
      const button = pressable(event.target);
      if (!button || event.button !== 0 || !windowVisible()) return;
      sinking.get(button)?.cancel();
      sinking.set(button, button.animate([{ scale: "1" }, { scale: `${1 - depthOf(button)}` }], { duration: 90, easing: "ease-out", fill: "forwards" }));
      const up = () => {
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
        bounce(button);
      };
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    }
    document.addEventListener("pointerdown", sink, true);
    document.addEventListener("click", click, true);
    document.addEventListener("change", change, true);
    return () => {
      document.removeEventListener("click", click, true);
      document.removeEventListener("change", change, true);
      document.removeEventListener("animationend", rimEnded);
      document.removeEventListener("animationcancel", rimEnded);
      for (const surface of rimSurfaces) surface.classList.remove(...MIX_RIMS);
      document.removeEventListener("pointerdown", sink, true);
    };
  }, [active]);

  useEffect(() => {
    const before = previous.current;
    previous.current = { page, nowOpen, trackId };
    const layer = layerRef.current;
    if (!active || !layer || !windowVisible()) return;
    if (nowOpen && !before.nowOpen) addEffect(layer, "dopa-spotlight");
    else if (trackId && before.trackId !== trackId) addEffect(layer, "dopa-sweep dopa-sweep-track");
    else if (before.page !== page) {
      // 画面の移動：光が進む向きへ走り、新しいページの内容が、その向きからすっと入ってくる
      const direction = lastDopaNav();
      addEffect(layer, direction < 0 ? "dopa-sweep dopa-sweep-back" : "dopa-sweep");
      if (arrived.current) return;
      const power = strength.current;
      const distance = (16 + 28 * Math.min(1, power)) * (power > 1 ? 1.6 : 1);
      document.querySelectorAll<HTMLElement>(".main > :is(.content-head, .content, .content-foot)").forEach((part, i) => {
        part.animate(
          [{ translate: `${direction * distance}px 0`, opacity: 0 }, { translate: "0 0", opacity: 1 }],
          { duration: 280 + i * 50, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
        );
      });
    } else if (before.nowOpen !== nowOpen) addEffect(layer, "dopa-sweep");
  }, [active, page, nowOpen, trackId, arrived]);

  useEffect(() => {
    const layer = layerRef.current;
    const app = layer?.parentElement;
    if (!active || !isPlaying || !layer || !app) return;
    const effects = layer;
    // 音を読み直す場合もオートミックスと同じ計測・待ち行列を使う。
    // 演出から audio の src、音量、出力経路は変更しない。
    const recent = new Map<string, AudioProfile | null>();
    const controller = new AbortController();
    let analyzing = false;
    let frame = 0;
    let sampledAt = 0;
    let written = ""; // 前の回に書いた音の強さ（変わらなければ、書き直さない）
    let lastPulse = -Infinity;
    let bassAverage = 0;
    let previousBass = 0;
    const lastTimes = new WeakMap<HTMLAudioElement, number>(); // 前の回に見た再生位置（盛り上がりの入りを通り過ぎたかを見る）

    const livePeaks = new Float32Array(SPECTRUM_BANDS).fill(-Infinity);

    function render(time: number) {
      // 隠れた合図を取りこぼしても、隠れている間は回し続けない
      if (!windowVisible()) {
        frame = 0;
        clearLevels();
        return;
      }
      frame = window.requestAnimationFrame(render);
      if (time - sampledAt < 42) return;
      sampledAt = time;
      let energy = 0;
      let bass = 0;
      const frameData = silentFrame(time);
      let volumes = 0;
      const playing: HTMLAudioElement[] = [];
      for (const deck of document.querySelectorAll<HTMLAudioElement>("audio[data-player-deck]")) {
        const src = deck.currentSrc;
        if (!src || deck.paused || deck.ended || deck.muted || deckLevel(deck) === 0 || deck.readyState < 2) continue;
        playing.push(deck);
        const source = effectSource(src); // 節約の再生では、計測用の小さい音声
        const profile = cachedProfile(source) ?? recent.get(src);
        if (profile) {
          const { stepSeconds, level, bass: low, spectrum, drive } = profile.motion;
          frameData.drive += drive * deckLevel(deck);
          volumes += deckLevel(deck);
          // 盛り上がりの入り：通り過ぎた瞬間に放ち、近づいている間は溜める（シークで飛び越えたときは数えない）
          const before = lastTimes.get(deck);
          const position = deck.currentTime;
          lastTimes.set(deck, position);
          for (const impact of profile.motion.impacts) {
            const ahead = impact.time - position;
            if (before !== undefined && impact.time > before && ahead <= 0 && position - before < 1) {
              frameData.impact = Math.max(frameData.impact, impact.strength * deckLevel(deck));
            } else if (ahead > 0 && ahead < CHARGE_SECONDS) {
              frameData.charge = Math.max(frameData.charge, (1 - ahead / CHARGE_SECONDS) * impact.strength * deckLevel(deck));
            }
          }
          addSpectrumAt(spectrum, stepSeconds, deck.currentTime, deckLevel(deck), frameData.bands);
          const index = Math.floor(deck.currentTime / stepSeconds);
          energy += (level[index] ?? 0) * deckLevel(deck);
          bass += (low[index] ?? 0) * deckLevel(deck);
        } else if (!recent.has(src) && !analyzing && Number.isFinite(deck.duration) && profileRetryAt(source) <= Date.now()) {
          analyzing = true;
          void loadAudioProfile(source, deck.duration, controller.signal).then((result) => {
            if (controller.signal.aborted) return;
            // 通信の失敗で読めなかったときは覚えない（待ち時間が過ぎたら、この描画ループがもう一度読みにいく）
            if (result === null && !profileSettled(source)) return;
            if (recent.size >= 6) {
              const oldest = recent.keys().next().value;
              if (oldest !== undefined) recent.delete(oldest);
            }
            recent.set(src, result);
          }).finally(() => { analyzing = false; });
        }
      }
      if (volumes > 0) frameData.drive /= volumes; // 曲が重なっているときは、音量の割合で混ぜる
      // 音声の処理を通しているときは、実際の出力を読む（Dpgk-Remix の技やイコライザーも線に出る）
      const output = readOutputSpectrum(playing);
      if (output) liveBands(output.db, output.sampleRate, livePeaks, frameData.bands);
      const power = strength.current;
      writeLevels(Math.min(1, energy * (0.45 + 1.65 * power)), Math.min(1, bass * (0.4 + 1.7 * power)));
      // 低音が直前より立ち上がったときだけ光の輪を出す。連続した強い明滅は避ける（拍と拍は 0.39 秒以上あける）。
      // 感度は強さに合わせる：強くするほど、ちょっとした「ズンッ」でも拍として拾う
      // （強さ 35 で、低音 0.1・平均の 1.25 倍・立ち上がり 0.045。100 で 0.05・1.1 倍・0.02）
      const sense = Math.min(1, Math.max(0, (power - 0.35) / 0.65)); // 強さ 35〜100 を 0〜1 に（限界突破は 1 のまま）
      const floor = 0.1 - 0.05 * sense;
      const above = 1.25 - 0.15 * sense;
      const rise = 0.045 - 0.025 * sense;
      if (bass > floor && bass > bassAverage * above &&
          bass - previousBass > rise && time - lastPulse >= 390) {
        lastPulse = time;
        frameData.beat = true;
        frameData.kick = Math.min(1, (bass - previousBass) / 0.3);
        addEffect(effects, "dopa-bass-wave");
      }
      publishDopaFrame(frameData);
      bassAverage += (bass - bassAverage) * 0.14;
      previousBass = bass;
    }
    // 音の強さは、光らせる要素にだけ書く。CSS の変数は子へ受け継がれるので、アプリ全体に書くと、
    // 書くたびに全部の要素（曲の一覧では 1 万個を超える）の見た目を計算し直すことになり、再生中ずっと重くなる
    function writeLevels(energy: number, bass: number) {
      const next = `${Math.round(energy * 50) / 50}|${Math.round(bass * 50) / 50}`;
      if (next === written) return;
      written = next;
      const [e, b] = next.split("|");
      for (const el of document.querySelectorAll<HTMLElement>(LEVEL_TARGETS)) {
        el.style.setProperty("--dopa-energy", e);
        el.style.setProperty("--dopa-bass", b);
      }
    }
    function clearLevels() {
      written = "";
      for (const el of document.querySelectorAll<HTMLElement>(LEVEL_TARGETS)) {
        el.style.removeProperty("--dopa-energy");
        el.style.removeProperty("--dopa-bass");
      }
      publishDopaFrame({ ...silentFrame(performance.now()), stopped: true });
    }
    function syncVisibility() {
      window.cancelAnimationFrame(frame);
      if (windowVisible()) frame = window.requestAnimationFrame(render);
      else clearLevels();
    }
    const stopWatching = watchAppVisibility(syncVisibility);
    window.addEventListener("focus", syncVisibility);
    window.addEventListener("blur", syncVisibility);
    syncVisibility();
    return () => {
      controller.abort();
      window.cancelAnimationFrame(frame);
      stopWatching();
      window.removeEventListener("focus", syncVisibility);
      window.removeEventListener("blur", syncVisibility);
      clearLevels();
    };
  }, [active, isPlaying]);

  if (!active) return null;
  return (
    <div className="dopa-layer" data-dopa-strength={intensity} ref={layerRef}
      style={{ "--dopa-strength": intensity / 100 } as CSSProperties} aria-hidden="true">
      <div className="dopa-ambient" />
      <div className="dopa-floor" />
    </div>
  );
}
