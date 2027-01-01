// 再生キューの一覧（プレーヤーの「キュー」ボタンで開く）。
// 「再生中」の下に「次に再生」の曲を順番どおりに並べ、押すとその曲へ飛ぶ。上へスクロールすると、再生済みの曲が見える。
import { useEffect, useRef } from "react";
import { usePlayer, type QueueItem } from "./PlayerContext";
import { t } from "../i18n";
import type { Notify } from "../NoticeToast";
import { formatTime } from "../screens/playback";
import { MIX_MODES, mixModeDescription, mixModeLabel } from "./playbackPreferences";
import { AutoMixIcon, EqIcon, NoteIcon } from "../icons";
import { coverAt, formatArtists } from "../screens/libraryData";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { SheetGrip } from "../SheetGrip";
import { QueueGrip } from "./QueueGrip";
import { useQueueMenu } from "./useQueueMenu";
import { useQueueSort } from "./useQueueSort";
import { useQueueSwipeRemove } from "./useQueueSwipeRemove";
import { useQueueScroll } from "./useQueueScroll";
import { hasModal } from "../escapeStack";
import { useEscape } from "../useEscape";

const MAX_ROWS = 100; // 一度に並べる数（キューが長くても重くならないように）

type Props = {
  onClose: () => void;
  notify: Notify;
};

