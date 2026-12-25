// 選曲・難易度・タイミング調整・結果の画面。遊ぶ画面は通常のプレーヤーから独立させる。
import { useEffect, useMemo, useRef, useState } from "react";
import { compareText, dateFormat, useI18n } from "../../i18n";
import { BackIcon, CloseIcon, NoteIcon } from "../../icons";
import { isRhythmEntry, setBackGuard, RIZM } from "../gamePage";
import { loadRecords, type GameRecords } from "../gameRecords";
import type { GameTrack } from "../../screens/Game";
import { audioUrl } from "../../screens/libraryData";
import { usePlayer, usePlayerLive } from "../../player/PlayerContext";
import { attachAudioContext } from "../../player/audioOutput";
import { LEVELS, loadChart, type Chart, type Level } from "./prepare";
import { rankOf, type createPlay } from "./judge";
import { rhythmBest, rhythmBests, rhythmBoard, saveRhythmResult } from "./records";
import { KEYS, RhythmSession } from "./RhythmSession";
import { TOUCH } from "../../device";
import { TimingCalibration } from "./TimingCalibration";
import "./RhythmGame.css";

export type RhythmResult = ReturnType<ReturnType<typeof createPlay>["result"]>;
type Track = GameTrack & { serverId: string };
type Run = { context: AudioContext; number: number };
type Sort = "title" | "artist" | "best";
const SPEED_KEY = "mujica.rhythm.speed";
const OFFSET_KEY = "mujica.rhythm.offset";
function setting(key: string, fallback: number, min: number, max: number) {
  try {
    const raw = localStorage.getItem(key);
    const n = raw === null ? fallback : Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  } catch {
    return fallback;
  }
}
function saveSetting(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* 保存できない環境でも遊べる */ }
}

function hasCalibration(): boolean {
  try { return localStorage.getItem(OFFSET_KEY) !== null; } catch { return false; }
}

function TrackCover({ art }: { art: string | null }) {
  return <span className="rhythm-cover">{art ? <img src={art} alt="" loading="lazy" /> : <NoteIcon />}</span>;
}

