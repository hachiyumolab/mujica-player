// 音声の時計を基準に、判定と描画を進める全画面のプレイ画面。
import { TOUCH } from "../../device";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { coverApp } from "../../appVisibility";
import { useI18n } from "../../i18n";
import { PauseIcon } from "../../icons";
import { reducedMotion } from "../../device";
import { pushEscape } from "../../escapeStack";
import type { AudioProfile } from "../../player/audioProfile";
import { readStoredProfile, serverAudioOf } from "../../player/profileStore";
import { setBackGuard, RIZM } from "../gamePage";
import { createRenderer } from "./draw";
import { createPlay, laneAt, PRESS, RELAY_REACH, type Hit } from "./judge";
import { audioEventTime, LEAD, loadArt, readAudio, type Chart, type Level } from "./prepare";
import type { RhythmResult } from "./RhythmGame";

type Props = {
  context: AudioContext; chart: Chart; level: Level; source: string; art: string | null;
  volume: number; speed: number; offset: number;
  onComplete: (result: RhythmResult) => void; onDone: () => void; onQuit: () => void; onRestart: () => void;
};
type Phase = "loading" | "countdown" | "playing" | "paused" | "celebrating" | "error";
const CELEBRATION_MS = 1600;
// パソコンで叩くキー。左のレーンから順に
export const KEYS = ["KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL"];

