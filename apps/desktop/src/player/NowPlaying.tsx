// 再生画面（プレーヤーのジャケットを押すと開く）。
// 今の曲を大きなジャケットで見せる。操作は画面下部のプレーヤーをそのまま使う（同じボタンを二重に置かない）。
import { AddToPlaylistButton } from "./AddToPlaylistButton";
import { NowControls } from "./NowControls";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type { Notify } from "../NoticeToast";
import type { CSSProperties } from "react";
import "./NowPlaying.css";
import { usePlayer, type QueueItem } from "./PlayerContext";
import { formatTime } from "../screens/playback";
import { BackIcon, LyricsIcon, NoteIcon, PencilIcon } from "../icons";
import { burstDopaGlitter } from "../dopagakiBus";
import { DopagakiSpectrum } from "../DopagakiSpectrum";
import { startTrackDrag, useLibrary } from "../library/LibraryContext";
import { NewPlaylistDialog } from "../screens/NewPlaylistDialog";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { useEscape } from "../useEscape";
import { addSample, closesSheet, SHEET_AXIS_PX, SHEET_EASE, SHEET_SETTLE_MS, type SheetSample } from "../sheetDrag";
import type { Theme } from "../themes";
import { LyricsCard, LyricsText } from "./Lyrics";
import { parseLrc } from "./lyricsText";
import { useLyrics } from "./useLyrics";
import { usePlayerSwipe } from "./usePlayerSwipe";
import { TrackArtistLinks, TrackMetadataLink, type OpenTrackDetail } from "./TrackMetadataLink";
import { StarRating } from "./StarRating";
import { TrackMarks } from "./TrackMarks";
import { coverAt, formatArtists } from "../screens/libraryData";
import { QueueGrip } from "./QueueGrip";
import { useQueueMenu } from "./useQueueMenu";
import { useQueueSort } from "./useQueueSort";
import { useQueueSwipeRemove } from "./useQueueSwipeRemove";
import { useQueueScroll } from "./useQueueScroll";
import { reducedMotion, TOUCH } from "../device";
import { DOUBLE_TAP_SEEK_SEC, registerTap, sideOf, type TapMemory, type TapSide } from "./doubleTapSeek";
import "./NowLandscape.css"; // ほかの部品の指定より後に読む

// 「次に再生」は、キューの残り全部をスクロールして見られる。全曲を再生しているときは数千曲になるので、
// はじめはこの数だけ描き、下の端に近づいたら同じ数ずつ足す
const DESKTOP_LYRICS_KEY = "mujica.nowTab"; // 広い画面で最後に選んだ表示を引き継ぐ
const PLAYED_MAX = 100; // 「再生済み」に並べる数（新しいほうから）
const NEXT_PAGE = 50;
const NEXT_MORE_PX = 240; // 下の端からこの距離まで来たら、続きを描く

type Props = {
  onClose: () => void;
  playlistRequest: boolean;
  onPlaylistRequestHandled: () => void;
  notify: Notify;
  canDragToPlaylist: boolean; // 再生画面とサイドバーの一覧を同時に操作できる幅か
  onOpenTrackDetail: OpenTrackDetail;
  startWithLyrics?: boolean; // 歌詞を出した状態で開く（歌詞の編集から戻ったとき）
  onEditLyrics: (trackId: string) => void; // 今の曲の歌詞の編集を開く
  edgeBack?: boolean; // 左端の払いで再生画面を閉じられるか
  mobile?: boolean; // スマホか（縦も横も。操作ボタンをこの画面の中に出す）
  canTimeLyrics?: boolean; // 歌詞の編集で、時刻を付けられる幅か
  wide?: boolean; // 広い幅か（曲の情報の下に、再生キューと歌詞を出す）
  theme: Theme; // 歌詞を出している間、この画面だけを同じスキンの暗い色合いにする
};