export function RhythmGame({ tracks, scope, baseUrl, loading, records, onBack }: {
  tracks: GameTrack[]; scope: string; baseUrl: string; loading: boolean; records: GameRecords; onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const player = usePlayer();
  const { volume } = usePlayerLive();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("title");
  const [track, setTrack] = useState<Track | null>(null);
  const [chart, setChart] = useState<Chart | null>(null);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tryChart, setTryChart] = useState(0);
  const [level, setLevel] = useState<Level>("NORMAL");
  const [speed, setSpeed] = useState(() => setting(SPEED_KEY, 1, 0.7, 1.5));
  const [offset, setOffset] = useState(() => setting(OFFSET_KEY, 0, -500, 500));
  const [calibrated, setCalibrated] = useState(hasCalibration);
  const [calibrating, setCalibrating] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<{ value: RhythmResult; best: boolean } | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const allRecords = useMemo(() => loadRecords(), [records, result]);
  const bests = useMemo(() => rhythmBests(scope, level, allRecords), [scope, level, allRecords]);
  const sequence = useRef(0);
  const eligible = useMemo(() => tracks.filter((item): item is Track =>
    !!item.serverId && item.durationSec >= 60 && item.durationSec <= 600), [tracks]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(locale);
    const visible = eligible.filter((item) => `${item.title} ${item.artist}`.toLocaleLowerCase(locale).includes(needle));
    return visible.sort((a, b) => {
      if (sort === "best") {
        const order = (bests.get(b.serverId) ?? -1) - (bests.get(a.serverId) ?? -1);
        if (order) return order;
      }
      if (sort === "artist") return compareText(a.artist, b.artist) || compareText(a.title, b.title);
      return compareText(a.title, b.title) || compareText(a.artist, b.artist);
    });
  }, [eligible, query, sort, bests, locale]);

  useEffect(() => {
    if (!track) return;
    const controller = new AbortController();
    setChart(null);
    setPercent(0);
    setError(null);
    void loadChart(baseUrl, track.serverId, controller.signal, setPercent).then((value) => {
      if (!controller.signal.aborted) setChart(value);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(String(err));
    });
    return () => controller.abort();
  }, [baseUrl, track, tryChart]);

  function closeContext() {
    const context = contextRef.current;
    contextRef.current = null;
    if (context) {
      void context.close().catch(() => {});
    }
  }
  useEffect(() => closeContext, []);
  function stopRun() {
    setRun(null);
    closeContext();
  }
  function back() {
    if (calibrating) setCalibrating(false);
    else if (result) setResult(null);
    else if (track) setTrack(null);
    else onBack();
  }
  useEffect(() => {
    if (!track || run) return;
    setBackGuard(() => { back(); return true; });
    return () => setBackGuard(null);
  }, [track, run, calibrating, result]);

  function start() {
    if (!track || !chart) return;
    stopRun();
    setError(null);
    setResult(null);
    player.pause();
    try {
      const context = new AudioContext({ latencyHint: "interactive" });
      contextRef.current = context;
      // ユーザーが押した時点で音声を有効にする。読み込み後の自動再生制限を避ける。
      void context.resume().catch(() => {});
      void attachAudioContext(context);
      setRun({ context, number: ++sequence.current });
    } catch (err) {
      setError(String(err));
    }
  }
  function recordResult(value: RhythmResult) {
    if (!track || !chart) return;
    const best = saveRhythmResult(scope, track.serverId, level, chart.version, value, track.durationSec);
    setResult({ value, best });
  }

  const board = track && chart ? rhythmBoard(scope, track.serverId, level, chart.version) : [];
  const date = dateFormat({ year: "numeric", month: "short", day: "numeric" });
  const boardView = chart && <div className="game-board rhythm-board">
    <h3 className="game-setup-label">{t("game.board.title")} · {level}</h3>
    {board.length === 0 ? <p className="game-rule-desc">{t("game.board.empty")}</p> : <ol className="game-board-list">
      {board.map((entry, index) => <li key={`${entry.at}-${index}`} data-top={index === 0 ? "" : undefined}>
        <span className="game-board-rank">{index + 1}</span>
        <strong className="game-board-main">{entry.correct.toLocaleString(locale)} · {rankOf(entry.correct)}</strong>
        <time className="game-board-date">{date.format(entry.at)}</time>
      </li>)}
    </ol>}
  </div>;
  const close = !track && isRhythmEntry();
  const header = <div className="game-section-head">
    <button className="game-back" onClick={back} aria-label={t(close ? "rhythm.close" : "rhythm.back")}>{close ? <CloseIcon /> : <BackIcon />}</button>
    <h2>{RIZM}</h2>
  </div>;
  if (run && track && chart) {
    return <RhythmSession key={run.number} context={run.context} chart={chart} level={level}
      source={audioUrl(baseUrl, track.serverId)} art={track.art} volume={volume} speed={speed} offset={offset}
      onComplete={recordResult} onDone={stopRun} onQuit={stopRun} onRestart={start} />;
  }
  if (calibrating) {
    return <TimingCalibration initial={offset} volume={volume} onBack={() => setCalibrating(false)}
      onSave={(value) => { setOffset(value); saveSetting(OFFSET_KEY, value); setCalibrated(true); setCalibrating(false); }} />;
  }
  if (result && track) {
    const { value, best } = result;
    return <section className="game-section rhythm-result">
      {header}
      <div className="rhythm-result-summary">
        <h3>{track.title}</h3>
        <span className="game-sub">{track.artist} · {level}</span>
        <div className="rhythm-rank" data-rank={rankOf(value.score)}>{rankOf(value.score)}</div>
        <div className="rhythm-score">{value.score.toLocaleString(locale)}</div>
        <span>{t("rhythm.score")}</span>
        {best && <strong>{t("rhythm.newBest")}</strong>}
        {value.allPerfect ? <strong>{t("rhythm.allPerfect")}</strong> : value.fullCombo && <strong>{t("rhythm.fullCombo")}</strong>}
      </div>
      <div className="rhythm-result-details">
        <div className="rhythm-counts">{Object.entries(value.counts).map(([name, count]) =>
          <div key={name}><span>{name}</span><strong>{count}</strong></div>)}</div>
        <p>{t("rhythm.combo")} <strong>{value.maxCombo}</strong></p>
        <div className="rhythm-actions">
          <button className="btn primary" onClick={start}>{t("rhythm.again")}</button>
          <button className="btn" onClick={() => { setResult(null); setTrack(null); }}>{t("rhythm.changeTrack")}</button>
        </div>
      </div>
      {boardView}
    </section>;
  }
  if (track) {
    return <section className="game-section rhythm-setup">
      {header}
      <div className="rhythm-track-heading">
        <TrackCover art={track.art} />
        <div><h3>{track.title}</h3><p>{track.artist}</p></div>
      </div>
      {!chart && !error && <div className="rhythm-progress" role="status">
        <span>{t("rhythm.chartLoading")}</span><progress max={100} value={percent} aria-label={t("rhythm.chartLoading")} />
        <span>{percent}%</span>
      </div>}
      {error && <div className="game-notice" role="alert">
        {t("rhythm.loadError")}
        <button className="btn" onClick={() => setTryChart((n) => n + 1)}>{t("rhythm.retry")}</button>
      </div>}
      {chart && <>
        {chart.irregular && <p className="game-notice">{t("rhythm.irregular")}</p>}
        <h3 className="game-setup-label">{t("rhythm.difficulty")}</h3>
        <div className="game-levels rhythm-levels">
          {LEVELS.map((item) => <button key={item} className="game-level" data-level={item.toLowerCase()}
            aria-pressed={level === item} onClick={() => setLevel(item)}>
            <span className="game-level-name">{item}</span>
            <span className="game-level-best">{t("rhythm.best")} {rhythmBest(scope, track.serverId, item, chart.version, allRecords)?.toLocaleString(locale) ?? "—"}</span>
          </button>)}
        </div>
        <label className="rhythm-setting">{t("rhythm.speed")} <output>{speed.toFixed(1)}×</output>
          <input type="range" min={0.7} max={1.5} step={0.1} value={speed} onChange={(e) => {
            const value = Number(e.target.value); setSpeed(value); saveSetting(SPEED_KEY, value);
          }} />
        </label>
        {!calibrated && <p className="game-sub">{t("rhythm.calibrationFirst")}</p>}
        {TOUCH ? <p className="game-sub rhythm-landscape-hint">{t("rhythm.landscape")}</p>
          : <p className="game-sub">{t("rhythm.keys", { keys: KEYS.map((key) => key.slice(3)).join("・") })}</p>}
        <div className="rhythm-actions rhythm-setup-actions">
          <button className="btn" onClick={() => { player.pause(); setCalibrating(true); }}>{t("rhythm.calibration")} · {offset} ms</button>
          <button className="btn primary" onClick={start}>{t("rhythm.start")}</button>
        </div>
        {boardView}
      </>}
    </section>;
  }
  return <section className="game-section rhythm-picker">
    {header}
    <div className="rhythm-tools">
      <input className="game-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("rhythm.search")} aria-label={t("rhythm.search")} />
      <select value={sort} aria-label={t("lib.sortHeading")} onChange={(event) => setSort(event.target.value as Sort)}>
        <option value="title">{t("rhythm.title")}</option>
        <option value="artist">{t("rhythm.artist")}</option>
        <option value="best">{t("rhythm.best")}</option>
      </select>
      <select value={level} aria-label={t("rhythm.difficulty")} onChange={(event) => setLevel(event.target.value as Level)}>
        {LEVELS.map((item) => <option key={item}>{item}</option>)}
      </select>
    </div>
    <p className="game-sub">{t("rhythm.eligible")}</p>
    {shown.length === 0 && <p className="game-notice">{t(loading ? "rhythm.loading" : "rhythm.noTracks")}</p>}
    <div className="rhythm-list">
      {shown.length > 0 && <div className="rhythm-list-label"><span>{t("rhythm.title")} / {t("rhythm.artist")}</span><span>{t("rhythm.best")} · {level}</span></div>}
      {shown.map((item) => <button key={item.id} className="rhythm-track-row" onClick={() => { setChart(null); setError(null); setTrack(item); }}>
        <span className="rhythm-track-info">
          <TrackCover art={item.art} />
          <span className="rhythm-track-name"><strong>{item.title}</strong><span>{item.artist}</span></span>
        </span>
        <span className="rhythm-track-best">{bests.get(item.serverId)?.toLocaleString(locale) ?? "—"}</span>
      </button>)}
    </div>
  </section>;
}
