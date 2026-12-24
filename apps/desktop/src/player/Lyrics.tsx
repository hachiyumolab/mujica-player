// 再生画面の歌詞。広い画面では「再生キュー」と切り替え、スマホと中くらいの幅では、画面を薄暗くしてジャケットの代わりに出す。
import "./Lyrics.css";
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
