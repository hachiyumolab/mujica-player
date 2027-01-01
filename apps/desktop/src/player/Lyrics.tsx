// 再生画面の歌詞。広い画面では「再生キュー」と切り替え、スマホと中くらいの幅では、画面を薄暗くしてジャケットの代わりに出す。
import "./Lyrics.css";
import { useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import { t } from "../i18n";
import { CloseIcon, NoteIcon } from "../icons";
import { reducedMotion } from "../device";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { coverAt, formatArtists } from "../screens/libraryData";
import { useEscape } from "../useEscape";
import { parseLrc, type LyricLine } from "./lyricsText";
import { usePlayer, usePlayerLive, type QueueItem } from "./PlayerContext";
import type { Lyrics } from "./useLyrics";

/** 手でスクロールしたあと、この間は自動で追いかけない（読んでいる場所を動かさないための、見せる時間の決まり） */
export const FOLLOW_AGAIN_MS = 4000;

/** 行を、スクロールする枠の上から 3 分の 1 に寄せる */
export function scrollToLine(box: Element, line: Element) {
  const top = box.scrollTop + line.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
  box.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });
}

/** 本文。上下の動きはスクロールだけに使い、曲送りや再生画面を閉じる操作は受け付けない（data-swipe-ignore） */
export function LyricsText({ lyrics, onRetry }: { lyrics: Lyrics | null; onRetry: () => void }) {
  const lines = useMemo(() => (lyrics?.text ? parseLrc(lyrics.text) : null), [lyrics?.text]);
  const scrolledAt = useRef(-Infinity);
  const scrolled = () => { scrolledAt.current = performance.now(); };
  return (
    <div className="lyrics" role="region" aria-label={t("lyrics.title")} tabIndex={0} data-swipe-ignore=""
      onWheel={scrolled} onTouchMove={scrolled} onPointerDown={scrolled} onKeyDown={scrolled}>
      {!lyrics ? <p className="lyrics-note lyrics-loading" role="status">{t("lib.loading")}</p>
        : lines ? <TimedLyrics lines={lines} scrolledAt={scrolledAt} />
        : lyrics.text ? <p className="lyrics-text">{lyrics.text}</p>
        : <div className="lyrics-note" role="status">
            <p>{t(lyrics.failed ? "lyrics.failed" : "lyrics.none")}</p>
            {lyrics.failed && <button type="button" className="btn" onClick={onRetry}>{t("game.retry")}</button>}
          </div>}
      <OverlayScrollbar />
    </div>
  );
}

/** 時刻付きの歌詞：歌っている行を強調して上から 3 分の 1 に保ち、行を押すとそこから再生する */
function TimedLyrics({ lines, scrolledAt }: { lines: LyricLine[]; scrolledAt: MutableRefObject<number> }) {
  const { elapsed } = usePlayerLive();
  const { seek, toggle, isPlaying } = usePlayer();
  const active = lines.filter((line) => line.time <= elapsed).length - 1; // 時刻順なので、過ぎた行の数で決まる
  return <LyricLines lines={lines} active={active} scrolledAt={scrolledAt} onPick={(time) => {
    seek(time);
    if (!isPlaying) toggle();
  }} />;
}

/** 時刻付きの歌詞の見た目。active は歌っている行、scrolledAt は最後に手でスクロールした時刻 */
export function LyricLines({ lines, active, scrolledAt, onPick }: {
  lines: LyricLine[]; active: number; scrolledAt: MutableRefObject<number>; onPick: (time: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const line = list.current?.children[active];
    const box = list.current?.parentElement;
    if (!line || !box) return;
    // 見張り始めたときと、端末の持ち替えなどで枠の大きさが変わったときに呼ばれる
    const observer = new ResizeObserver(() => {
      if (performance.now() - scrolledAt.current >= FOLLOW_AGAIN_MS) scrollToLine(box, line);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [active, scrolledAt]);
  return (
    <ol ref={list} className="lyrics-text lyrics-lines">
      {lines.map((line, i) => (
        <li key={i} aria-current={i === active || undefined}>
          {line.text && <button type="button" onClick={() => {
            scrolledAt.current = -Infinity; // 選んだ行は、すぐに追いかける
            onPick(line.time);
          }}>{line.text}</button>}
        </li>
      ))}
    </ol>
  );
}

/** スマホと中くらいの幅：ジャケットと曲の情報の代わりに出す。trouble は、再生できないときの知らせ */
export function LyricsCard({ track, trouble, action, onClose, children }: { track: QueueItem; trouble: ReactNode; action?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEscape(onClose, { modal: false });
  return (
    <div className="lyrics-card">
      <div className="lyrics-head">
        <span className="lyrics-art">{track.art ? <img key={track.art} src={coverAt(track.art, 160)} alt="" draggable={false} /> : <NoteIcon />}</span>
        <div className="lyrics-track">
          <h2>{track.title}</h2>
          {trouble || <p>{formatArtists(track.artist)}</p>}
        </div>
        {action}
        <button type="button" className="lyrics-close" onClick={onClose} aria-label={t("lyrics.close")} title={t("lyrics.close")}><CloseIcon /></button>
      </div>
      {children}
    </div>
  );
}
