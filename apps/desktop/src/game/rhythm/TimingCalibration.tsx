// 調整用の音を Web Audio の時計で鳴らし、12 回のタップのずれから中央値を求める。
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { BackIcon } from "../../icons";
import { attachAudioContext } from "../../player/audioOutput";
import { audioEventTime } from "./prepare";

const INTERVAL = 0.6;
const COUNT = 12;
const LIMIT = 500;
const clampOffset = (ms: number) => Math.max(-LIMIT, Math.min(LIMIT, Math.round(ms / 5) * 5));

type Calibration = {
  context: AudioContext;
  origin: number;
  nextBeat: number;
  samples: Map<number, number>;
};

export function TimingCalibration({ initial, volume, onBack, onSave }: {
  initial: number; volume: number; onBack: () => void; onSave: (ms: number) => void;
}) {
  const { t } = useI18n();
  const [offset, setOffset] = useState(initial);
  const [count, setCount] = useState(0);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Calibration | null>(null);
  const pad = useRef<HTMLButtonElement>(null);

  function stop() {
    const current = session.current;
    session.current = null;
    if (current) void current.context.close().catch(() => {});
  }
  useEffect(() => {
    function interrupt() {
      stop();
      setActive(false);
      setCount(0);
    }
    function visibility() { if (document.hidden) interrupt(); }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("mujica-rhythm-pause", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("mujica-rhythm-pause", interrupt);
      stop();
    };
  }, []);

  // 音を2拍先まで予約する。描画やクリックの処理が遅れても音の間隔は変わらない。
  function schedule(current: Calibration) {
    if (session.current !== current) return;
    const { context, origin } = current;
    const next = Math.max(current.nextBeat, Math.ceil((context.currentTime + 0.06 - origin) / INTERVAL));
    current.nextBeat = next + 1;
    const at = origin + next * INTERVAL;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume * 0.24, at + 0.008);
    gain.gain.linearRampToValueAtTime(0, at + 0.065);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
      schedule(current);
    };
    oscillator.start(at);
    oscillator.stop(at + 0.07);
  }

  async function start() {
    stop();
    setError(null);
    setCount(0);
    setActive(true);
    let current: Calibration | undefined;
    try {
      const context = new AudioContext({ latencyHint: "interactive" });
      current = { context, origin: Infinity, nextBeat: 0, samples: new Map<number, number>() };
      session.current = current;
      // ユーザーが押したときに再生を許可してから、選択中の出力先へ音を出す。
      await Promise.all([context.resume(), attachAudioContext(context)]);
      if (session.current !== current) return;
      current.origin = context.currentTime + INTERVAL;
      schedule(current);
      schedule(current);
      pad.current?.focus();
    } catch (reason) {
      if (current && session.current !== current) return;
      stop();
      setActive(false);
      setError(String(reason));
    }
  }

  function tap(event: Event) {
    const current = session.current;
    if (!current || !Number.isFinite(current.origin) || current.context.state !== "running") return;
    const elapsed = audioEventTime(current.context, event) - current.origin;
    const beat = Math.round(elapsed / INTERVAL);
    if (beat < 0 || beat >= current.nextBeat || current.samples.has(beat)) return;
    const value = (elapsed - beat * INTERVAL) * 1000;
    current.samples.set(beat, value);
    setCount(current.samples.size);
    if (current.samples.size === COUNT) {
      const sorted = [...current.samples.values()].sort((a, b) => a - b);
      setOffset(clampOffset((sorted[COUNT / 2 - 1] + sorted[COUNT / 2]) / 2));
      stop();
      setActive(false);
    }
  }

  function adjust(delta: number) {
    stop();
    setActive(false);
    setOffset((value) => clampOffset(value + delta));
  }

  return <section className="game-section rhythm-calibration">
    <header className="game-section-head">
      <button className="game-back" type="button" onClick={onBack} aria-label={t("rhythm.back")}><BackIcon /></button>
      <h2>{t("rhythm.calibration")}</h2>
    </header>
    <p>{t("rhythm.calibratePrompt")}</p>
    <button ref={pad} type="button" className="rhythm-calibration-pad" disabled={!active}
      onPointerDown={(event) => { if (event.button === 0) tap(event.nativeEvent); }}
      onKeyDown={(event) => {
        if (!event.repeat && (event.key === " " || event.key === "Enter")) {
          event.preventDefault(); event.stopPropagation(); tap(event.nativeEvent);
        }
      }}>
      <strong>{t("rhythm.calibrateCount", { count: COUNT - count })}</strong>
      <progress value={count} max={COUNT} aria-label={t("rhythm.calibration")} />
    </button>
    {error && <p role="alert" className="game-notice">{t("rhythm.loadError", { error })}</p>}
    <button className="btn" type="button" onClick={() => void start()}>{t(active || count ? "rhythm.reset" : "rhythm.calibrateStart")}</button>
    <div className="rhythm-adjustment">
      <button type="button" className="btn" onClick={() => adjust(-5)} disabled={offset <= -LIMIT}>−5 ms</button>
      <output aria-live="polite">{t("rhythm.calibrationValue", { ms: offset })}</output>
      <button type="button" className="btn" onClick={() => adjust(5)} disabled={offset >= LIMIT}>+5 ms</button>
    </div>
    <button type="button" className="btn primary" disabled={active} onClick={() => onSave(offset)}>{t("rhythm.save")}</button>
  </section>;
}