// ダブルタップの対象にしない場所（それぞれの操作がある所）
const TAP_IGNORE = "button, a, input, select, label, ol, dialog, .menu, .queue, [role=slider], [data-swipe-ignore]";
const CONTROLS_SIDE_PX = 48; // 下の操作の左右の余白も、操作の場所とみなす
const SKIP_STREAK_BELOW_PX = 46; // 10 秒送りの光の筋を、押した高さからどれだけ下に出すか（「+10」の文字に重ねない）
const TAP_SLOP_PX = 12; // これより指が動いたら、タップではない（曲送りや、閉じる操作）
const TAP_MAX_MS = 300; // これより長く触れていたら、タップではない

// 「次に再生」の一覧。上へスクロールすると、再生済みの曲が見える
function QueueList({ notify }: { notify: Props["notify"] }) {
  const p = usePlayer();
  const [nextLimit, setNextLimit] = useState(NEXT_PAGE);
  const upcoming = p.upcoming();
  const played = p.played();
  const shownPlayed = played.slice(-PLAYED_MAX);
  const shownUpcoming = upcoming.slice(0, nextLimit);
  // 今の曲は、この一覧には無い。再生済みとの境目の見出し「次に再生」を、今の曲の目印にする
  const sort = useQueueSort([...shownPlayed, ...(p.current && played.length ? [{ id: p.currentId, item: p.current, fixed: true }] : []), ...shownUpcoming], p.move);
  const menu = useQueueMenu(notify);
  const swipeRemove = useQueueSwipeRemove();
  const scroll = useQueueScroll<HTMLOListElement>();

  const row = ({ item, pos, id }: { item: QueueItem; pos: number; id: number }, waiting: boolean, now = false) => (
    <li key={id} className={waiting ? undefined : "now-next-played"} data-queue-now={now ? "" : undefined}
      data-queue-delete-label={t("common.delete")} {...sort.rowProps(id)} {...sort.rowEvents(id, true)}
      {...menu.events(() => sort.groupOf(id).map((r) => r.item as QueueItem), swipeRemove.cancel)}>
      <button type="button" onClick={() => { scroll.follow(); p.playAt(pos); }} title={t("queue.jump")}
        {...swipeRemove.props(waiting ? () => menu.drop(1, () => p.removeFromQueue([item])) : undefined)}>
        <span className="now-next-title">{item.title}</span>
        <span className="now-next-artist">{formatArtists(item.artist)}</span>
        <span className="now-next-time">{formatTime(item.durationSec)}</span>
      </button>
      <QueueGrip id={id} title={item.title} sort={sort} />
    </li>
  );
  const clear = upcoming.length > 0 && <button type="button" className="queue-clear" data-dopa="remove" onClick={() => menu.drop(upcoming.length, p.clearUpcoming)}>{t("queue.clear")}</button>;
  return (
    <div className="now-next">
      {/* この一覧だけがスクロールする。見出しは動かず、再生済みの曲が見えている間だけ「再生済み」に変わる */}
      <div className="now-next-label" data-played={scroll.above || undefined}>{t(scroll.above ? "queue.played" : "now.upNext")}{clear}</div>
      <ol
        ref={scroll.ref}
        {...sort.scopeProps}
        onScroll={(e) => {
          scroll.onScroll();
          const el = e.currentTarget;
          if (nextLimit < upcoming.length && el.scrollHeight - el.scrollTop - el.clientHeight < NEXT_MORE_PX) {
            setNextLimit((n) => n + NEXT_PAGE);
          }
        }}
      >
        {played.length > PLAYED_MAX && <li className="now-next-note" data-queue-anchor="note">{t("queue.more", { count: played.length - PLAYED_MAX })}</li>}
        {shownPlayed.map((r) => row(r, false))}
        {played.length > 0 && <li className="now-next-label" {...sort.currentProps(p.currentId)}><span>{t("now.upNext")}</span>{clear}</li>}
        {upcoming.length === 0 && <li className="now-next-note" data-queue-now="" data-queue-anchor="note">{t(p.repeat === "all" ? "queue.loop" : "queue.end")}</li>}
        {shownUpcoming.map((r, i) => row(r, true, i === 0))}
        <OverlayScrollbar as="li" />
      </ol>
      {menu.element}
    </div>
  );
}

