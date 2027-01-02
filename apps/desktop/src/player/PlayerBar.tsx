// 画面下部に常に出しておくプレーヤー。どの画面にいても、再生・一時停止・曲送り・シーク・音量を操作できる。
// 並び：左＝今の曲／中央＝操作ボタンと再生位置／右＝音量（一般的な音楽アプリと同じ配置）。
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { notifyFailure, undoWith, type Notify } from "../NoticeToast";
import type { CSSProperties } from "react";
import { hasModal } from "../escapeStack";
import "./PlayerBar.css";
import { ModeFx } from "./ModeFx";
import { usePlayer, usePlayerLive } from "./PlayerContext";
import { formatTime } from "../screens/playback";
import { PauseIcon, PlayIcon, QueueIcon, RepeatIcon, ShuffleIcon, VolumeIcon } from "../icons";
import { QueuePanel } from "./QueuePanel";
import { DopagakiQuick } from "../DopagakiQuick";
import { PlayerArtworkBackground } from "./PlayerArtworkBackground";
import { PlayerTrackInfo, type TrackSlide } from "./PlayerTrackInfo";
import { usePlayerSwipe } from "./usePlayerSwipe";
import type { OpenTrackDetail } from "./TrackMetadataLink";
import { useSeekDrag } from "./useSeekDrag";
import { TrackStepButton } from "./TrackStepButton";
import { REPEAT_LABEL, SeekRange } from "./SeekRange";
import { isTyping, playerLetterOf } from "../keyboard";
import { describeError } from "../qiDrive/errors";
import { useLibrary } from "../library/LibraryContext";
import { MARK_LISTS, PERSONAL_LISTS, type TrackMark } from "../listening/listeningData";
import { TrackMarks } from "./TrackMarks";
import { AudioOutputButton } from "./AudioOutputButton";
import { isGamePlaying } from "../game/gamePlaying";
import { reducedMotion } from "../device";

// ページから音量を変えられない端末か（iPhone・iPad のブラウザは、音量を決めても 1 のまま）。実際に決めてみて確かめる
const VOLUME_FIXED = (() => {
  try {
    const probe = new Audio();
    probe.volume = 0.5;
    return probe.volume !== 0.5;
  } catch {
    return false;
  }
})();

type Props = {
  onReveal: (id: string) => void; // 曲名を押したとき、ライブラリのその曲の場所を見せる
  notify: Notify;
  onOpenPlaylist: () => void;
  nowOpen: boolean; // 再生画面を開いているか
  artworkBackground: boolean;
  onToggleNow: () => void; // ジャケットを押したとき、再生画面を開く／閉じる
  onOpenTrackDetail: OpenTrackDetail;
};

