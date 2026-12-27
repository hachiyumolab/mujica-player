// 選曲・難易度・タイミング調整・結果の画面。遊ぶ画面は通常のプレーヤーから独立させる。
// 曲選びと、選んだ曲の画面は、別のページにする（戻ったときに、アプリが曲選びのスクロール位置を元に戻す）
import { useEffect, useMemo, useRef, useState } from "react";
import { compareText, dateFormat, useI18n } from "../../i18n";
import { BackIcon, CloseIcon, NoteIcon } from "../../icons";
import { MARK_LISTS } from "../../listening/listeningData";
import { isRhythmEntry, setBackGuard, RIZM, type GamePage } from "../gamePage";
import { groupOf, tracksIn, useSavedRange, type GameRange, type RangeGroup } from "../gameRange";
import { loadRecords, type GameRecords } from "../gameRecords";
import { Picker, RangeField, type GameSearch } from "../Picker";
import type { GameTrack } from "../../screens/Game";
import { readPref, writePref } from "../../screens/gridView";
import { audioUrl } from "../../screens/libraryData";
import { useScrollTopOnFilter } from "../../screens/listScroll";
import { usePlayer, usePlayerLive } from "../../player/PlayerContext";
import { attachAudioContext } from "../../player/audioOutput";
import { LEVELS, SPEED, loadChart, type Chart, type Level } from "./prepare";
import { rankOf, type createPlay } from "./judge";
import { rhythmBest, rhythmBests, rhythmBoard, saveRhythmResult } from "./records";
import { KEYS, RhythmSession } from "./RhythmSession";
import { TOUCH } from "../../device";
import { TimingCalibration } from "./TimingCalibration";
import "./RhythmGame.css";

export type RhythmResult = ReturnType<ReturnType<typeof createPlay>["result"]>;
type Track = GameTrack & { serverId: string };
type Run = { context: AudioContext; number: number };
const SORTS = ["title", "artist", "best"] as const;
type Sort = typeof SORTS[number];
const LIKED: GameRange = { kind: "playlist", id: MARK_LISTS.like };
const countAll = (songs: Track[]) => songs.length;
const SPEED_KEY = "mujica.rhythm.noteSpeed"; // 前の mujica.rhythm.speed は、1.0× の速さが違うので読まない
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

export function RhythmGame({ page, tracks, groups, search, scope, baseUrl, loading, records, onPage, onBack }: {
  page: Extract<GamePage, { name: "rhythm" | "song" | "range" }>;
  tracks: GameTrack[]; groups: RangeGroup[]; search: GameSearch; scope: string; baseUrl: string; loading: boolean; records: GameRecords;
  onPage: (page: GamePage) => void; onBack: () => void;
}) {
  const [level, setLevelState] = useState<Level>(() => readPref("rhythm.level", "NORMAL", (value): value is Level => LEVELS.includes(value as Level)));
  const setLevel = (value: Level) => { setLevelState(value); writePref("rhythm.level", value); };
  const eligible = useMemo(() => tracks.filter((item): item is Track =>
    !!item.serverId && item.durationSec >= 60 && item.durationSec <= 600), [tracks]);
  // 曲の範囲。まだ選んでいなければ「いいね」の曲から（初めから全曲を並べると、多すぎて選べない）。いいねした曲が無ければ、すべての曲
  const [saved, setRange] = useSavedRange("rhythm");
  const chosen = useMemo(() => {
    const group = groupOf(groups, saved === undefined ? LIKED : saved);
    return saved === undefined && tracksIn(eligible, group).length === 0 ? null : group;
  }, [groups, saved, eligible]);
  // 遊んでいる途中でサーバーに接続できなくなり、一覧から曲が消えても、そのまま続けられるように、開いた曲を持っておく
  const opened = useRef<Track>(undefined);
  if (page.name === "song") opened.current = eligible.find(({ id }) => id === page.id) ?? opened.current;

  if (page.name === "range") {
    return <Picker key={page.kind} kind={page.kind} groups={groups} tracks={eligible} minSongs={1} countOf={countAll} search={search}
      onBack={onBack} onPick={(id) => { setRange({ kind: page.kind, id }); search.set("rhythm", ""); onBack(); }} />;
  }
  if (page.name === "song" && opened.current?.id === page.id) {
    return <Song key={page.id} track={opened.current} level={level} onLevel={setLevel} scope={scope} baseUrl={baseUrl} records={records} onBack={onBack} />;
  }
  return <SongList eligible={eligible} chosen={chosen} level={level} onLevel={setLevel} search={search} scope={scope} loading={loading} records={records}
    onAll={() => setRange(null)} onPage={onPage} onBack={onBack} />;
}