export function RhythmSession(props: Props) {
  const { context, chart, level, source, art, speed, offset } = props;
  const { t } = useI18n();
  const latest = useRef(props);
  latest.current = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const commands = useRef({ pause: () => {}, resume: () => {} });
  const [phase, setPhase] = useState<Phase>("loading");
  const [percent, setPercent] = useState<number | null>(0);
  const [countdown, setCountdown] = useState(3);
  const [error, setError] = useState("");

  useEffect(() => {
    const canvas = canvasRef.current!;
    const area = areaRef.current!;
    const controller = new AbortController();
    const { signal } = controller;
    const play = createPlay(chart[level]);
    const pointers = new Map<number, number>();
    const oldGamePlay = document.documentElement.dataset.gamePlay;
    document.documentElement.dataset.gamePlay = "1";
    coverApp(true);
    const oldSession = navigator.mediaSession?.metadata;
    if (navigator.mediaSession && typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({ title: RIZM });
    }

    let renderer: ReturnType<typeof createRenderer> | null = null;
    let buffer: AudioBuffer | null = null;
    let node: AudioBufferSourceNode | null = null;
    let gain: GainNode | null = null;
    let raf = 0;
    let currentPhase: Phase = "loading";
    let startAt = 0, startOffset = 0, pausedAt = 0, judgedUntil = 0, lastJudged = 0;
    let interrupted = false;
    let lastCountdown = -1;
    let finished = false;
    let celebration: { start: number; allPerfect: boolean } | null = null;
    const calm = reducedMotion();
    // 背景の演出に使う、音の強さとサビの位置（サーバーの測定結果）。読めなくても、拍だけで動く
    let motion: AudioProfile["motion"] | null = null;
    const server = calm ? null : serverAudioOf(source);
    if (server) void readStoredProfile(server, signal).then((profile) => { motion = profile?.motion ?? null; }).catch(() => {});
    // 正の調整値は、聞こえた音が遅い分だけ入力時刻を戻す。
    const clock = (at = context.currentTime) => startOffset + at - startAt;
    const calibratedClock = (at = context.currentTime) => clock(at) - offset / 1000;
    const inputClock = (event: Event) => calibratedClock(audioEventTime(context, event));
    const lead = LEAD[level] / speed;
    const change = (next: Phase) => { currentPhase = next; setPhase(next); };
    const show = (hits: Hit[], time: number) => hits.forEach((hit) => renderer?.effect(hit, time));
    const fail = (reason: unknown) => {
      if (!signal.aborted) {
        if (celebration) { done(); return; }
        cancelAnimationFrame(raf);
        stop();
        setError(String(reason));
        change("error");
      }
    };
    const stop = () => {
      if (node) {
        node.onended = null;
        try { node.stop(); } catch { /* すでに止まっている */ }
        node.disconnect();
        node = null;
      }
      gain?.disconnect();
      gain = null;
    };

    function done() {
      if (finished || signal.aborted) return;
      finished = true;
      cancelAnimationFrame(raf);
      stop();
      latest.current.onDone();
    }

    function finish() {
      stop();
      pointers.clear();
      play.tick(Infinity, pointers);
      const result = play.result();
      // 完走した時点で記録する。演出中にアプリを閉じても、遊んだ記録は残る。
      latest.current.onComplete(result);
      if (!result.fullCombo || calm || document.hidden) { done(); return; }
      celebration = { start: performance.now(), allPerfect: result.allPerfect };
      change("celebrating");
      raf = requestAnimationFrame(draw);
    }

    function advance(time: number) {
      if (time < judgedUntil) return;
      lastJudged = Math.max(lastJudged, time);
      show(play.tick(time, pointers), calibratedClock());
    }

    function draw() {
      if (signal.aborted || !renderer || !buffer || finished || currentPhase === "error") return;
      try {
        if (celebration) {
          const progress = (performance.now() - celebration.start) / CELEBRATION_MS;
          if (progress >= 1) { done(); return; }
          renderer.celebrate(celebration.allPerfect, progress);
          raf = requestAnimationFrame(draw);
          return;
        }
        const elapsed = currentPhase === "paused" ? pausedAt : clock();
        // 聞こえる音と同じ時刻で、判定ラインとノーツを合わせる。
        const now = elapsed - offset / 1000;
        if (currentPhase === "countdown") {
          const seconds = Math.ceil(startAt - context.currentTime);
          if (seconds > 0 && seconds !== lastCountdown) { lastCountdown = seconds; setCountdown(seconds); }
          if (seconds <= 0) change("playing");
        }
        if (currentPhase === "playing") {
          advance(now);
          // 長さぎりぎりのノーツにも、離すための判定時間を残す。
          if (elapsed >= buffer.duration + 0.3 + Math.max(0, offset / 1000)) {
            finish();
            return;
          }
        }
        if (gain) gain.gain.value = latest.current.volume;
        const score = play.result().score;
        renderer.draw({ now, notes: play.state.notes, lead, bpm: chart.bpm, offset: chart.offset, meter: chart.meter, motion,
          score, combo: play.state.combo, progress: now / buffer.duration });
        if (currentPhase !== "paused") raf = requestAnimationFrame(draw);
      } catch (reason) { fail(reason); }
    }

    function begin(at: number) {
      if (!buffer || signal.aborted) return;
      stop();
      cancelAnimationFrame(raf);
      startOffset = Math.max(0, Math.min(at, buffer.duration));
      startAt = context.currentTime + 3;
      node = context.createBufferSource();
      node.buffer = buffer;
      gain = context.createGain();
      gain.gain.value = latest.current.volume;
      node.connect(gain).connect(context.destination);
      node.start(startAt, startOffset);
      lastCountdown = 3;
      renderer?.reset(play.state.combo);
      setCountdown(3);
      change("countdown");
      raf = requestAnimationFrame(draw);
    }

    function pause() {
      if (currentPhase === "celebrating") { done(); return; }
      if (currentPhase === "loading") {
        interrupted = true;
        return;
      }
      if (currentPhase !== "countdown" && currentPhase !== "playing") return;
      if (currentPhase === "playing") advance(calibratedClock());
      // 巻き戻し中に再び中断しても、判定済みの境界は戻さない。
      pausedAt = Math.max(pausedAt, clock(), 0);
      judgedUntil = lastJudged;
      stop();
      cancelAnimationFrame(raf);
      pointers.clear();
      for (const note of play.state.notes) note.pointer = null;
      change("paused");
      draw();
    }

    function resume() {
      if (currentPhase !== "paused" || document.hidden) return;
      void context.resume().then(() => {
        if (!signal.aborted && currentPhase === "paused" && !document.hidden) begin(pausedAt - 2);
      }).catch(fail);
    }

    commands.current = { pause, resume };
    const back = () => {
      if (currentPhase === "loading" || currentPhase === "error") latest.current.onQuit();
      else pause();
      return true;
    };
    setBackGuard(back);
    const removeEscape = pushEscape(back, false);

    function resize() {
      if (!renderer) return false;
      try {
        renderer.resize(area.clientWidth, area.clientHeight);
        if (currentPhase === "paused") draw();
        return true;
      } catch (reason) {
        fail(reason);
        return false;
      }
    }
    const observer = new ResizeObserver(resize);
    observer.observe(area);

    function point(event: PointerEvent) {
      const rect = area.getBoundingClientRect();
      const rotated = area.clientWidth > area.clientHeight && rect.height > rect.width;
      return rotated
        ? { x: event.clientY - rect.top, y: rect.right - event.clientX }
        : { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    // 再開時に押していたロング・スライドは、巻き戻した間に押し直せる。
    function press(event: Event, x: number, id: number) {
      if (currentPhase !== "playing" || pointers.has(id)) return;
      pointers.set(id, x);
      const time = inputClock(event);
      if (time >= judgedUntil) {
        advance(time);
        const hits = play.press(time, x, id);
        show(hits, calibratedClock());
        if (hits.length > 0) return;
      }
      const held = play.state.notes.find((note) => note.k !== "tap" && !note.broken && note.next > 0 &&
        note.next < note.pts.length && note.pointer === null && time >= note.pts[0][0] - PRESS[2] &&
        Math.abs(x - (laneAt(note.pts, time) + 0.5)) <= RELAY_REACH);
      if (held) held.pointer = id;
      else if (id < 0) play.moveKey(time, Math.floor(x), id);
    }
    function release(event: Event, x: number, id: number) {
      if (!pointers.has(id)) return;
      const time = inputClock(event);
      if (currentPhase === "playing" && time >= judgedUntil) {
        pointers.set(id, x);
        advance(time);
        show(play.release(time, x, id), calibratedClock());
      } else {
        for (const note of play.state.notes) if (note.pointer === id) note.pointer = null;
      }
      pointers.delete(id);
    }
    function down(event: PointerEvent) {
      const p = point(event);
      if (!renderer || p.y < area.clientHeight / 2 || event.button !== 0 || currentPhase !== "playing") return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      press(event, renderer.laneX(p.x), event.pointerId);
    }
    function move(event: PointerEvent) {
      if (renderer && pointers.has(event.pointerId)) {
        advance(inputClock(event));
        pointers.set(event.pointerId, renderer.laneX(point(event).x));
      }
    }
    function up(event: PointerEvent) {
      if (renderer) release(event, renderer.laneX(point(event).x), event.pointerId);
    }
    function cancel(event: PointerEvent) {
      if (!pointers.has(event.pointerId)) return;
      if (inputClock(event) >= judgedUntil) show(play.cancel(event.pointerId), calibratedClock());
      else for (const note of play.state.notes) if (note.pointer === event.pointerId) note.pointer = null;
      pointers.delete(event.pointerId);
    }
    function keydown(event: KeyboardEvent) {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      const lane = KEYS.indexOf(event.code);
      if (lane < 0) return;
      event.preventDefault();
      if (!event.repeat) press(event, lane + 0.5, -lane - 1);
    }
    function keyup(event: KeyboardEvent) {
      const lane = KEYS.indexOf(event.code);
      if (lane >= 0) { event.preventDefault(); release(event, lane + 0.5, -lane - 1); }
    }
    function visibility() { if (document.hidden) pause(); }
    function contextState() { if (context.state !== "running") pause(); }
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", pause);
    canvas.addEventListener("lostpointercapture", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", pause);
    window.addEventListener("mujica-rhythm-pause", pause);
    document.addEventListener("visibilitychange", visibility);
    context.addEventListener("statechange", contextState);

    void (async () => {
      try {
        let artwork: HTMLImageElement | null = null;
        // ジャケットが遅れても、曲を読み込み終えれば遊び始める。
        const artController = new AbortController();
        const cancelArt = () => artController.abort();
        signal.addEventListener("abort", cancelArt, { once: true });
        void loadArt(art, artController.signal).then((image) => { artwork = image; });
        const audio = await readAudio(context, source, signal, (value) => {
          if (!signal.aborted) setPercent(value);
        });
        signal.removeEventListener("abort", cancelArt);
        artController.abort();
        if (signal.aborted) return;
        buffer = audio;
        try { renderer = createRenderer(canvas, artwork, calm); }
        catch { renderer = createRenderer(canvas, null, calm); }
        if (!resize()) return;
        if (interrupted || document.hidden || context.state !== "running") {
          pausedAt = 0;
          change("paused");
          draw();
        } else begin(0);
      } catch (err) { fail(err); }
    })();

    return () => {
      controller.abort();
      cancelAnimationFrame(raf);
      stop();
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", pause);
      canvas.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", pause);
      window.removeEventListener("mujica-rhythm-pause", pause);
      document.removeEventListener("visibilitychange", visibility);
      context.removeEventListener("statechange", contextState);
      setBackGuard(null);
      removeEscape();
      coverApp(false);
      if (oldGamePlay === undefined) delete document.documentElement.dataset.gamePlay;
      else document.documentElement.dataset.gamePlay = oldGamePlay;
      if (navigator.mediaSession) navigator.mediaSession.metadata = oldSession ?? null;
    };
  }, [context, chart, level, source, art, speed, offset, t]);

  return createPortal(<div className="rhythm-overlay" data-swipe-ignore role="dialog" aria-modal="true" aria-label={RIZM}>
    <div className="rhythm-stage" ref={areaRef}>
      <canvas ref={canvasRef} aria-label={RIZM} />
      {(phase === "playing" || phase === "countdown") && <button className="rhythm-pause" aria-label={t("rhythm.pause")} onClick={() => commands.current.pause()}><PauseIcon /></button>}
      {phase === "countdown" && <span className="rhythm-countdown" role="status">{countdown}</span>}
      {phase === "countdown" && !TOUCH && <span className="rhythm-keys" aria-hidden="true">{KEYS.map((key) => <kbd key={key}>{key.slice(3)}</kbd>)}</span>}
      {(phase === "loading" || phase === "paused" || phase === "error") && <div className="rhythm-shade">
        <div className="rhythm-modal">
          {phase === "loading" && <>
            <p>{t("rhythm.audioLoading")}</p>
            <progress max={100} value={percent ?? undefined} />
            {percent !== null && <span>{percent}%</span>}
          </>}
          {phase === "error" && <>
            <p role="alert">{t("rhythm.loadError", { error })}</p>
            <button className="btn primary" onClick={props.onRestart}>{t("rhythm.retry")}</button>
          </>}
          {phase === "paused" && <>
            <h2>{t("rhythm.paused")}</h2>
            <button className="btn primary" onClick={() => commands.current.resume()}>{t("rhythm.resume")}</button>
            <button className="btn" onClick={props.onRestart}>{t("rhythm.restart")}</button>
          </>}
          <button className="btn" onClick={props.onQuit}>{t("rhythm.quit")}</button>
        </div>
      </div>}
    </div>
  </div>, document.body);
}