export function PlayerBar({ onReveal, nowOpen, onToggleNow, artworkBackground, onOpenTrackDetail, notify, onOpenPlaylist }: Props) {
  const p = usePlayer();
  const { byId, loading, canMark, toggleMark } = useLibrary();
  // プレーヤーの上で 2 本指を横に払うと、左で次の曲、右で前の曲へ直接移る。
  const barRef = useRef<HTMLElement>(null);
  const [slide, setSlide] = useState<TrackSlide | null>(null);
  const finishSlide = useCallback((finished: TrackSlide) => {
    setSlide((current) => current === finished ? null : current);
  }, []);
  const swipe = usePlayerSwipe(barRef, p, (dir, before) => {
    if (p.current && !reducedMotion()) {
      setSlide({ dir, previous: p.current, previousError: p.error, before });
    }
  }, false, onToggleNow); // ミニプレーヤーを上へ払うと、再生画面を開く
  const { elapsed, duration, volume } = usePlayerLive();
  // 再生位置のバーを動かしている間の位置
  const { dragAt, props: seekProps } = useSeekDrag(p.seek);
  const volumeText = `${Math.round(volume * 100)}%`;
  const [lastVolume, setLastVolume] = useState(0.7); // ミュートを戻すときの音量
  const [queueOpen, setQueueOpen] = useState(false); // 再生キューの一覧を開いているか
  const closeQueue = useCallback(() => setQueueOpen(false), []);

  const shownAt = dragAt ?? elapsed;

  function toggleMute() {
    if (volume > 0) {
      setLastVolume(volume);
      p.setVolume(0);
    } else {
      p.setVolume(lastVolume > 0 ? lastVolume : 0.7);
    }
  }

  // 画面を切り替えても、文字キーは再生中の曲に対して働く。
  const letterActions = useRef<Record<string, ((rowId?: string) => void) | undefined>>({});
  const currentId = p.current?.id;
  const hasEntry = !!currentId && byId.has(currentId);
  function mark(kind: TrackMark, id: string) {
    const title = byId.get(id)?.track.title || t("unset.title");
    // 付けたか外したかは、画面のボタンが見えないページでも分かるように知らせる
    void toggleMark(kind, id).then(
      ({ on, undo }) => notify(t(on ? "lib.trackAddedTo" : "lib.trackRemovedFrom", { title, name: PERSONAL_LISTS[MARK_LISTS[kind]] }), on ? MARK_LISTS[kind] : undefined, undoWith(undo, notify)),
      (error) => notifyFailure(notify, t("lib.changeFailed", { error: describeError(String(error)) })));
  }
  const markKey = (kind: TrackMark) => canMark ? (rowId?: string) => {
    const id = rowId ?? (hasEntry ? currentId : undefined);
    if (id) mark(kind, id);
  } : undefined;
  letterActions.current = {
    s: markKey("star"),
    l: markKey("like"),
    d: markKey("dislike"),
    p: hasEntry && !loading ? () => onOpenPlaylist() : undefined,
    n: currentId ? () => onToggleNow() : undefined,
    r: p.cycleRepeat,
    m: toggleMute,
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = playerLetterOf(event);
      if (!key || isGamePlaying()) return; // クイズの出題中は、文字キーも止める
      const target = event.target;
      if (isTyping(target) || (target instanceof Element && target.closest("[role='menu']"))) return;
      if (hasModal()) return;
      const action = letterActions.current[key];
      if (action) {
        event.preventDefault();
        // 矢印キーなどで曲の行に移っているときは、その曲に効かせる。クリックしただけの行は、再生中の曲と取り違えるので含めない
        action(target instanceof HTMLElement && target.matches("tr[data-id]:focus-visible") ? target.dataset.id : undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <footer ref={barRef} className={p.current ? "player" : "player idle"} aria-label={t("player.label")}>
      <div className="pl-surface" aria-hidden="true">
        {artworkBackground && p.current?.art && <PlayerArtworkBackground key={p.current.art} art={p.current.art} />}
      </div>
      {/* スマホ幅では、カードのどこを押しても全画面の再生画面を開く（見た目は MobileLayout.css） */}
      <button type="button" className="pl-open" onClick={onToggleNow} disabled={!p.current} aria-label={t("player.openNow")} tabIndex={-1} />
      {/* ===== 左：今の曲 ===== */}
      <PlayerTrackInfo
        track={p.current}
        error={p.error}
        reconnecting={p.reconnecting}
        swipe={swipe}
        slide={slide}
        onSlideEnd={finishSlide}
        nowOpen={nowOpen}
        onReveal={onReveal}
        onToggleNow={onToggleNow}
        onOpenTrackDetail={p.current && byId.has(p.current.id) ? onOpenTrackDetail : undefined}
      />

      {/* ===== 中央：操作ボタンと再生位置 ===== */}
      <div className="pl-center">
        <div className="pl-btns">
          <button
            type="button"
            className={p.shuffle ? "pl-btn pl-mode on" : "pl-btn pl-mode"}
            onClick={p.toggleShuffle}
            aria-pressed={p.shuffle}
            data-dopa="shuffle" aria-label={t("player.shuffle")}
            title={t(p.shuffle ? "player.shuffleOn" : "player.shuffleOff")}
          >
            <ModeFx state={p.shuffle ? "shuffle-on" : "shuffle-off"}>
              <ShuffleIcon />
            </ModeFx>
          </button>
          <TrackStepButton direction={-1} />
          <button
            type="button"
            className="pl-btn pl-play"
            onClick={p.toggle}
            data-dopa={p.isPlaying ? "pause" : "play"} aria-label={t(p.isPlaying ? "player.pause" : "player.play")}
            title={t(p.isPlaying ? "player.pauseHint" : "player.playHint")}
          >
            {p.isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <TrackStepButton direction={1} />
          <button
            type="button"
            className={p.repeat !== "off" ? "pl-btn pl-mode on" : "pl-btn pl-mode"}
            onClick={p.cycleRepeat}
            data-dopa="repeat" aria-label={t("player.repeat")}
            title={t("app.withKey", { label: t(REPEAT_LABEL[p.repeat]), key: "R" })}
          >
            <ModeFx state={`repeat-${p.repeat}`}>
              <RepeatIcon one={p.repeat === "one"} />
            </ModeFx>
          </button>
          {/* スマホのミニプレーヤーだけ：聴きながらすぐ付けられるように、再生の左にハート（パソコンは右側に並ぶ） */}
        </div>
        <div className="pl-progress">
          <span className="pl-time">{formatTime(shownAt)}</span>
          <SeekRange at={shownAt} duration={duration} drag={seekProps} disabled={!p.current} />
          <span className="pl-time">{formatTime(duration)}</span>
        </div>
      </div>

      {/* ===== 右：キューと音量 ===== */}
      <div className="pl-vol">
        {p.current && <TrackMarks trackId={p.current.id} className="pl-marks" />}
        <button
          type="button"
          className={queueOpen ? "pl-btn pl-mode pl-queue-btn on" : "pl-btn pl-mode pl-queue-btn"}
          onClick={() => setQueueOpen((v) => !v)}
          aria-expanded={queueOpen}
          aria-label={t("player.queue")}
          title={t("player.queue")}
        >
          <QueueIcon />
        </button>
        {/* D.P.G.K. の強さ（「光の音量」なので、音量の隣。D.P.G.K.モードのときだけ出る。押すと上に窓が開く） */}
        <DopagakiQuick className="pl-btn pl-mode" />
        {/* 音の出力先（デスクトップ版で、切り替えられる環境だけ出る） */}
        <AudioOutputButton className="pl-btn pl-mode" />
        {/* iPhone・iPad のブラウザは、ページから音量を変えられない（本体のボタンで変える）。動かない部品は出さない */}
        {!VOLUME_FIXED && (
          <div className="pl-volume">
            <button
              type="button"
              className="pl-btn pl-mute"
              onClick={toggleMute}
              aria-label={t(volume > 0 ? "player.mute" : "player.unmute")}
              title={t("app.withKey", { label: t(volume > 0 ? "player.mute" : "player.unmute"), key: "M" })}
            >
              <VolumeIcon level={volume} />
            </button>
            <input
              type="range"
              className="pl-range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              style={{ "--pct": `${volume * 100}%` } as CSSProperties}
              onChange={(e) => p.setVolume(Number(e.target.value))}
              aria-label={t("player.volume")}
              aria-valuetext={volumeText}
            />
            <span className="pl-volume-text" aria-hidden="true">{volumeText}</span>
          </div>
        )}
      </div>
      {queueOpen && <QueuePanel onClose={closeQueue} notify={notify} />}
    </footer>
  );
}
