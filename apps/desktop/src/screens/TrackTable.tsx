// 曲の表。「曲」の一覧と、プレイリスト・アルバム・アーティスト・ジャンル・季節の曲のページで共通。
// 行のクリック・長押し・払う・ドラッグの受け取りと、列の出し方はここで決め、何をするかは呼ぶ側（Library.tsx）が渡す
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { TOUCH } from "../device";
import { startDragReorder } from "../dragReorder";
import { MarqueeLabel } from "../MarqueeLabel";
import { ChevronRightIcon, EqIcon, MoreIcon, NoteIcon, PauseIcon, PlayIcon } from "../icons";
import { TRACKS_LABEL_MIME, TRACKS_MIME, useLibrary } from "../library/LibraryContext";
import { leavesList, type TrackMark } from "../listening/listeningData";
import type { Notify } from "../NoticeToast";
import { usePlayer } from "../player/PlayerContext";
import { QueueGrip } from "../player/QueueGrip";
import { TrackArtistLinks, TrackMetadataLink } from "../player/TrackMetadataLink";
import { StarsView } from "../player/StarRating";
import { MARK_CHOICES, MarkButton, TrackMarks } from "../player/TrackMarks";
import { useQueueSort } from "../player/useQueueSort";
import { DownloadAllCell, DownloadCell } from "./DownloadCells";
import { formatGenres } from "./genreStyle";
import { trackColumns } from "./gridView";
import { coverAt, formatArtists, isUnsetLabel, nextSort, type Sort, type SortKey, type Track } from "./libraryData";
import { formatTime } from "./playback";
import type { RowWindow } from "./rowWindow";
import { SelectionMark } from "./SelectionMark";
import { useStickyHeadClip } from "./stickyHeadClip";
import type { LibraryDownloads } from "./useLibraryDownloads";
import { useLongPress, type HoldPoint } from "./useLongPress";
import { useRowSwipe, type RowSwipeActions } from "./useRowSwipe";

// 行の右端の評価が使う幅（評価の無い .c-more の幅との差）。添え字は、出す評価の数
const ROW_MARKS_PX = TOUCH ? [0, 40, 76] : [0, 26, 52, 78];
const NO_MARKS: TrackMark[] = [];

