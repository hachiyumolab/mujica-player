// 再生画面の歌詞。広い画面では「再生キュー」と切り替え、スマホと中くらいの幅では、画面を薄暗くしてジャケットの代わりに出す。
import "./Lyrics.css";
import { useState } from "react";
import type { ReactNode } from "react";
import { t } from "../i18n";
import { CloseIcon, NoteIcon } from "../icons";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { coverAt, formatArtists } from "../screens/libraryData";
import { useEscape } from "../useEscape";
import type { QueueItem } from "./PlayerContext";
import type { Lyrics } from "./useLyrics";

/** 本文。上下の動きはスクロールだけに使い、曲送りや再生画面を閉じる操作は受け付けない（data-swipe-ignore） */
export function LyricsText({ lyrics, onRetry }: { lyrics: Lyrics | null; onRetry: () => void }) {
  return (
    <div className="lyrics" role="region" aria-label={t("lyrics.title")} tabIndex={0} data-swipe-ignore="">
      {!lyrics ? <p className="lyrics-note lyrics-loading" role="status">{t("lib.loading")}</p>
        : lyrics.text ? <p className="lyrics-text">{lyrics.text}</p>
        : <div className="lyrics-note" role="status">
            <p>{t(lyrics.failed ? "lyrics.failed" : "lyrics.none")}</p>
            {lyrics.failed && <button type="button" className="btn" onClick={onRetry}>{t("game.retry")}</button>}
          </div>}
      <OverlayScrollbar />
    </div>
  );
}

const TAB_KEY = "mujica.nowTab";

/** 広い画面：曲の情報の下を、再生キューと歌詞で切り替える。選んだほうを端末に覚えておく */
export function QueueOrLyrics({ queue, lyrics }: { queue: ReactNode; lyrics: ReactNode }) {
  const [showLyrics, setShowLyrics] = useState(() => {
    try { return localStorage.getItem(TAB_KEY) === "lyrics"; } catch { return false; }
  });
  const choose = (next: boolean) => {
    setShowLyrics(next);
    try { localStorage.setItem(TAB_KEY, next ? "lyrics" : "queue"); } catch { /* 保存できなくても、切り替えはできる */ }
  };
  return (
    <div className="now-side">
      <div className="seg" role="group" aria-label={t("lyrics.switch")}>
        <button type="button" className={showLyrics ? undefined : "on"} aria-pressed={!showLyrics} onClick={() => choose(false)}>{t("player.queue")}</button>
        <button type="button" className={showLyrics ? "on" : undefined} aria-pressed={showLyrics} onClick={() => choose(true)}>{t("lyrics.title")}</button>
      </div>
      {showLyrics ? lyrics : queue}
    </div>
  );
}

/** スマホと中くらいの幅：ジャケットと曲の情報の代わりに出す。trouble は、再生できないときの知らせ */
export function LyricsCard({ track, trouble, onClose, children }: { track: QueueItem; trouble: ReactNode; onClose: () => void; children: ReactNode }) {
  useEscape(onClose, { modal: false });
  return (
    <div className="lyrics-card">
      <div className="lyrics-head">
        <span className="lyrics-art">{track.art ? <img key={track.art} src={coverAt(track.art, 160)} alt="" draggable={false} /> : <NoteIcon />}</span>
        <div className="lyrics-track">
          <h2>{track.title}</h2>
          {trouble || <p>{formatArtists(track.artist)}</p>}
        </div>
        <button type="button" className="lyrics-close" onClick={onClose} aria-label={t("lyrics.close")} title={t("lyrics.close")}><CloseIcon /></button>
      </div>
      {children}
    </div>
  );
}