export function NowPlaying({ onClose, notify, canDragToPlaylist, onOpenTrackDetail, mobile, wide, canTimeLyrics, theme, edgeBack, playlistRequest, onPlaylistRequestHandled, startWithLyrics = false, onEditLyrics }: Props) {
  const p = usePlayer();
  const screenRef = useRef<HTMLElement>(null);
  const dragPreview = useRef<HTMLSpanElement>(null);
  const playlistTrigger = useRef<HTMLButtonElement>(null);
  // 名前を入力している間に次の曲へ進んでも、メニューで選んだ曲を入れる。
  const [newPlaylistTrack, setNewPlaylistTrack] = useState<{ id: string; title: string } | null>(null);
  const closeNewPlaylist = () => {
    setNewPlaylistTrack(null);
    window.requestAnimationFrame(() => playlistTrigger.current?.focus());
  };
  const swipe = usePlayerSwipe(screenRef, p, undefined, edgeBack);
  const { byId, online, demo } = useLibrary();
  const { lyrics, retry } = useLyrics(p.current);
  const lyricsButton = useRef<HTMLButtonElement>(null);
  const [lyricsOpen, setLyricsOpen] = useState(startWithLyrics);
  const [wideLyricsOpen, setWideLyricsOpen] = useState(() => {
    try { return localStorage.getItem(DESKTOP_LYRICS_KEY) === "lyrics"; } catch { return false; }
  });
  const desktopLyrics = wide && wideLyricsOpen;
  const lyricsEnabled = wide ? wideLyricsOpen : lyricsOpen;
  const showsLyrics = lyricsOpen && !wide; // 狭い画面では、ジャケットの代わりに歌詞を出す
  const setDesktopLyrics = useCallback((enabled: boolean) => {
    setWideLyricsOpen(enabled);
    try { localStorage.setItem(DESKTOP_LYRICS_KEY, enabled ? "lyrics" : "queue"); } catch { /* 表示は切り替えられる */ }
  }, []);
  const toggleLyrics = () => {
    if (wide) setDesktopLyrics(!wideLyricsOpen);
    else setLyricsOpen(!lyricsOpen);
  };
  const closeLyrics = () => {
    setLyricsOpen(false);
    lyricsButton.current?.focus();
  };

  // P でこの画面を開いたあとは、通常の追加ボタンと同じメニューを出す。
  useLayoutEffect(() => {
    if (!playlistRequest) return;
    // 歌詞表示で追加ボタンを隠しているときは、キューに戻してからメニューを開く。
    if (desktopLyrics) {
      setDesktopLyrics(false);
      return;
    }
    onPlaylistRequestHandled();
    if (playlistTrigger.current?.getAttribute("aria-expanded") === "false") {
      playlistTrigger.current.click();
    }
  }, [playlistRequest, onPlaylistRequestHandled, desktopLyrics, setDesktopLyrics]);

  useEscape(onClose, { modal: false }); // 再生画面は窓ではない（下の画面のキー操作は止めない）
  // 広い画面の歌詞は、Esc で先にキューの表示へ戻す（再生画面より後に積むので、こちらが先に閉じる）
  useEscape(() => setDesktopLyrics(false), { active: desktopLyrics, modal: false });

  // 指の端末：再生画面を、下から出るシートとして扱う。
  //   ・縦に動かすと、画面そのものが指に付いて下がる（スクロールの途中や、一覧・バーの上からは始めない）
  //   ・離したとき、十分に下げたか素早く払っていれば、下まで滑らせて閉じる。そうでなければ元へ戻す
  //   ・中身が画面に収まっているときは、上への動きで画面を動かさない（iPhone のゴムのような伸びも出さない）
  //   ・横の動きは曲送り（usePlayerSwipe）に任せる
  const sheet = useRef<{ close: () => void } | null>(null);
  const hasTrack = !!p.current;
  useEffect(() => {
    const screen = screenRef.current;
    if (!screen || !TOUCH || !mobile) {
      sheet.current = null;
      return;
    }
    const scroller = () => screen.querySelector<HTMLElement>(".now-main");
    // 後ろの画面がどれだけ見えているか（0：開ききっている、1：下まで下げた）を、アプリの枠に知らせる。
    // 後ろの見出し・中身・ミニプレーヤー・タブの濃さは、これに合わせて CSS で変わる
    const app = screen.closest<HTMLElement>(".app");
    const reveal = (ratio: number, animate: boolean) => {
      app?.style.setProperty("--now-behind", String(Math.round(Math.min(1, Math.max(0, ratio)) * 1000) / 1000));
      app?.style.setProperty("--now-settle", animate && !reducedMotion() ? `${SHEET_SETTLE_MS}ms` : "0s");
    };
    let start: { x: number; y: number } | null = null;
    let axis: "vertical" | "horizontal" | null = null;
    let offset = 0; // 今、下げている量
    let samples: SheetSample[] = []; // 離す直前の速さを測るための記録
    let closing = false; // 下まで滑らせている途中。滑り終えたら（transitionend）閉じる

    const place = (y: number, animate: boolean) => {
      offset = y;
      screen.style.transition = animate && !reducedMotion() ? `transform ${SHEET_SETTLE_MS}ms ${SHEET_EASE}, background-color ${SHEET_SETTLE_MS}ms ${SHEET_EASE}` : "none";
      screen.style.transform = y > 0 ? `translateY(${y}px)` : "";
      reveal(y / Math.max(1, screen.clientHeight), animate);
      if (y > 0) screen.setAttribute("data-sheet-dragging", "");
      else screen.removeAttribute("data-sheet-dragging");
    };
    // 下まで滑らせてから閉じる（閉じるボタンからも使う）
    const close = () => {
      if (closing) return;
      if (reducedMotion() || offset >= screen.clientHeight) {
        onClose();
        return;
      }
      closing = true;
      screen.style.pointerEvents = "none";
      place(screen.clientHeight, true);
    };
    const slid = (event: TransitionEvent) => {
      if (closing && event.target === screen && event.propertyName === "transform") onClose();
    };
    sheet.current = { close };

    const onStart = (e: TouchEvent) => {
      const target = e.target as Element;
      let scrolled = false;
      for (let el: Element | null = target; el && screen.contains(el); el = el.parentElement) scrolled ||= el.scrollTop > 0;
      // 一覧（キュー）・バー・メニュー・窓の上と、2 本指の操作は、それぞれの操作に任せる
      start = e.touches.length === 1 && !scrolled && !target.closest("ol, input, .menu, .queue, dialog, [data-swipe-ignore]")
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      axis = null;
      samples = start ? addSample([], { y: start.y, at: e.timeStamp }) : [];
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!axis) {
        if (Math.abs(dx) < SHEET_AXIS_PX && Math.abs(dy) < SHEET_AXIS_PX) {
          // まだ向きが決まらない間も、縦寄りならスクロールを始めさせない（始まると、あとから止められない）
          if (Math.abs(dy) >= Math.abs(dx)) e.preventDefault();
          return;
        }
        axis = Math.abs(dy) > Math.abs(dx) ? "vertical" : "horizontal";
      }
      if (axis !== "vertical") return;
      const main = scroller();
      const overflows = !!main && main.scrollHeight - main.clientHeight > 1;
      if (dy < 0 && overflows) {
        // 収まらない小さな画面では、上への動きはふつうのスクロールにする
        start = null;
        place(0, true);
        return;
      }
      e.preventDefault();
      samples = addSample(samples, { y: e.touches[0].clientY, at: e.timeStamp });
      place(Math.max(0, dy), false);
    };
    const onEnd = () => {
      if (!start || axis !== "vertical") {
        start = null;
        return;
      }
      start = null;
      if (closesSheet(offset, screen.clientHeight, samples)) close();
      else place(0, true);
    };
    const onCancel = () => {
      start = null;
      place(0, true);
    };
    screen.addEventListener("touchstart", onStart, { passive: true });
    screen.addEventListener("touchmove", onMove, { passive: false });
    screen.addEventListener("touchend", onEnd, { passive: true });
    screen.addEventListener("touchcancel", onCancel, { passive: true });
    screen.addEventListener("transitionend", slid);
    screen.addEventListener("transitioncancel", slid);
    return () => {
      screen.removeEventListener("transitionend", slid);
      screen.removeEventListener("transitioncancel", slid);
      sheet.current = null;
      app?.style.removeProperty("--now-behind");
      app?.style.removeProperty("--now-settle");
      screen.removeEventListener("touchstart", onStart);
      screen.removeEventListener("touchmove", onMove);
      screen.removeEventListener("touchend", onEnd);
      screen.removeEventListener("touchcancel", onCancel);
    };
  }, [hasTrack, mobile, onClose]);
  // 指の端末：左側をダブルタップで 10 秒戻し、右側で 10 秒送り（ボタン・リンク・下の操作の上では反応しない）
  const [skipped, setSkipped] = useState<{ side: TapSide; x: number; y: number; key: number } | null>(null);
  const seekBy = useRef(p.seekBy);
  seekBy.current = p.seekBy;
  useEffect(() => {
    const screen = screenRef.current;
    if (!screen || !TOUCH || !mobile) return;
    let down: { x: number; y: number; at: number } | null = null;
    let memory: TapMemory = null;
    // 下の操作（バー・再生ボタン）の高さから下は、ボタンのすき間でも反応させない
    const onControls = (x: number, y: number) => {
      const box = screen.querySelector(".now-controls")?.getBoundingClientRect();
      return !!box && y >= box.top - TAP_SLOP_PX && x >= box.left - CONTROLS_SIDE_PX && x <= box.right + CONTROLS_SIDE_PX;
    };
    const onStart = (e: TouchEvent) => {
      const target = e.target as Element;
      down = e.touches.length === 1 && !target.closest(TAP_IGNORE) && !onControls(e.touches[0].clientX, e.touches[0].clientY)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp } : null;
      if (!down) memory = null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!down || e.touches.length > 0) return;
      const touch = e.changedTouches[0];
      const tapped = Math.hypot(touch.clientX - down.x, touch.clientY - down.y) <= TAP_SLOP_PX && e.timeStamp - down.at <= TAP_MAX_MS;
      down = null;
      const box = screen.getBoundingClientRect();
      // ジャケットの上では、ジャケットの左右で決める（横に持つと、ジャケットは画面の左半分にある）
      const area = (e.target as Element).closest(".now-art-slot")?.getBoundingClientRect() ?? box;
      const result = registerTap(memory, tapped ? sideOf(touch.clientX - area.left, area.width) : null, e.timeStamp);
      memory = result.memory;
      if (!result.seek) return;
      e.preventDefault(); // 2 回目のタップで、画面の拡大や文字の選択が起きないように
      seekBy.current(result.seek === "back" ? -DOUBLE_TAP_SEEK_SEC : DOUBLE_TAP_SEEK_SEC);
      setSkipped({ side: result.seek, x: touch.clientX - box.left, y: touch.clientY - box.top, key: e.timeStamp });
      // D.P.G.K. がオンなら、真ん中から、「+10」の文字の下を通して、進む向きへ光の筋を走らせる（曲送りのボタンと同じ）
      burstDopaGlitter({ kind: "press", press: result.seek === "back" ? "prev" : "next", x: area.left + area.width / 2, y: touch.clientY + SKIP_STREAK_BELOW_PX });
    };
    screen.addEventListener("touchstart", onStart, { passive: true });
    screen.addEventListener("touchend", onEnd, { passive: false });
    return () => {
      screen.removeEventListener("touchstart", onStart);
      screen.removeEventListener("touchend", onEnd);
    };
  }, [hasTrack, mobile]);
  // 閉じるボタン：指の端末では、シートを下へ滑らせて閉じる
  const closeByButton = () => (sheet.current ? sheet.current.close() : onClose());

  // 曲がなくなったら（ライブラリから外したなど）閉じる
  useEffect(() => {
    if (!p.current) onClose();
  }, [p.current, onClose]);

  const track = p.current;
  if (!track) return null;
  const art = track.art && coverAt(track.art, 960); // 大きく見せる画面だけ、大きい版を使う
  // 小さい版は下の帯ですでに読み込んである。大きい版が届くまで、これを下に敷いて先に見せる
  const smallArt = track.art && coverAt(track.art, 160);
  const catalogId = byId.get(track.id)?.track.id;
  // 作曲者（タグにある曲だけ）。押すと、その人のページで作曲した曲を見られる
  const composer = byId.get(track.id)?.track.composer?.trim();
  const canDrag = canDragToPlaylist && !!catalogId;
  const swipeOffset = swipe ? swipe.ratio * (swipe.dir === "right" ? 32 : -32) : 0;
  const dark = showsLyrics ? { "data-theme": theme, "data-tone": "dark" } : undefined;
  const lyricsText = <LyricsText key={track.id} lyrics={lyrics} onRetry={retry} />; // 曲が替わったら、先頭から見せる
  const playbackError = mobile && p.error && !p.reconnecting && <div className="now-playback-error" role="alert">{p.error}</div>;
  const lyricsToggle = (
    <button ref={lyricsButton} type="button" className={`pl-btn pl-mode now-lyrics-toggle${lyricsEnabled ? " on" : ""}`} aria-pressed={lyricsEnabled}
      aria-label={t("lyrics.title")} title={t("lyrics.title")}
      disabled={!lyricsEnabled && !!lyrics && !lyrics.text && !lyrics.failed} // 歌詞の無い曲
      onClick={toggleLyrics}>
      <LyricsIcon />
    </button>
  );

  // 歌詞の編集を開く鉛筆。スマホの幅では時刻を付けられないので、直せる時刻のある歌詞にだけ出す
  const entry = byId.get(track.id);
  const canEditLyrics = !demo && online && !!entry?.server && !entry.server.source_missing && !!lyrics && !lyrics.failed
    && (canTimeLyrics || (!!lyrics.text && parseLrc(lyrics.text) !== null));
  const editLyrics = canEditLyrics && (
    <button type="button" className={wide ? "pl-btn pl-mode now-lyrics-edit" : "lyrics-close"} aria-label={t("lyricsEdit.title")} title={t("lyricsEdit.title")}
      onClick={() => onEditLyrics(track.id)}><PencilIcon /></button>
  );

  const albumLink = <TrackMetadataLink kind="album" text={track.album} className="now-album"
    onOpen={catalogId ? () => onOpenTrackDetail("album", catalogId) : undefined} />;

  return (
    <section ref={screenRef} className="now" aria-label={t("now.label")} data-swiping={swipe ? "" : undefined}
      style={{ "--now-swipe-x": `${swipeOffset}px` } as CSSProperties}>
      {/* 背景：ジャケットをぼかして敷く（無ければブランドのグラデ） */}
      {art && (
        // 強くぼかして薄く敷くだけなので、小さい版で足りる（大きい版を待たずに出せる）
        <div className="now-bg" style={{ "--now-art": `url("${smallArt}")` } as CSSProperties} aria-hidden="true" />
      )}

      {/* 歌詞を出している間、画面全体を薄暗くする面。消すときも滑らかに戻るように、置いたまま濃さだけを変える */}
      {!wide && <div className="lyrics-dim" data-on={showsLyrics || undefined} data-theme={theme} data-tone="dark"
        style={{ "--now-art": smallArt ? `url("${smallArt}")` : "none" } as CSSProperties} aria-hidden="true" />}

      <button type="button" className="now-close" onClick={closeByButton} aria-label={t("player.closeNow")} title={t("now.closeHint")}>
        <BackIcon />
      </button>

      {skipped && (
        <div key={skipped.key} className="now-skipped" data-side={skipped.side} role="status" style={{ "--skip-x": `${skipped.x}px`, "--skip-y": `${skipped.y}px` } as CSSProperties}
          onAnimationEnd={(e) => { if (e.animationName === "now-skipped") setSkipped(null); }}>
          <span className="now-skipped-arrows" aria-hidden="true"><i /><i /><i /></span>
          <b>{skipped.side === "back" ? `−${DOUBLE_TAP_SEEK_SEC}` : `+${DOUBLE_TAP_SEEK_SEC}`}</b>
        </div>
      )}

      <div className={showsLyrics ? "now-main with-lyrics" : "now-main"} {...dark}>
        {showsLyrics && (
          <LyricsCard track={track} onClose={closeLyrics} action={editLyrics}
            trouble={mobile && p.reconnecting ? <p role="status">{t("player.reconnecting")}</p> : playbackError}>
            {lyricsText}
          </LyricsCard>
        )}
        {/* スマホでは、曲の情報と操作を置いた残りの高さを、ジャケットの置き場所にする */}
        {!showsLyrics && <div className="now-art-slot">
        <div className="now-art-stage">
          <DopagakiSpectrum />
          {canDrag && <span ref={dragPreview} className="now-drag-preview" aria-hidden="true">
            {art ? <img src={art} alt="" draggable={false} /> : <NoteIcon />}
          </span>}
          <div className="now-art" draggable={canDrag}
            style={smallArt ? { "--now-art-low": `url("${smallArt}")` } as CSSProperties : undefined}
            title={canDrag ? t("now.dragHint") : undefined}
            onDragStart={(event) => {
              if (!canDrag || !catalogId) return;
              startTrackDrag(event, [catalogId], track.title);
              const preview = dragPreview.current;
              if (!preview) return;
              // 小さな見本だけをブラウザーに渡し、元のジャケットはその場に残す。
              preview.style.visibility = "visible";
              event.dataTransfer.setDragImage(preview, preview.offsetWidth / 2, preview.offsetHeight / 2);
              window.requestAnimationFrame(() => preview.style.removeProperty("visibility"));
            }}
          >
            {/* 曲ごとに作り直す（同じ要素の src を替えると、新しい画像が届くまで前の曲のジャケットが残る） */}
            {art ? <img key={art} src={art} alt="" draggable={false} /> : <NoteIcon />}
          </div>
        </div>
        </div>}
        <div className="now-info">
          {!showsLyrics && <div className="now-track-details">
            <div className="now-kind" role={mobile && p.reconnecting ? "status" : undefined}>
              {p.reconnecting ? t("player.reconnecting") : t(p.isPlaying ? "now.playing" : "now.paused")}
            </div>
            {playbackError}
            <h2 className="now-title">{track.title}</h2>
            <TrackArtistLinks text={track.artist} className="now-artist"
              onOpen={catalogId ? (name) => onOpenTrackDetail("artist", catalogId, name) : undefined} />
            {wide ? <div className="now-album-row">{albumLink}{desktopLyrics && editLyrics}{lyricsToggle}</div> : albumLink}
            {!desktopLyrics && <>
              {composer && (
                <div className="now-composer">
                  <span className="now-composer-label">{t("now.composer")}</span>
                  <TrackArtistLinks text={composer}
                    onOpen={catalogId ? (name) => onOpenTrackDetail("artist", catalogId, name) : undefined} />
                </div>
              )}
              <TrackMarks trackId={track.id} className="now-marks" onNotice={notify} />
              <StarRating trackId={track.id} className="now-stars" onNotice={notify} />
            </>}
          </div>}
          {/* 曲送りで古い曲の追加メニューを閉じ、次の曲を誤って追加しない。
              スマホでは、キューなどと同じ下の列に＋だけで並べて、画面の高さに収める（縦にはみ出してスクロールさせない） */}
          {mobile && (
            <NowControls notify={notify} extra={<>
              {lyricsToggle}
              <AddToPlaylistButton key={track.id} wrap="now-playlist-mini" className="pl-btn pl-mode" iconOnly trackId={track.id} notify={notify} ref={playlistTrigger}
                onCreate={(id) => setNewPlaylistTrack({ id, title: track.title })} />
            </>} />
          )}
          {!mobile && !desktopLyrics && (
            <div className="now-actions">
              <AddToPlaylistButton key={track.id} title={t("app.withKey", { label: t("now.addToPlaylist"), key: "P" })} trackId={track.id} notify={notify} ref={playlistTrigger}
                onCreate={(id) => setNewPlaylistTrack({ id, title: track.title })} />
              {!wide && lyricsToggle}
            </div>
          )}

          {wide && (
            <div className={desktopLyrics ? "now-side now-side-lyrics" : "now-side"}>
              {desktopLyrics ? lyricsText : <QueueList notify={notify} />}
            </div>
          )}
        </div>
        <OverlayScrollbar />
      </div>
      {newPlaylistTrack && <NewPlaylistDialog tracks={{ ids: [newPlaylistTrack.id], label: newPlaylistTrack.title }} onClose={closeNewPlaylist} notify={notify} />}
    </section>
  );
}