type Props = {
  tracks: Track[];
  drawn: RowWindow; // 描く範囲。前後の残りは、同じ高さのすき間にする（useRowWindow.ts）
  onTable: (el: HTMLTableElement | null) => void;
  // 見た目
  frameRef: (el: HTMLDivElement | null) => void; // 表の実際の幅を測る枠
  width: number; // その幅
  thumbSize?: number; // 行の左のジャケットの大きさ（「曲」の一覧だけ変えられる）
  inAlbum: boolean; // アルバムのページか。見出しに同じジャケットと名前が出ているので、行には出さない
  composedFrom: number | null; // アーティストのページで、ここから先が作曲した曲
  headInto: HTMLElement | null; // 列見出しを、スクロールする本文の外に描くときの置き場所
  sort?: { value: Sort; set: (next: (cur: Sort) => Sort) => void }; // 列見出しで並べ替えられるとき
  listedMarks: TrackMark[]; // この一覧の条件になっている評価。押すと曲が一覧から消えるので、行には出さない
  flashId: string | null; // 場所を見せるために光らせる曲
  menuId: string | null; // メニューを開いている曲
  // 曲
  artOf: (id: string, hasCover: boolean) => string | null;
  playable: (track: Track) => boolean;
  onPlay: (index: number) => void;
  onMenu: (e: MouseEvent, id: string) => void;
  onAlbum: (track: Track) => void; // その曲のアルバムのページを開く
  onArtist: (artist: string) => void;
  swipeActions: (tracks: Track[]) => RowSwipeActions;
  notify: Notify;
  // 選択
  selected: ReadonlySet<string>;
  selectedIds: string[]; // 選んだ曲（表の並びの順）
  selecting: boolean; // 指の端末で、押すと選ぶ・外す状態か
  onRowClick: (e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">, id: string) => void;
  onShowRow: (index: number) => boolean; // その行を描く（長い表では、見えている所の近くだけを描いているため）
  onToggle: (id: string) => void;
  onHold: (at: HoldPoint, id: string) => void;
  // 動かす
  active: boolean; // 操作できるか（隠れたら、途中の並べ替えをやめる）
  locked: boolean; // 読み込みや保存の途中（並べ替えを始めない）
  draggable: boolean;
  onDragging: (dragging: boolean) => void;
  orderable: boolean; // 行の間に落とすと並べ替えられるか
  onReorder: (ids: string[], target: string, after: boolean) => void;
  // 端末への保存
  downloads: LibraryDownloads;
  bulkDownload: boolean; // 列見出しから、まとめて保存できるページか
  deviceOnly: boolean;
};

export function TrackTable({
  tracks, drawn, onTable, frameRef, width, thumbSize, inAlbum, composedFrom, headInto, sort, listedMarks, flashId, menuId, artOf, playable, onPlay, onMenu, onAlbum, onArtist, swipeActions, notify,
  selected, selectedIds, selecting, onRowClick, onShowRow, onToggle, onHold, active, locked, draggable, onDragging, orderable, onReorder, downloads, bulkDownload, deviceOnly,
}: Props) {
  const player = usePlayer();
  const { byId, canMark, marks, stars } = useLibrary();
  const currentId = player.current?.id;
  const playingId = currentId ? byId.get(currentId)?.track.id ?? currentId : null;
  const longPress = useLongPress();
  const rowSwipe = useRowSwipe();
  const headClip = useStickyHeadClip(); // 列見出しが本文の中で上に止まるとき、見出しの下に入った行を切り取る
  const tableRef = useCallback((el: HTMLTableElement | null) => { headClip(el); onTable(el); }, [headClip, onTable]);
  const { showColumn: showDownload, unsentIds } = downloads;

  const rowMarks = canMark ? MARK_CHOICES.filter((mark) => !leavesList(mark, listedMarks)) : NO_MARKS;
  // 評価は、行の右端の決まった場所に置く（曲名の隣に置くと、位置が行ごとに変わって押し間違える）。指の端末では、いいねとイマイチを 1 つの枠にする
  const touchMarks = TOUCH ? rowMarks.filter((mark) => mark !== "dislike") : NO_MARKS;
  const moreClass = TOUCH ? ["c-more", "c-more with-mark one", "c-more with-mark"][touchMarks.length] : `c-more marks-${rowMarks.length}`;
  // 補助列は、表の実際の幅から決める。曲名はいつも出す
  const cols = trackColumns(width, ROW_MARKS_PX[(TOUCH ? touchMarks : rowMarks).length]);
  const showAlbum = !inAlbum && cols.album;
  const gripShown = orderable && TOUCH; // 指の端末は、行の右端の ≡ で並べ替える
  const columnClasses = [cols.num && "c-num", "c-title", cols.artist && "c-artist", showAlbum && "c-album", cols.genre && "c-genre", cols.stars && "c-stars",
    cols.time && "c-time", moreClass, showDownload && "c-download", gripShown && "c-grip"].filter((name) => name !== false);
  const tableClass = inAlbum ? "lib-table lib-track-table no-art" : "lib-table lib-track-table"; // アルバムの中では、行にジャケットを出さない
  const tableStyle = thumbSize === undefined ? undefined : ({ "--thumb": `${thumbSize}px` } as CSSProperties);

  // ===== 並べ替え =====
  // 指の端末は、行の右端の ≡ で動かす。パソコンは、サイドバーへ運ぶ操作と兼ねるので、ブラウザのドラッグで動かす
  const grip = useQueueSort(gripShown ? tracks.map((track, i) => ({ id: i, item: track.id })) : [],
    (moved, target, after) => onReorder(moved.map((i) => tracks[i].id), tracks[target].id, after), selected, `${drawn.start}-${drawn.end}`);
  const [dragIds, setDragIds] = useState<string[]>([]); // ドラッグしている曲（選んだ曲をまとめて動かすこともある）
  const stopReorder = useRef<(() => void) | null>(null);
  useEffect(() => () => stopReorder.current?.(), [active]);
  function drag(ids: string[]) {
    setDragIds(ids);
    onDragging(ids.length > 0);
  }

  // ===== キーボード =====
  // Tab では表に 1 回だけ止まり、行の間は ↑↓・Home・End で移る。Tab で止まるのは、最後に使った行（描いていなければ、描いている先頭の行）
  const [rowId, setRowId] = useState<string | null>(null);
  const moveTo = useRef<string | null>(null); // これからフォーカスを移す行（描かれるのを待つことがある）
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const shown = tracks.slice(drawn.start, drawn.end);
  const tabRow = shown.some((track) => track.id === rowId) ? rowId : shown[0]?.id;
  useLayoutEffect(() => {
    if (moveTo.current === null) return;
    const row = bodyRef.current?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(moveTo.current)}"]`);
    if (!row) return;
    moveTo.current = null;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }, [rowId, drawn.start, drawn.end]);
  function onRowKey(e: ReactKeyboardEvent, i: number) {
    if (e.target !== e.currentTarget || e.altKey) return;
    if (e.key === "Enter") onPlay(i);
    const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: tracks.length - 1 }[e.key];
    if (to === undefined || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); // 画面を動かす代わりに、行を移る
    if (to === i || !tracks[to]) return;
    moveTo.current = tracks[to].id;
    setRowId(tracks[to].id);
    onShowRow(to);
    onRowClick(e, tracks[to].id); // 移った行を選ぶ。Shift なら、そこまでをまとめて選ぶ
  }

  function tapRow(e: MouseEvent, id: string, i: number) {
    if (!TOUCH) {
      onRowClick(e, id);
      return;
    }
    if (longPress.consumed() || rowSwipe.consumed()) return;
    if (selecting) onToggle(id);
    else if ((e.target as HTMLElement).closest("button, a, input")) return;
    else if (playingId !== id) onPlay(i);
    else if (!player.isPlaying) player.toggle();
  }

  // 名前を押すと、アーティストやアルバムのページを開く欄。修飾キー付きのクリックは、行の選択として扱う
  const isLink = (e: MouseEvent) => !!(e.target as HTMLElement).closest(".track-metadata-link");
  const linkCell = (id: string) => ({
    onClickCapture: (e: MouseEvent) => {
      if (!isLink(e) || !(e.metaKey || e.ctrlKey || e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      onRowClick(e, id);
    },
    onClick: (e: MouseEvent) => { if (isLink(e)) e.stopPropagation(); },
    onDoubleClick: (e: MouseEvent) => { if (isLink(e)) e.stopPropagation(); },
  });

  // 行頭の再生ボタン：再生中の曲なら一時停止／再開、そうでなければその曲から流す
  function playButton(e: MouseEvent, id: string, i: number) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || selecting) return; // 修飾キー付きと、指で選んでいるあいだは、行の選択として扱う（行のクリックへ渡す）
    e.stopPropagation();
    if (playingId === id) player.toggle();
    else onPlay(i);
  }

  // 列見出しのセル。並べ替えられる一覧では、押すと並べ替える（昇順 → 降順 → 元の並び）
  function headCell(key: SortKey, label: string, className: string) {
    if (!sort) return <th className={className}>{label}</th>;
    const on = sort.value?.key === key ? sort.value.dir : null;
    return (
      <th className={className} aria-sort={on === "asc" ? "ascending" : on === "desc" ? "descending" : "none"}>
        <button type="button" className={on ? "th-sort on" : "th-sort"} onClick={() => sort.set((cur) => nextSort(cur, key))}>
          {label}
          {on && <ChevronRightIcon className={on === "asc" ? "sort-ind up" : "sort-ind down"} />}
        </button>
      </th>
    );
  }
  const head = (
    <thead>
      <tr>
        {cols.num && <th className="c-num">#</th>}
        {headCell("title", t("sort.title"), "c-title")}
        {cols.artist && headCell("artist", t("sort.artist"), "c-artist")}
        {showAlbum && headCell("album", t("sort.album"), "c-album")}
        {cols.genre && headCell("genre", t("sort.genre"), "c-genre")}
        {cols.stars && headCell("stars", t("stars.name"), "c-stars")}
        {cols.time && headCell("time", t("sort.time"), "c-time")}
        <th className={moreClass} aria-label={t("lib.colActions")} />
        {showDownload && <th className="c-download" scope="col" aria-label={t("lib.colSaved")}>
          {bulkDownload && <DownloadAllCell ids={tracks.map((track) => track.id)} deviceOnly={deviceOnly} downloads={downloads} />}
        </th>}
        {gripShown && <th className="c-grip" />}
      </tr>
    </thead>
  );

  // 描いていない行の分のすき間（作曲した曲の見出しも 1 行に数える）
  const rowsIn = (from: number, to: number) => to - from + (composedFrom !== null && composedFrom >= from && composedFrom < to ? 1 : 0);
  const windowed = drawn.end - drawn.start < tracks.length;
  const gapRow = (from: number, to: number) => {
    const count = rowsIn(from, to);
    // 表の列の幅は 1 行目で決まるので、ふつうの行と同じ列を並べる
    return count > 0 && (
      <tr key={`gap-${from}`} className="lib-gap" aria-hidden="true">
        {columnClasses.map((name) => <td key={name} className={name} style={{ height: count * drawn.rowHeight }} />)}
      </tr>
    );
  };

  return (
    // 枠（.lib-table-frame）が表の実際の幅を測る。狭いときは補助の列から順に省き、曲名の幅を先に確保する
    // 一部の行だけを描くときは、枠にも全部の行の高さを持たせる。Safari は、行を入れ替える途中で中身が空のまま枠を測るので、
    // 高さが無いと、スクロールの位置が先頭へ戻ってしまう
    <div className="lib-table-frame" ref={frameRef} style={windowed ? { minHeight: rowsIn(0, tracks.length) * drawn.rowHeight } : undefined}>
      {/* key：出す列が変わったら表を作り直す。Safari は、列を減らしても幅を計算し直さず、表が画面からはみ出す */}
      <table key={[...Object.values(cols), gripShown].join()} ref={tableRef} className={selecting ? `${tableClass} selecting` : tableClass} role={TOUCH ? undefined : "grid"} aria-multiselectable={TOUCH ? undefined : true} style={tableStyle}>
        {headInto
          // 一覧のページ：列見出しは、スクロールする本文の外に、同じ幅の枠で描く（列の幅がそろう）
          ? createPortal(
            <div className="lib-table-frame lib-table-head" style={{ width }}>
              <table className={tableClass} style={tableStyle}>{head}</table>
            </div>,
            headInto,
          )
          : head}
        <tbody ref={bodyRef}>
          {gapRow(0, drawn.start)}
          {shown.map((track, at) => {
            const i = drawn.start + at;
            const playing = currentId === track.id;
            const sounding = playing && player.isPlaying;
            const isSelected = selected.has(track.id);
            const tab = TOUCH || track.id === tabRow ? 0 : -1;
            const marked = selecting || (isSelected && selected.size > 1); // 選択の印は、パソコンでは 2 曲以上を選んでいるときだけ出す
            const art = inAlbum ? null : artOf(track.id, track.hasCover);
            const artist = formatArtists(track.artist);
            const genre = formatGenres(track.genre);
            return (
              <Fragment key={track.id}>
                {/* アーティストのページ：ここから先は、その人が作曲した曲 */}
                {i === composedFrom && (
                  <tr className="lib-section-row">
                    <td colSpan={columnClasses.length}>{t("lib.composedSection")}</td>
                  </tr>
                )}
                <tr
                  data-id={track.id}
                  aria-current={playing || undefined}
                  aria-selected={TOUCH ? undefined : isSelected}
                  tabIndex={tab}
                  onFocus={() => setRowId(track.id)}
                  draggable={draggable}
                  data-reorder-id={orderable ? track.id : undefined}
                  {...(gripShown ? grip.rowProps(i) : undefined)}
                  className={[
                    playing && "playing",
                    menuId === track.id && "menu-open",
                    !playable(track) && "missing",
                    flashId === track.id && "flash",
                    dragIds.includes(track.id) && "dragging",
                    isSelected && "selected",
                  ].filter(Boolean).join(" ")}
                  onDragStart={(e) => {
                    // 選んだ曲をつかんだら、選んだ曲をまとめて動かす
                    const ids = isSelected ? selectedIds : [track.id];
                    drag(ids);
                    e.dataTransfer.effectAllowed = "copyMove";
                    // サイドバーのプレイリストに落とすと追加できるよう、曲の ID も運ぶ
                    e.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids));
                    if (ids.length === 1) e.dataTransfer.setData(TRACKS_LABEL_MIME, track.title); // 何も無いところに落とすと、曲名のプレイリストができる
                    const scroller = orderable && !locked && e.currentTarget.closest<HTMLElement>(".content");
                    if (!scroller) return;
                    stopReorder.current?.();
                    stopReorder.current = startDragReorder(e.currentTarget, scroller, e, new Set(ids), (target, after) => onReorder(ids, target, after));
                  }}
                  onDragEnd={() => {
                    drag([]);
                    stopReorder.current?.();
                    stopReorder.current = null;
                  }}
                  data-row-swipe={TOUCH && !selecting ? "" : undefined}
                  onPointerDown={(e) => {
                    longPress.start(e, (at) => onHold(at, track.id));
                    if (TOUCH && !selecting) rowSwipe.start(e, swipeActions([track]));
                  }}
                  onClick={(e) => tapRow(e, track.id, i)}
                  onDoubleClick={(e) => {
                    if (!TOUCH && !e.metaKey && !e.ctrlKey && !e.shiftKey) onPlay(i);
                  }}
                  onKeyDown={(e) => onRowKey(e, i)}
                  onContextMenu={(e) => (TOUCH ? e.preventDefault() : onMenu(e, track.id))}
                >
                  {cols.num && (
                    <td className="c-num">
                      {marked ? <SelectionMark on={isSelected} />
                        : playing ? <EqIcon playing={player.isPlaying} className="lib-eq" /> : <span className="num">{i + 1}</span>}
                    </td>
                  )}
                  <td className="c-title">
                    <div className="title-cell">
                      {/* 小さなジャケット。無い曲・端末の曲は ♪ の枠で、高さと操作をそろえる。
                          ホバーで ▶ が重なり、押すと再生（再生中の曲なら一時停止）。どの一覧でも同じ場所・同じ操作にする */}
                      {!inAlbum && (
                        <button type="button" tabIndex={tab} className="row-art" disabled={!playable(track)}
                          data-dopa={sounding ? "pause" : "play"} aria-label={`${t(sounding ? "player.pause" : "player.play")} ${track.title}`}
                          onClick={(e) => playButton(e, track.id, i)} onDoubleClick={(e) => e.stopPropagation()}>
                          {art ? <img src={coverAt(art, 160)} alt="" loading="lazy" /> : <NoteIcon />}
                          {sounding ? <PauseIcon className="art-play" /> : <PlayIcon className="art-play" />}
                        </button>
                      )}
                      <div className="title-body">
                        <div className="title-line">
                          {/* 切れている文字は、乗せたセルだけ横に流して読めるようにする（表では、いつも流すと探すのをじゃまするため） */}
                          {/* 番号の列が無い幅では、選択の印は曲名の左に出す */}
                          {marked && !cols.num && <SelectionMark on={isSelected} />}
                          <MarqueeLabel text={track.title} className="title-text" title={track.title} />
                          {playing && (!cols.num || marked) && <EqIcon playing={player.isPlaying} className="lib-eq" />}
                          {unsentIds.has(track.id) && <span className="lib-unsent" title={t("lib.unsentTitle")}>{t("lib.unsentBadge")}</span>}
                        </div>
                        {/* 狭い幅では、アーティストを曲名の下にまとめて出す */}
                        <MarqueeLabel text={artist} className="title-sub" />
                      </div>
                    </div>
                  </td>
                  {cols.artist && <td className="c-artist" {...linkCell(track.id)}><TrackArtistLinks text={track.artist} oneLine cell onOpen={TOUCH || isUnsetLabel(track.artist) ? undefined : onArtist} /></td>}
                  {showAlbum && <td className="c-album" {...linkCell(track.id)}><TrackMetadataLink kind="album" text={track.album} cell onOpen={TOUCH || isUnsetLabel(track.album) ? undefined : () => onAlbum(track)} /></td>}
                  {cols.genre && <td className="c-genre"><MarqueeLabel text={genre} className="cell-marquee" title={genre} /></td>}
                  {cols.stars && <td className="c-stars"><StarsView count={stars.get(track.id) ?? 0} /></td>}
                  {cols.time && <td className="c-time">{formatTime(track.durationSec)}</td>}
                  <td className={moreClass}>
                    {!TOUCH && rowMarks.length > 0 && byId.has(track.id) && <TrackMarks trackId={track.id} choices={rowMarks} tabIndex={tab} className="row-marks" onNotice={notify} />}
                    {/* 指の端末：いいね（イマイチの曲ではイマイチ）とハートを、その場で付け外しする（ほかの評価は「…」から） */}
                    {touchMarks.map((mark) => <MarkButton key={mark} mark={mark === "like" && marks.dislike.has(track.id) ? "dislike" : mark} trackId={track.id} className="row-mark" onNotice={notify} />)}
                    <button type="button" tabIndex={tab} className="row-more" aria-label={t("lib.trackActions", { name: track.title })} title={t("lib.colActions")} onClick={(e) => onMenu(e, track.id)}>
                      <MoreIcon />
                    </button>
                  </td>
                  {showDownload && <td className="c-download"><DownloadCell track={track} downloads={downloads} tabIndex={tab} onMenu={onMenu} /></td>}
                  {gripShown && <td className="c-grip"><QueueGrip id={i} title={track.title} sort={grip} /></td>}
                </tr>
              </Fragment>
            );
          })}
          {gapRow(drawn.end, tracks.length)}
        </tbody>
      </table>
    </div>
  );
}