export function QueuePanel({ onClose, notify }: Props) {
  const p = usePlayer();
  const ref = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const upcoming = p.upcoming();
  const played = p.played();
  const shownPlayed = played.slice(-MAX_ROWS);
  const shownUpcoming = upcoming.slice(0, MAX_ROWS);
  const sort = useQueueSort([...shownPlayed, ...(p.current ? [{ id: p.currentId, item: p.current, fixed: true }] : []), ...shownUpcoming], p.move);
  const menu = useQueueMenu(notify);
  const swipeRemove = useQueueSwipeRemove();
  const scroll = useQueueScroll<HTMLDivElement>();
  const row = ({ item, pos, id }: { item: QueueItem; pos: number; id: number }, waiting: boolean) => (
    <li key={id} data-queue-delete-label={t("common.delete")} {...sort.rowProps(id)} {...sort.rowEvents(id, false)}
      {...menu.events(() => sort.groupOf(id).map((r) => r.item as QueueItem), swipeRemove.cancel)}>
      <button type="button" className="queue-row" onClick={() => { scroll.follow(); p.playAt(pos); }} title={t("queue.jump")}
        {...swipeRemove.props(waiting ? () => menu.drop(1, () => p.removeFromQueue([item])) : undefined)}>
        <span className="queue-art" aria-hidden="true">
          {item.art ? <img src={coverAt(item.art, 160)} alt="" loading="lazy" /> : <NoteIcon />}
        </span>
        <span className="queue-meta">
          <span className="queue-title">{item.title}</span>
          <span className="queue-sub">{formatArtists(item.artist)}</span>
          {item.discoveryReason && <span className="queue-sub">{item.discoveryReason}</span>}
        </span>
        <span className="queue-time">{formatTime(item.durationSec)}</span>
      </button>
      <QueueGrip id={id} title={item.title} sort={sort} />
    </li>
  );

  // 外側をクリック・Esc で閉じる（キューのボタンそのものは、ボタンの側で開閉する）。
  // 曲のメニューや窓が開いているときは、そちらだけを閉じる。メニューが先に片付くと区別できないので、capture で先に受ける。
  // 横に持ったスマホでは、キューの隣に曲の情報と操作が並ぶので、そこを押しても閉じない
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!hasModal() && el !== scrim.current && !ref.current?.contains(el) && !el.closest(".pl-queue-btn, .toast, .phone-landscape .now-info")) onClose();
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [onClose]);
  useEscape(onClose, { modal: false }); // キューは窓ではない（再生の操作は止めない）

  return (
    <>
    {/* スマホ：後ろを暗くする膜。指を離したとき（click）に閉じ、下のボタンを押したことにしない */}
    <div ref={scrim} className="menu-scrim queue-scrim" aria-hidden="true" data-swipe-ignore="" onClick={onClose} />
    <aside ref={ref} className="queue" aria-label={t("player.queue")} data-swipe-ignore="">
      <SheetGrip onClose={onClose} scrim={scrim} />
      <div className="queue-head">
        <h2>{t("player.queue")}</h2>
        {p.repeat !== "off" && <span className="queue-tag">{t(p.repeat === "one" ? "queue.repeatOne" : "queue.repeat")}</span>}
        {/* 曲のつなぎ方（オフ／AutoMix／Dpgk-Remix）：これから流れる曲の「つなぎ方」なので、キューの一覧に置く
            （これから流れる曲の話なので、キューの上に置く）。設定の「再生」と同じもので、どちらで変えても両方に反映される */}
        <div className="queue-mix" role="group" aria-label={t("mix.label")}>
          {MIX_MODES.map((value) => (
            <button
              key={value}
              type="button"
              className={p.mixMode === value ? "queue-automix on" : "queue-automix"}
              data-dopa="automix"
              data-mix={value}
              aria-pressed={p.mixMode === value}
              title={`${mixModeLabel(value)}${t("common.colon")}${mixModeDescription(value)}`}
              onClick={() => p.setMixMode(value)}
            >
              {value !== "off" && <AutoMixIcon />}
              {mixModeLabel(value)}
            </button>
          ))}
        </div>
      </div>

      <div className="queue-body" ref={scroll.ref} onScroll={scroll.onScroll} {...sort.scopeProps}>
        {played.length > 0 && (
          <>
            <div className="queue-label" data-queue-anchor="label">
              {t("queue.played")}<span className="queue-count">{t("common.songCount", { count: played.length })}</span>
            </div>
            {played.length > MAX_ROWS && <p className="queue-more" data-queue-anchor="note">{t("queue.more", { count: played.length - MAX_ROWS })}</p>}
            <ol className="queue-list queue-played">
              {shownPlayed.map((r) => row(r, false))}
            </ol>
          </>
        )}
        <div className="queue-label" data-queue-now="" data-queue-anchor="label">{t("queue.nowPlaying")}</div>
        {p.current ? (
          <div className="queue-row is-current" {...sort.currentProps(p.currentId)} {...menu.events(() => (p.current ? [p.current] : []))}>
            <span className="queue-art" aria-hidden="true">
              {p.current.art ? <img src={coverAt(p.current.art, 160)} alt="" /> : <NoteIcon />}
            </span>
            <span className="queue-meta">
              <span className="queue-title">{p.current.title}</span>
              <span className="queue-sub">{formatArtists(p.current.artist)}</span>
              {p.current.discoveryReason && <span className="queue-sub" title={p.current.discoveryReason}>{p.current.discoveryReason}</span>}
            </span>
            <EqIcon playing={p.isPlaying} className="queue-eq" />
          </div>
        ) : (
          <p className="queue-empty">{t("player.idle")}</p>
        )}

        <div className="queue-label" data-queue-anchor="label">
          {t("now.upNext")}{upcoming.length > 0 && <span className="queue-count">{t("common.songCount", { count: upcoming.length })}</span>}
          {upcoming.length > 0 && <button type="button" className="queue-clear" data-dopa="remove" onClick={() => menu.drop(upcoming.length, p.clearUpcoming)}>{t("queue.clear")}</button>}
        </div>
        {upcoming.length === 0 ? (
          <p className="queue-empty" data-queue-anchor="note">
            {t(p.repeat === "all" && p.current ? "queue.loop" : "queue.end")}
          </p>
        ) : (
          <ol className="queue-list">
            {shownUpcoming.map((r) => row(r, true))}
          </ol>
        )}
        {upcoming.length > MAX_ROWS && <p className="queue-more" data-queue-anchor="note">{t("queue.more", { count: upcoming.length - MAX_ROWS })}</p>}
        <OverlayScrollbar />
      </div>
      {menu.element}
    </aside>
    </>
  );
}