// 曲選び
function SongList({ eligible, chosen, level, onLevel, search, scope, loading, records, onAll, onPage, onBack }: {
  eligible: Track[]; chosen: RangeGroup | null; level: Level; onLevel: (level: Level) => void; search: GameSearch; scope: string; loading: boolean; records: GameRecords;
  onAll: () => void; onPage: (page: GamePage) => void; onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const query = search.of("rhythm");
  const [sort, setSortState] = useState<Sort>(() => readPref("rhythm.sort", "title", (value): value is Sort => SORTS.includes(value as Sort)));
  const setSort = (value: Sort) => { setSortState(value); writePref("rhythm.sort", value); };
  const bests = useMemo(() => rhythmBests(scope, level, loadRecords()), [scope, level, records]);
  const songs = useMemo(() => tracksIn(eligible, chosen), [eligible, chosen]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(locale);
    const visible = songs.filter((item) => `${item.title} ${item.artist}`.toLocaleLowerCase(locale).includes(needle));
    return visible.sort((a, b) => {
      if (sort === "best") {
        const order = (bests.get(b.serverId) ?? -1) - (bests.get(a.serverId) ?? -1);
        if (order) return order;
      }
      if (sort === "artist") return compareText(a.artist, b.artist) || compareText(a.title, b.title);
      return compareText(a.title, b.title) || compareText(a.artist, b.artist);
    });
  }, [songs, query, sort, bests, locale]);
  const tools = useRef<HTMLDivElement>(null);
  useScrollTopOnFilter(tools, "rhythm", JSON.stringify([query.trim(), sort, sort === "best" && level, chosen?.kind, chosen?.id]));
  const close = isRhythmEntry();
  return <section className="game-section rhythm-picker">
    <div className="game-section-head">
      <button className="game-back" onClick={onBack} aria-label={t(close ? "rhythm.close" : "rhythm.back")}>{close ? <CloseIcon /> : <BackIcon />}</button>
      <h2>{RIZM}</h2>
    </div>
    <RangeField label={t("lib.filter")} chosen={chosen} count={songs.length} onAll={onAll} onKind={(kind) => onPage({ name: "range", kind, rule: null })} />
    <div className="rhythm-tools" ref={tools}>
      <input className="game-search" type="search" value={query} onChange={(event) => search.set("rhythm", event.target.value)} placeholder={t("rhythm.search")} aria-label={t("rhythm.search")} />
      <select value={sort} aria-label={t("lib.sortHeading")} onChange={(event) => setSort(event.target.value as Sort)}>
        <option value="title">{t("rhythm.title")}</option>
        <option value="artist">{t("rhythm.artist")}</option>
        <option value="best">{t("rhythm.best")}</option>
      </select>
      <select value={level} aria-label={t("rhythm.difficulty")} onChange={(event) => onLevel(event.target.value as Level)}>
        {LEVELS.map((item) => <option key={item}>{item}</option>)}
      </select>
    </div>
    <p className="game-sub">{t("rhythm.eligible")}</p>
    {shown.length === 0 && <div className="game-notice rhythm-none">
      {t(loading ? "rhythm.loading" : query.trim() ? "lib.notFound" : "rhythm.noTracks")}
      {/* 前に選んだ範囲の中だけを探していて、見つからないことがある */}
      {!loading && query.trim() && chosen && <button className="btn" onClick={onAll}>{t("rhythm.searchAll")}</button>}
    </div>}
    <div className="rhythm-list">
      {shown.length > 0 && <div className="rhythm-list-label"><span>{t("rhythm.title")} / {t("rhythm.artist")}</span><span>{t("rhythm.best")} · {level}</span></div>}
      {shown.map((item) => <button key={item.id} className="rhythm-track-row" onClick={() => onPage({ name: "song", id: item.id })}>
        <span className="rhythm-track-info">
          <TrackCover art={item.art} />
          <span className="rhythm-track-name"><strong>{item.title}</strong><span>{item.artist}</span></span>
        </span>
        <span className="rhythm-track-best">{bests.get(item.serverId)?.toLocaleString(locale) ?? "—"}</span>
      </button>)}
    </div>
  </section>;
}

// 選んだ曲：難易度と速さを決めて、遊ぶ。結果もここに出す
function Song({ track, level, onLevel, scope, baseUrl, records, onBack }: {
  track: Track; level: Level; onLevel: (level: Level) => void; scope: string; baseUrl: string; records: GameRecords; onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const player = usePlayer();
  const { volume } = usePlayerLive();
  const [chart, setChart] = useState<Chart | null>(null);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tryChart, setTryChart] = useState(0);
  const [speed, setSpeed] = useState(() => setting(SPEED_KEY, 1, SPEED.min, SPEED.max));
  const [offset, setOffset] = useState(() => setting(OFFSET_KEY, 0, -500, 500));
  const [calibrated, setCalibrated] = useState(hasCalibration);
  const [calibrating, setCalibrating] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<{ value: RhythmResult; best: boolean } | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const allRecords = useMemo(() => loadRecords(), [records, result]);
  const sequence = useRef(0);

  useEffect(() => {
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
  }, [baseUrl, track.serverId, tryChart]);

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
    else onBack();
  }
  // 調整と結果は、このページに重ねて出している。「戻る」では、先にそれを閉じる
  useEffect(() => {
    if (run || !(calibrating || result)) return;
    setBackGuard(() => { back(); return true; });
    return () => setBackGuard(null);
  }, [run, calibrating, result]);

  function start() {
    if (!chart) return;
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
    if (!chart) return;
    const best = saveRhythmResult(scope, track.serverId, level, chart.version, value, track.durationSec);
    setResult({ value, best });
  }

  const board = chart ? rhythmBoard(scope, track.serverId, level, chart.version) : [];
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
  const header = <div className="game-section-head">
    <button className="game-back" onClick={back} aria-label={t("rhythm.back")}><BackIcon /></button>
    <h2>{RIZM}</h2>
  </div>;
  if (run && chart) {
    return <RhythmSession key={run.number} context={run.context} chart={chart} level={level}
      source={audioUrl(baseUrl, track.serverId)} art={track.art} volume={volume} speed={speed} offset={offset}
      onComplete={recordResult} onDone={stopRun} onQuit={stopRun} onRestart={start} />;
  }
  if (calibrating) {
    return <TimingCalibration initial={offset} volume={volume} onBack={() => setCalibrating(false)}
      onSave={(value) => { setOffset(value); saveSetting(OFFSET_KEY, value); setCalibrated(true); setCalibrating(false); }} />;
  }
  if (result) {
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
          <button className="btn" onClick={onBack}>{t("rhythm.changeTrack")}</button>
        </div>
      </div>
      {boardView}
    </section>;
  }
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
            aria-pressed={level === item} onClick={() => onLevel(item)}>
            <span className="game-level-name">{item}</span>
            <span className="game-level-best">{t("rhythm.best")} {rhythmBest(scope, track.serverId, item, chart.version, allRecords)?.toLocaleString(locale) ?? "—"}</span>
          </button>)}
        </div>
        <label className="rhythm-setting">{t("rhythm.speed")} <output>{speed.toFixed(1)}×</output>
          <input type="range" {...SPEED} value={speed} onChange={(e) => {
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
