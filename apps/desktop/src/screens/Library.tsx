// ライブラリ画面。
// Mujica API（または端末・デモ）の曲を一覧にし、行をクリックするとその曲から再生する。
// 再生そのものは画面の外のプレーヤー（PlayerContext）が受け持つので、別の画面に移っても音は止まらない。
// 同じカタログを使い、検索と絞り込みは画面で行う。
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { t, t as tr, useI18n } from "../i18n";
import type { CSSProperties, MouseEvent } from "react";
import { hasModal } from "../escapeStack";
import { useEscape } from "../useEscape";
import "./Library.css";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  deleteOffline,
  downloadTrack,
  cancelDownloads,
  resetDownloadCancel,
  onDownloadProgress,
  removeLocalTrack,
  uploadFile,
  DOWNLOAD_CANCELLED,
  offlineEntries,
  setOfflineOrigin,
  type OfflineEntry,
  type RelinkCandidates,
} from "../qiDrive/client";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary, startTrackDrag, TRACKS_LABEL_MIME, TRACKS_MIME, type View } from "../library/LibraryContext";
import { watchListening } from "../listening/listeningStore";
import { isPersonalList, MARK_LISTS } from "../listening/listeningData";
import { MARK_CHOICES, MARK_ICONS, MARK_LABELS, TrackMarks } from "../player/TrackMarks";
import { StarRating, StarsView } from "../player/StarRating";
import { createPortal } from "react-dom";
import { silentWavBytes } from "./silentWav";
import { getStreamQuality } from "../library/streamQuality";
import {
  appendTrackId,
  appendTrackIds,
  audioUrl,
  coverAt,
  coverUrl,
  groupAlbums,
  distinctCovers, pickCovers,
  MAX_STACKED_COVERS,
  groupArtists,
  artistPageTracks,
  groupGenres,
  moveTrackId,
  moveTrackIdsTo,
  nextSort,
  playlistNameError,
  playlistTracks,
  artistNames,
  matchTracks,
  clickSelection,
  sortTracks,
  toTrack,
  withoutTrackId,
  withoutTrackIds,
  type SortKey,
  type Track,
  formatArtists,
  keepAddedElsewhere,
} from "./libraryData";
import { formatTime } from "./playback";
import { usePlayer, type QueueItem } from "../player/PlayerContext";
import { survivingQueue } from "../player/queue";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import { SEASONS, seasonalPick, type SeasonId } from "./seasonalData";
import { SeasonPicker } from "./SeasonPicker";
import { SEASON_TITLE } from "./seasonTitles";
import { CollectionPlayback, type CollectionAction } from "./CollectionPlayback";
import { Home } from "./Home";
import { IS_MAC } from "../keyboard";
import { formatGenres, genreHue, inGenre } from "./genreStyle";
import type { ViewOptions } from "../App";
import { albumKeyOf, loadRecent, pushRecent, saveRecent, todayKey } from "./homeData";
import { TrackInfo } from "./TrackInfo";
import { ServerUnreachable } from "./ServerUnreachable";
import { MarqueeLabel } from "../MarqueeLabel";
import { ConfirmDialog } from "./ConfirmDialog";
import { RelinkPanel } from "./RelinkPanel";
import { PlaylistEditor } from "./PlaylistEditor";
import { MyBoomCard } from "./MyBoomCard";
import { CoverStack, albumStackOf } from "./AlbumStack";
import { SmartDownloader } from "../library/SmartDownloader";
import { isOwnerBusy, ownerKey } from "../library/downloadOwner";
import { QUALITY_LABELS, getDownloadPreferences, useDownloadPreferences, type SavedEntry } from "../library/smartDownload";
import { LibraryStatusBar } from "./LibraryStatusBar";
import { GroupTable, type GroupColumn, type GroupRow } from "./GroupTable";
import { startDragReorder } from "../dragReorder";
import { QueueGrip } from "../player/QueueGrip";
import { useQueueSort } from "../player/useQueueSort";
import { useMarquee } from "./useMarquee";
import { TOUCH } from "../device";
import { useLongPress, type HoldPoint } from "./useLongPress";
import { useRowSwipe, type Point, type RowSwipeActions } from "./useRowSwipe";
import { NewPlaylistDialog, type NewPlaylistTracks } from "./NewPlaylistDialog";
import { useStickyHeadClip } from "./stickyHeadClip";
import { useScrollTopOnFilter } from "./listScroll";
import { burstDopaGlitter, snapshotForDopa } from "../dopagakiBus";
import { IS_PWA } from "../pwa";
import {
  GROUP_SORTS,
  SONG_SORTS,
  defaultDir,
  dirLabels,
  dirOrder,
  firstGroupSort,
  TILE_DEFAULT,
  TILE_MAX,
  TILE_MIN,
  THUMB_MAX,
  THUMB_MIN,
  clampSize,
  isThumbSize,
  selectedTilesLabel,
  shortDir,
  groupColumnVisible,
  trackColumns,
  wheelTileStep,
  isGroupSortFor,
  isTileSize,
  isTileCols,
  pinchColumns,
  readPref,
  songSortLabel,
  sortGroups,
  writePref,
  type GridKind,
  type GroupSort,
  type GroupSortKey,
  type TileKind,
} from "./gridView";
import { DownloadPanel } from "./DownloadPanel";
import { cancelRest, finishItem, newBatch, progressItem, startItem, type DownloadBatch } from "./downloadBatch";
import type { BrowseState } from "./useBrowseState";
import { GAME_HOME, type GamePage } from "../game/gamePage";
import { Game, type GameTrack } from "./Game";
import { Reflection, type ReflectionTab } from "./Reflection";
import { discoveryTracks, homeDiscovery, mixDiscovery, outsidePlaylist, playCounts, trackKey, type TrackMemory } from "../listening/listeningData";
import {
  BackIcon,
  CalendarIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadedIcon,
  EqIcon,
  HistoryIcon,
  InfoIcon,
  StarIcon,
  ThumbsDownIcon,
  MoreIcon,
  NoteIcon,
  PauseIcon,
  PlayIcon,
  PlaylistIcon,
  PlusIcon,
  ShuffleIcon,
  ThumbsUpIcon,
  QueueAddIcon,
  QueueIcon,
  SearchIcon,
  SelectIcon,
  SortIcon,
  SavedOnDeviceIcon,
  StorageIcon,
  TrashIcon,
  UploadIcon,
  WarningIcon,
} from "../icons";
import { describeError } from "../qiDrive/errors";
import { enqueueWork, isWorking } from "../library/workQueue";
import { LINK_NOTICE_MS, NOTICE_MS, useNoticeTimeout } from "../useNoticeTimeout";
import { NoticeToast, type Notice } from "../NoticeToast";

// 選択の印。曲は、パソコンでは 2 曲以上を選んでいるときだけ出す（1 曲だけなら、行の色で分かる）。
// 表では左端の番号の代わりに出し、再生中の印は曲名の横へ移して、両方が見えるようにする
// 指の端末で選んでいる間は、まだ選んでいないものに空の丸を出す（on={false}）
function SelectionMark({ on = true, label = tr("select.songs", { count: 1 }) }: { on?: boolean; label?: string }) {
  if (!on) return <span className="lib-track-selected-mark off" aria-hidden="true" />;
  return <span className="lib-track-selected-mark" role="img" aria-label={label} title={label}><CheckIcon /></span>;
}

const RECENT_SEARCH_MAX = 8; // 「最近の検索」に残す数
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");
const ROW_STEP = 300; // 曲の表を一度に描く行数（数千曲でも重くならないよう、スクロールに合わせて足していく）

// スターの絞り込みの選択肢（スターが何個以上の曲か）。1 は「スターが付いている曲」
const STAR_FILTERS = [5, 4, 3, 1];
function starFilterLabel(min: number): string {
  return min === 5 ? t("stars.five") : min === 1 ? t("stars.any") : t("stars.min", { count: min });
}
// プレイリストのページの、下の段（自分で作ったプレイリスト）の見出し
// 読むたびに今の言語にするため、関数にしてある
const madePlaylistsLabel = () => t("lib.myPlaylists");

// 表示する一覧（サイドバーで選ぶ）。`pl:` の後ろはプレイリストの ID。
type SourceKey = View;

// ジャンルの無い曲をまとめた項目の表示名
const noGenre = () => t("lib.noGenre");

// 曲の長さの合計を「1時間 5分」「31分」のように表す（言語に合わせる）
function formatTotal(sec: number): string {
  const min = Math.round(sec / 60);
  if (min < 60) return t("lib.durationMin", { min });
  return t("lib.durationHour", { hours: Math.floor(min / 60), min: min % 60 });
}

type Props = {
  nowOpen: boolean; // 再生画面が手前にあるときは、裏の一覧を編集しない。
  active: boolean; // 操作できるか（隠れているあいだと、preview では、キー操作を受け取らない）
  preview?: boolean; // 戻る操作の間だけ、後ろに見せる画面か。描くだけで、キューや保存には触らない
  browse: BrowseState; // 一覧の見せ方。手前の画面と後ろの画面で共有する
  coverSeed: number; // 重ねて見せるジャケットを選ぶ乱数の種。ページを開くたびに変わる（見ている間は変えない。ちらつくため）
  baseUrl: string; // Mujica API の接続先（設定画面で保存したもの。変わったら読み直す）
  view: View; // 見ている一覧（サイドバーで選ぶ）
  detail: { album: string | null; artist: string | null; artistAlbumOnly?: true; genre: string | null; reflectionTab?: ReflectionTab; game?: GamePage };
  onView: (view: View, options?: ViewOptions) => void; // 一覧や詳細を移る（アルバムを開く・プレイリストを消したときなど）
  searchSlot: HTMLElement | null; // 検索欄を置く場所（上部のバーの右）
  searchInHead?: boolean; // 検索欄を、上部のバーではなく一覧の見出し（ページ名の下）に置く（スマホ）
  headSlot: HTMLElement | null; // 一覧の見出しを置く場所（上部のバーのすぐ下。スクロールする本文の外）
  selectSlot: HTMLElement | null; // 「選択」ボタンを置く場所（指の端末。画面の右上）
  tabSlot: HTMLElement | null; // スマホの下のタブ。選んでいる間、操作の帯をここに重ねる
  footSlot: HTMLElement | null; // ステータスバーを置く場所（本文の下。スクロールする本文の外）
  reveal: { id: string; n: number; detail?: true } | null; // プレーヤーから曲やその詳細を開く
  searchReset?: number; // 増えたら、検索語を消す（スマホで、今いるタブをもう一度押したとき）
  onOpenSettings: () => void;
  onOpenQiDrive: () => void;
  onOpenDeviceSync: () => void;
};

export function Library({ active, preview = false, browse, coverSeed, nowOpen, baseUrl, view, detail, onView, searchSlot, searchInHead = false, searchReset = 0, headSlot, selectSlot, tabSlot, footSlot, reveal, onOpenSettings, onOpenQiDrive, onOpenDeviceSync }: Props) {
  useI18n(); // 言語が変わったら描き直す
  const visiblePage = active || preview; // 見出しとステータスバーを描くか
  const {
    sort, setSort, query, setQuery, settledQuery, setSettledQuery, playlistQuery, setPlaylistQuery,
    libraryScope, setLibraryScope, dislikeFilter, setDislikeFilter, starFilter, setStarFilter, rowLimits,
  } = browse;
  const player = usePlayer();
  const { tracks: catalog, byId, playlists, api, demo, online, loading, serverError, deviceError, reload,
    addToPlaylist, listening, listeningScope, resolveMemory, marks, canMark, setMark, stars, seasonPins, setSeasonPin, reload: reloadCatalog, offline, setOffline, missing } = useLibrary();
  const supportsDownloads = !demo && !IS_PWA;
  const error = serverError ?? deviceError;
  // 「検索」のページは、曲の一覧に検索欄を付けたもの。検索語を入れるまでは、曲を並べない
  const searchPage = view === "search";
  const source: SourceKey = searchPage ? "songs" : view;
  const setSource = onView;
  // 振り返り・ゲームは、曲の一覧ではない（一覧の操作・先頭の曲を探す処理などを止める）
  const isShell = source === "reflection" || source === "game";
  const albumKey = detail.album; // アルバムの一覧で開いているアルバム
  const artistKey = detail.artist; // アーティストの一覧で開いているアーティスト
  const [albumArtistsOnly, setAlbumArtistsOnly] = useState(() =>
    readPref("artists.albumOnly", false, (value): value is boolean => typeof value === "boolean"),
  );
  const genreKey = detail.genre; // ジャンルの一覧で開いているジャンル
  // 詳細を開く・閉じる（履歴に残るので、戻るで元の一覧に戻れる）
  const setAlbumKey = (key: string | null) => onView(source, { detail: { album: key } });
  const setArtistKey = (key: string | null) => onView(source, {
    detail: { artist: key, artistAlbumOnly: key !== null && albumArtistsOnly ? true : undefined },
  });
  const setGenreKey = (key: string | null) => onView(source, { detail: { genre: key } });
  const [recent, setRecent] = useState<string[]>(() => loadRecent("unified").length ? loadRecent("unified") : [...loadRecent("server"), ...loadRecent("device")]); // 最近聴いた曲（新しい順）。ホームに使う
  const playlistIndex = source === "playlists";
  // スマホの一覧では、検索欄の右に並べ替えのボタンが並び、欄が狭くなる。案内は短く「検索」にする（途中で切れないように）
  const shortSearchHint = searchInHead && !searchPage && source !== "artists";
  const playlistSearch = playlistQuery.trim().normalize("NFKC").toLocaleLowerCase();
  const search = source === "home" || playlistIndex ? "" : settledQuery;
  const searchInput = playlistIndex ? playlistQuery : query;
  function openPlaylist(id: string) {
    setQuery("");
    setSettledQuery("");
    setSource(`pl:${id}`);
  }
  // イマイチの曲を見直すための絞り込みは、曲の一覧だけに適用する。
  const dislikeOnly = source === "songs" && !searchPage && dislikeFilter;
  // スターで見直すための絞り込み（starFilter 個以上のスターが付いた曲。0 は絞らない）。これも曲の一覧だけに適用する
  const starMin = source === "songs" && !searchPage ? starFilter : 0;
  const [starMenu, setStarMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false); // 表示中のプレイリストの名前を変更中か
  const [renameText, setRenameText] = useState(""); // 表示中のプレイリストの新しい名前
  const [confirmDelete, setConfirmDelete] = useState(false); // プレイリストの削除の確認の窓を開いているか
  const [confirmDeleteMany, setConfirmDeleteMany] = useState<LibraryPlaylist[] | null>(null); // 選んだプレイリストをまとめて削除する前の、確認の窓に出すもの
  const [busy, setBusy] = useState(false); // サーバーとのやりとり中（同時に操作させない）
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; pressed?: HTMLElement } | null>(null); // 開いている曲のメニュー
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; pressed?: HTMLElement; key?: string; trackIds: string[]; label: string } | null>(null); // タイルや行の右クリック・長押しのメニュー（key は長押しのとき。「選択」で選ぶもの）
  const [confirmRemove, setConfirmRemove] = useState<Track | null>(null); // ライブラリから外す前の、確認の窓に出す曲
  const [relink, setRelink] = useState<{ track: Track; result: RelinkCandidates } | null>(null); // 移動先の候補
  const [offlineMeta, setOfflineMeta] = useState<Map<string, OfflineEntry>>(new Map()); // 保存の記録（サーバーの曲 ID → 品質・自分で保存したか自動か）
  const downloadPrefs = useDownloadPreferences(); // ダウンロード品質（F25）とスマートダウンロード（F26）の設定
  const [confirmDropOffline, setConfirmDropOffline] = useState<string[] | null>(null);
  const [confirmRemoveLocal, setConfirmRemoveLocal] = useState<string[] | null>(null); // 端末から削除する前の確認（未アップロードの曲を含むとき）
  const [uploading, setUploading] = useState<Set<string>>(new Set()); // サーバーに送っている曲
  const uploadingIds = useRef(new Set<string>()); // 送っている曲と、送る順番を待っている曲（二重に送らない）
  const bulkOfflineButton = useRef<HTMLButtonElement>(null);
  const offlineRead = useRef(0);
  const offlineLock = useRef(false);
  const cancelRequested = useRef(false); // 一括保存の「中止」を押したか
  const [batch, setBatch] = useState<DownloadBatch | null>(null); // 一括保存の進み具合（右下のパネル。終わっても、閉じるまで残す）
  const [batchOpen, setBatchOpen] = useState(false); // パネルの曲の一覧を開いているか
  const [offlineWork, setOfflineWork] = useState<{ ids: ReadonlySet<string>; completed: number; total: number; downloading: boolean; owner: string } | null>(null);
  // 動いている保存のあとに始める、順番待ちの保存（別の一覧のボタンを押したとき）
  const [offlineQueue, setOfflineQueue] = useState<{ ids: string[]; options: { force?: boolean }; owner: string }[]>([]);
  // その一覧（ids）の保存が、動いている・順番待ちのどちらかか。ボタンを止め、ぐるぐるを出すのに使う
  const savingNow = (ids: readonly string[]) => isOwnerBusy(offlineWork, offlineQueue, ownerKey(ids));
  const [notice, showNotice] = useState<Notice | null>(null); // 操作の結果（少しすると消える）
  const setNotice = useCallback((text: string | null, playlistId?: string) => showNotice(text === null ? null : { text, playlistId }), []);
  const [flashId, setFlashId] = useState<string | null>(null); // 場所を見せた曲（少しのあいだ光らせる）
  const pendingReveal = useRef<string | null>(null); // 一覧を切り替えてから見せる曲
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [recents, setRecents] = useState(() => readPref("recentSearches", [], isStringList)); // 最近の検索（新しい順）
  const rememberRecents = (next: string[]) => { setRecents(next); writePref("recentSearches", next); };
  // プレイリストの行をドラッグで並べ替えているとき：動かしている曲と、落とす先（その曲の前か後ろ）
  const [dragIds, setDragIds] = useState<string[]>([]); // ドラッグしている曲（選んだ曲をまとめて動かすこともある）
  // ⌘ / Shift を押しながらのクリックで選んだ曲（まとめて操作する）。anchor は Shift での範囲選択の起点
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchorRef = useRef<string | null>(null);
  const [picker, setPicker] = useState<{ x: number; y: number; ids: string[]; anchor: boolean } | null>(null); // 曲を足すプレイリストの選択肢（anchor：選択中の帯のボタンから開いたか）
  const [newPlaylistFor, setNewPlaylistFor] = useState<NewPlaylistTracks | "empty" | null>(null); // 新しく作るプレイリストの窓（入れる曲か、空のまま作るか）
  const [selMenu, setSelMenu] = useState<{ kind: "queue" | "rate" | "more"; x: number; y: number } | null>(null); // 選択中の帯の「キュー」「評価」「…」のメニュー
  const [selecting, setSelecting] = useState(false); // 指の端末で、押すと選ぶ・外す状態か（「選択」を押してから、× や「戻る」で終えるまで）
  const [selectedTiles, setSelectedTiles] = useState<Set<string>>(new Set()); // 範囲選択・⌘クリックで選んだタイル（アルバム・アーティスト・ジャンル）
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null); // 並び順のメニュー
  const [editing, setEditing] = useState<LibraryPlaylist | null>(null); // 編集の窓で開いているプレイリスト（開いた時点の内容）
  const [playlistMenu, setPlaylistMenu] = useState<{ x: number; y: number } | null>(null); // プレイリストの見出しの「…」のメニュー
  // 一覧の見せ方（端末に覚えておく）：「曲」を表で見るかタイルで見るか、まとまりの並び順、ページごとのタイルの大きさ
  // 表で見るかタイルで見るか（ページごと。「曲」ははじめは表、アルバム・アーティスト・ジャンルはタイル）
  const [viewMode, setViewMode] = useState<Record<TileKind, "table" | "tiles">>(() => {
    const isMode = (v: unknown): v is "table" | "tiles" => v === "table" || v === "tiles";
    return {
      songs: readPref("songsView", "table", isMode),
      albums: readPref("mode.albums", "tiles", isMode),
      artists: readPref("mode.artists", "tiles", isMode),
      genres: readPref("mode.genres", "tiles", isMode),
      playlists: readPref("mode.playlists", "tiles", isMode),
    };
  });
  const anchorTileRef = useRef<string | null>(null); // 表で Shift を押しながら選ぶときの起点
  const [groupSort, setGroupSort] = useState<Record<GridKind, GroupSort>>(() => ({
    albums: readPref("sort.albums", firstGroupSort("albums"), isGroupSortFor("albums")),
    artists: readPref("sort.artists", firstGroupSort("artists"), isGroupSortFor("artists")),
    genres: readPref("sort.genres", firstGroupSort("genres"), isGroupSortFor("genres")),
    playlists: readPref("sort.playlists", firstGroupSort("playlists"), isGroupSortFor("playlists")),
  }));
  // スマホ幅のタイルの列数（ピンチで変えるまでは null＝画面の幅に合わせる）
  const [tileCols, setTileCols] = useState<Record<TileKind, number | null>>(() => {
    const read = (kind: TileKind) => readPref<number | null>(`cols.${kind}`, null, isTileCols);
    return { albums: read("albums"), artists: read("artists"), genres: read("genres"), playlists: read("playlists"), songs: read("songs") };
  });
  const [tileSize, setTileSize] = useState<Record<TileKind, number>>(() => ({
    albums: readPref("tile.albums", TILE_DEFAULT, isTileSize),
    artists: readPref("tile.artists", TILE_DEFAULT, isTileSize),
    genres: readPref("tile.genres", TILE_DEFAULT, isTileSize),
    playlists: readPref("tile.playlists", TILE_DEFAULT, isTileSize),
    songs: readPref("tile.songs", TILE_DEFAULT, isTileSize),
  }));
  // 表のときの、行の左のジャケットの大きさ（ページごと。曲の表ははじめ 32px、アルバムなどの表は 48px）
  const [thumbSize, setThumbSize] = useState<Record<TileKind, number>>(() => ({
    songs: readPref("thumb.songs", 32, isThumbSize),
    albums: readPref("thumb.albums", 48, isThumbSize),
    artists: readPref("thumb.artists", 48, isThumbSize),
    genres: readPref("thumb.genres", 48, isThumbSize),
    playlists: readPref("thumb.playlists", 48, isThumbSize),
  }));
  const rootRef = useRef<HTMLDivElement>(null); // 範囲選択でタイルを探す範囲
  // 表の枠（.lib-table-frame）と、その実際の幅。サイドバーの開閉やウィンドウの幅で変わる
  const [tableFrame, setTableFrame] = useState<HTMLDivElement | null>(null);
  const [tableWidth, setTableWidth] = useState(0);
  // 列見出しが本文の中で上に止まる画面（アルバム・プレイリストなど）で、見出しの下に入った行を切り取る
  const trackHeadClip = useStickyHeadClip();
  useEffect(() => {
    if (!tableFrame) return;
    // 丸めずに持つ。外に描く列見出しの枠に同じ幅を渡し、列の位置を小数までそろえる
    const observer = new ResizeObserver(() => setTableWidth(tableFrame.getBoundingClientRect().width));
    observer.observe(tableFrame);
    return () => observer.disconnect();
  }, [tableFrame]);
  // 表の列見出しの置き場所（一覧の見出しの下。スクロールする本文の外）
  const [colHead, setColHead] = useState<HTMLDivElement | null>(null);
  const stopReorder = useRef<(() => void) | null>(null);
  const [pendingReorder, setPendingReorder] = useState<{ playlistId: string; ids: string[] } | null>(null);
  useEffect(() => () => stopReorder.current?.(), [active, source]);
  const [info, setInfo] = useState<Track | null>(null); // 「曲の情報」で見ている曲
  const [seasonTrack, setSeasonTrack] = useState<Track | null>(null); // 「季節の曲に追加…」で見ている曲
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null); // 棚から外したあと、元に戻すための通知
  // 表の下端の目印（見えてきたら続きを描く）。ref ではなく state に持つ：
  // ホームなど、表が無い画面から曲の一覧へ移ったときに、目印が現れたことを知って、見張りを作れるようにするため
  const [moreEl, setMoreEl] = useState<HTMLElement | null>(null);

  // 別の一覧に移ったら、途中の確認や入力を取り消す
  useEffect(() => {
    setConfirmDelete(false);
    setConfirmDeleteMany(null);
    setRenaming(false);
  }, [source, listeningScope]);

  // 曲を聴き始めたら、「最近聴いた曲」に足して残す（ホームの「続きから」「最近聴いたアルバム」に使う）
  const currentId = player.current?.id ?? null;
  const playingId = currentId ? (byId.get(currentId)?.track.id ?? currentId) : null;
  const isPlaying = player.isPlaying;
  useEffect(() => watchListening((change) => {
    if ("historyReset" in change) setRecent([]);
  }), []);
  useEffect(() => {
    if (!playingId || !isPlaying) return;
    setRecent((cur) => {
      const next = pushRecent(cur, playingId);
      if (next !== cur) saveRecent("unified", next);
      return next;
    });
  }, [playingId, isPlaying]);

  // ホームの「アルバムを開く」：アルバムの一覧へ移り、そのアルバムを開く
  function openAlbumFromHome(key: string) {
    setSource("albums", { detail: { album: key } });
  }

  useEffect(() => {
    setRelink(null);
    setInfo(null);
    setMenu(null);
  }, [baseUrl]);

  // 設定でダウンロードを削除した後も、ライブラリへ戻ったときに反映する。
  useEffect(() => {
    if (active && supportsDownloads) void refreshOffline();
  }, [active, supportsDownloads]);

  const { localPaths, downloadedIds } = useMemo(() => {
    const paths = new Map<string, string>();
    const ids = new Map<string, string[]>();
    for (const [id, path] of Object.entries(offline)) {
      const entry = byId.get(id);
      if (!entry?.server) continue;
      paths.set(entry.track.id, path);
      const copies = ids.get(entry.track.id) ?? [];
      copies.push(id);
      ids.set(entry.track.id, copies);
    }
    for (const entry of catalog) {
      if (entry.device) paths.set(entry.track.id, entry.device.path);
    }
    return { localPaths: paths, downloadedIds: ids };
  }, [catalog, byId, offline]);
  const downloadSources = useMemo(() => {
    const sources = new Map<string, string>();
    if (!supportsDownloads || !online || !baseUrl) return sources;
    for (const { track, server } of catalog) {
      if (server && !server.source_missing && !localPaths.has(track.id)) sources.set(track.id, server.id);
    }
    return sources;
  }, [catalog, localPaths, baseUrl, online, supportsDownloads]);
  const playable = useCallback(
    (track: Track) => demo || localPaths.has(track.id) || (online && !track.missing),
    [demo, localPaths, online],
  );
  const tracks = useMemo(() => catalog.map(({ track }) => toTrack(track)), [catalog]);
  const recentIds = useMemo(
    () => [...new Set(recent.map((id) => byId.get(id)?.track.id ?? id))],
    [recent, byId],
  );
  useNoticeTimeout(notice, setNotice, false, notice?.playlistId ? LINK_NOTICE_MS : NOTICE_MS);
  useNoticeTimeout(undo, setUndo, false, LINK_NOTICE_MS);

  // 表示する曲：プレイリストを選んでいれば、その並び順。それ以外は読み込んだ曲
  const playlistId = source.startsWith("pl:") ? source.slice(3) : null;
  const playlist = playlists.find((p) => p.id === playlistId) ?? null;
  const seasonPage = source === "season"; // 季節の曲のページ
  const discoveryAvailable = source === "home" || seasonPage || playlist?.scope === "personal";
  // おすすめ・季節の曲・まぜて再生の候補。自動で選ぶ場面なので、イマイチの曲は入れない
  const playableForDiscovery = useMemo(() => discoveryAvailable ? tracks.filter((track) => playable(track) && !marks.dislike.has(track.id)) : [],
    [discoveryAvailable, tracks, playable, marks.dislike]);
  // 季節・行事の曲（ホームのカードと、専用のページ）。今日の期間に入っている季節・行事のうち、当たった曲が足りるものを、1 つだけ出す。
  // 同じ日は同じ並び、日が変わると並びが変わる
  const seasonal = useMemo(() => source === "home" || seasonPage ? seasonalPick(playableForDiscovery, new Date(), todayKey(), seasonPins) : null,
    [source, seasonPage, playableForDiscovery, seasonPins]);

  const scopeAvailable = !IS_PWA && !!baseUrl && (source === "songs" || source === "artists" || source === "albums" || source === "genres");
  const deviceOnly = scopeAvailable && libraryScope === "device";
  // 曲が絞り込まれている範囲を離れたら、その一覧に対する確認を閉じる。
  useEffect(() => {
    setConfirmDropOffline(null);
  }, [active, baseUrl, source, albumKey, artistKey, genreKey, deviceOnly, search]);

  const visible: Track[] = useMemo(() => {
    const order = pendingReorder && pendingReorder.playlistId === playlist?.id ? pendingReorder.ids : playlist?.track_ids;
    const list = order ? playlistTracks(tracks, order) : seasonPage ? seasonal?.tracks ?? [] : source.startsWith("pl:") ? [] : tracks;
    return matchTracks(list, search).filter((track) => (!deviceOnly || localPaths.has(track.id)) && (!dislikeOnly || marks.dislike.has(track.id)) && (!starMin || (stars.get(track.id) ?? 0) >= starMin));
  }, [tracks, playlist, pendingReorder, source, seasonPage, seasonal, search, deviceOnly, localPaths, dislikeOnly, marks.dislike, starMin, stars]);
  const albums = useMemo(() => groupAlbums(visible), [visible]);
  // 表示する曲が０件になっても、開いているアルバムの名前とジャケットは残す。
  const album = useMemo(() => albumKey === null ? null
    : groupAlbums(tracks.filter((track) => albumKeyOf(track) === albumKey))[0] ?? null, [albumKey, tracks]);
  const unsentIds = useMemo(
    () => new Set(online && baseUrl ? catalog.filter((entry) => entry.device && !entry.server).map((entry) => entry.track.id) : []),
    [baseUrl, catalog, online],
  );

  // 表に出す曲：アルバムを開いていれば、そのアルバムの曲だけ
  // 並べ替えは「曲」の一覧だけ（プレイリストは並び順に意味があり、アルバムは収録順が自然なため）
  const sortable = source === "songs";
  const artists = useMemo(() => (source === "artists" ? groupArtists(visible, albumArtistsOnly, search) : []), [source, visible, albumArtistsOnly, search]);
  const genres = useMemo(() => (source === "genres" ? groupGenres(visible) : []), [source, visible]);
  // 検索ページで、まだ何も入れていないとき（最近の検索と「ジャンルから探す」を出す）。ジャンルは曲の多い順に 12 まで
  const searchStart = searchPage && !search && !loading;
  const startGenres = useMemo(() => (searchPage && !search
    ? groupGenres(visible).filter((g) => g.genre !== "").sort((x, y) => y.trackIds.length - x.trackIds.length).slice(0, 12)
    : []), [searchPage, search, visible]);
  // 曲ごとの、最後に聴いた時刻（ミリ秒。30 秒以上聴いた回だけ）。スマートダウンロードで、聴かなくなった曲を見分けるのに使う
  const lastHeard = useMemo(() => {
    const map = new Map<string, number>();
    for (const listen of listening.listens) {
      if (!listen.counted) continue;
      const key = trackKey(listen.track);
      if ((map.get(key) ?? 0) < listen.startedAt) map.set(key, listen.startedAt);
    }
    return map;
  }, [listening.listens]);
  const smartEntries: SavedEntry[] = useMemo(
    () => [...offlineMeta.values()].map((e) => ({ id: e.id, origin: e.origin, savedAt: e.saved_at, bytes: e.bytes })),
    [offlineMeta],
  );

  // 曲ごとの再生回数（振り返りの再生履歴から。この端末で聴いた分）。並び順の「再生回数」に使う
  const plays = useMemo(() => playCounts(listening.listens), [listening.listens]);
  const playsOf = useCallback((t: Track) => plays.get(trackKey(t)) ?? 0, [plays]);
  // アーティストのページ：歌った曲のあとに、作曲した曲を並べる
  const artistPage = useMemo(
    () => (source === "artists" && artistKey !== null ? artistPageTracks(visible, artistKey, !!detail.artistAlbumOnly) : null),
    [source, artistKey, visible, detail.artistAlbumOnly],
  );
  const composedFrom = album === null ? artistPage?.composedFrom ?? null : null;
  const shown: Track[] = useMemo(() => {
    if (searchPage && !search) return [];
    if (album !== null) return visible.filter((t) => `${t.albumArtist}\u0000${t.album}` === album.key);
    if (artistPage) return artistPage.tracks;
    if (source === "genres" && genreKey !== null) return visible.filter((t) => inGenre(t.genre, genreKey));
    return sortable ? sortTracks(visible, sort, playsOf, (track) => stars.get(track.id) ?? 0) : visible;
  }, [searchPage, search, visible, album, artistPage, source, genreKey, sortable, sort, playsOf, stars]);
  const shownIds = useMemo(() => shown.map((t) => t.id), [shown]);
  // 検索ページ：結果が見つかった検索語を、「最近の検索」に残す。入力の途中の語（「ab」→「abc」）は、新しい語で置き換える
  const found = shown.length > 0;
  useEffect(() => {
    if (!searchPage || !search || !found) return;
    setRecents((cur) => {
      if (cur[0] === search) return cur;
      const next = [search, ...cur.filter((q) => q !== search && !search.startsWith(q))].slice(0, RECENT_SEARCH_MAX);
      writePref("recentSearches", next);
      return next;
    });
  }, [searchPage, search, found]);
  // 今いるタブをもう一度押したら、検索語を消す（検索ページでは、そのまま入力を続けられるように、検索欄を選ぶ）
  useEffect(() => {
    if (!searchReset) return;
    setQuery("");
    setSettledQuery("");
    setPlaylistQuery("");
    if (searchPage && searchInHead) searchRef.current?.focus();
  }, [searchReset]); // eslint-disable-line react-hooks/exhaustive-deps
  // スマホ：検索ページを開いたら、すぐ入力できるように、検索欄を選んでおく（結果を見ているときは、キーボードで隠さない）
  useLayoutEffect(() => {
    if (active && searchPage && searchInHead && !search) searchRef.current?.focus();
  }, [active, searchPage, searchInHead]); // eslint-disable-line react-hooks/exhaustive-deps
  // 一覧（タイル）を出すか：アルバムなどで、個別の詳細を開いていないとき
  const gridKind: "home" | GridKind | null =
    source === "home"
      ? "home"
      : playlistIndex ? "playlists"
      : source === "albums" && album === null
      ? "albums"
      : source === "artists" && artistKey === null
        ? "artists"
        : source === "genres" && genreKey === null
          ? "genres"
          : null;
  const showGrid = gridKind !== null;
  const browseTitle = searchPage ? t("lib.search") : source === "songs" ? t("nav.songs")
    : gridKind && gridKind !== "home" ? t(`nav.${gridKind}`) : null;

  const matchingPlaylists = useMemo(() => playlistIndex ? playlists.filter((p) =>
    p.name.normalize("NFKC").toLocaleLowerCase().includes(playlistSearch)) : [], [playlistIndex, playlistSearch, playlists]);
  const gridCount = playlistIndex ? matchingPlaylists.length
    : gridKind === "artists" ? artists.length : gridKind === "genres" ? genres.length : albums.length;
  // サーバーから読めず、端末にも控えが無くて、見せるものが何も無い状態（初めて開いたときにつながらない、など）
  const noServerAndNothing = !!serverError && !loading && !(playlistIndex ? playlistSearch : search)
    && !deviceOnly && (showGrid ? gridCount === 0 : shown.length === 0);
  // ジャケットの URL（サーバーの曲で、ジャケットがあるときだけ）
  const coverOf = useCallback(
    (id: string, hasCover: boolean) => {
      const server = byId.get(id)?.server;
      return baseUrl && hasCover && server ? coverUrl(baseUrl, server.id, server.cover_hash ?? undefined) : null;
    },
    [baseUrl, byId],
  );
  const artOf = useCallback((id: string, hasCover: boolean) => (online ? coverOf(id, hasCover) : null), [online, coverOf]);

  // 曲をプレーヤーのキューの形にする。音声の場所は、参照先と端末の保存状況で決める
  const toItems = useCallback(
    (list: Track[], art = artOf): QueueItem[] =>
      list.map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        album: t.album,
        durationSec: t.durationSec,
        art: art(t.id, t.hasCover),
        listening: { scope: listeningScope, track: {
          id: t.id, contentHash: t.contentHash, title: t.title, artist: t.artist, album: t.album, albumArtist: t.albumArtist, genre: t.genre,
        } },
        src: () => {
          const path = localPaths.get(t.id);
          if (path) return convertFileSrc(path);
          const server = byId.get(t.id)?.server;
          if (server) return audioUrl(baseUrl, server.id, getStreamQuality()); // 鳴らすときの設定で決める
          // デモ：曲の長さだけの無音を流す（再生・一時停止・シークは本物と同じに動く）
          return URL.createObjectURL(new Blob([silentWavBytes(t.durationSec || 1)], { type: "audio/wav" }));
        },
      })),
    [artOf, baseUrl, byId, listeningScope, localPaths],
  );
  const toQueue = useCallback((list: Track[]) => toItems(list.filter(playable)), [toItems, playable]);
  // 一覧から流す並び。季節の曲のページから流すときは、ホームのカードと同じ印を付ける
  const pageSeason = seasonPage ? seasonal?.season.id : undefined;
  const toPageQueue = useCallback((list: Track[], season = pageSeason) => toQueue(list).map((item) => ({ ...item, season })), [toQueue, pageSeason]);

  // ゲームで出題に使う曲（ゲームを開いているときだけ作る。再生できる曲だけ）
  const gameTracks = useMemo<GameTrack[]>(() => source !== "game" ? [] : toQueue(tracks).map((q) => ({
    id: q.id, title: q.title, artist: q.artist, artists: artistNames(q.artist), album: q.album, genre: q.listening?.track.genre ?? "",
    durationSec: q.durationSec, art: q.art, src: q.src,
    heardAt: q.listening ? lastHeard.get(trackKey(q.listening.track)) : undefined, // アーティスト検定の「最近聴いた順」に使う
  })), [source, toQueue, tracks, lastHeard]);

  const resumeChecked = useRef(false);
  useEffect(() => {
    if (preview || resumeChecked.current || player.current) return;
    let saved: { scope?: unknown; ids?: unknown; index?: unknown; position?: unknown; shuffled?: unknown; picked?: unknown; played?: unknown; season?: unknown; allSongs?: unknown };
    try {
      saved = JSON.parse(localStorage.getItem("mujica.resume") ?? "null");
    } catch {
      resumeChecked.current = true;
      return;
    }
    if (!saved || saved.scope !== listeningScope || !Array.isArray(saved.ids) || !saved.ids.length ||
        saved.ids.some((id) => typeof id !== "string") || typeof saved.position !== "number" ||
        !Number.isFinite(saved.position) || saved.position < 0 || typeof saved.index !== "number" ||
        !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= saved.ids.length) return;
    const ids: string[] = saved.ids;
    const byTrackId = new Map(tracks.map((track) => [track.id, track]));
    const queue = survivingQueue(ids, saved.index, saved.position, (id) => byTrackId.has(id));
    if (!queue) return;
    const settled = !loading && !serverError && !deviceError;
    // 端末に残した一覧だけで戻せるなら、サーバーの返事を待たずにプレーヤーを出す（通信が遅いときや、つながらないとき）。
    // 見つからない曲があれば、一覧が古いだけかもしれないので、読み終えてから除く
    if (!settled && queue.rows.length < ids.length) return;
    // 曲を端末に保存できるアプリでは、どちらの音源を使うかが決まるまで待つ
    if (supportsDownloads && (!settled || !playable(byTrackId.get(ids[queue.rows[queue.index]])!))) return;
    resumeChecked.current = true;
    const indices = (value: unknown) => {
      const kept = new Set(Array.isArray(value) ? value : []);
      return queue.rows.flatMap((row, i) => (kept.has(row) ? [i] : []));
    };
    const seasons: unknown[] = Array.isArray(saved.season) ? saved.season : [];
    const items = toItems(queue.rows.map((row) => byTrackId.get(ids[row])!), coverOf)
      .map((item, i) => ({ ...item, season: SEASONS.find(({ id }) => id === seasons[queue.rows[i]])?.id }));
    player.restoreQueue(items, queue.index, queue.position, saved.shuffled === true, indices(saved.picked), indices(saved.played), saved.allSongs === true);
  }, [loading, serverError, deviceError, listeningScope, tracks, playable, supportsDownloads, player.current, player.restoreQueue, toItems, coverOf]);

  // 一覧の i 番目から再生する（同じ曲を選び直したときも、頭から流し直す）
  function playFrom(list: Track[], i: number) {
    const track = list[i];
    if (!track) return;
    if (!playable(track)) {
      setNotice(t("lib.cantPlayHere"));
      return;
    }
    player.requestQueue(toPageQueue(list), list.slice(0, i).filter(playable).length, undefined, allSongs && list === shown);
  }

  function playFirst(list: Track[]) {
    const index = list.findIndex(playable);
    if (index >= 0) playFrom(list, index);
    else setNotice(t("lib.nothingPlayable"));
  }

  const trackById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);
  const trackForMemory = (memory: TrackMemory) => trackById.get(resolveMemory(memory) ?? "");
  const canReplay = (memory: TrackMemory) => {
    const track = trackForMemory(memory);
    return !!track && playable(track);
  };

  function playInOrder(list: Track[], reasons?: ReadonlyMap<string, string>) {
    const items = toQueue(list).map((item) => {
      const discoveryReason = reasons?.get(item.id);
      return discoveryReason ? { ...item, discoveryReason } : item;
    });
    if (items.length) player.requestQueue(items, 0, "straight");
    else setNotice(t("lib.nothingPlayable"));
  }

  const openPastLists = () => setSource("reflection", { detail: { reflectionTab: "past" } });
  const currentList = playlists.find(({ id }) => id === MARK_LISTS.like);
  const currentTracks = useMemo(() => playlistTracks(tracks, currentList?.track_ids ?? []), [tracks, currentList]);
  const discovery = useMemo(() => source === "home" && listening.ready ? homeDiscovery(playableForDiscovery, listening.listens) : null,
    [source, playableForDiscovery, listening.ready, listening.listens]);
  // 季節の曲から 1 曲を外す。手で足した曲は足したのを取り消し、自動で入った曲は「外した」と記録する。通知から元に戻せる
  function removeFromSeason(track: Track) {
    if (!seasonal) return;
    const season = seasonal.season.id;
    const manual = seasonal.manual.has(track.id);
    const failed = (error: unknown) => setNotice(t("lib.changeFailed", { error: describeError(String(error)) }));
    void setSeasonPin(season, track.id, manual ? null : "hide").then(() => setUndo({
      text: t("season.removed", { title: track.title }),
      run: () => { setUndo(null); void setSeasonPin(season, track.id, manual ? "add" : null).catch(failed); },
    })).catch(failed);
  }
  // 「季節の曲に追加…」の窓で、チェックを付け外ししたとき
  function toggleSeason(track: Track, season: SeasonId, on: boolean) {
    void setSeasonPin(season, track.id, on ? "add" : null)
      .then(() => setNotice(t(on ? "season.addedTo" : "season.removedFrom", { title: track.title, season: t(SEASON_TITLE[season]) })))
      .catch((error) => setNotice(t("lib.changeFailed", { error: describeError(String(error)) })));
  }
  const mixBase = useMemo(() => source === "home" ? currentTracks
    : playlist?.scope === "personal" ? playlistTracks(tracks, playlist.track_ids) : [], [source, currentTracks, playlist, tracks]);
  const mixable = useMemo(() => listening.ready && mixBase.some(playable) && outsidePlaylist(playableForDiscovery, mixBase).length > 0,
    [listening.ready, mixBase, playable, playableForDiscovery]);

  function playMixed() {
    const base = mixBase.filter(playable);
    const candidates = discoveryTracks(mixBase, playableForDiscovery, listening.listens,
      playlists.filter(({ scope }) => scope !== "personal").map(({ track_ids }) => track_ids));
    const { queue, added } = mixDiscovery(base, candidates);
    playInOrder(queue, new Map(added.map(({ track, reason }) => [track.id, reason])));
    if (queue.length) setNotice(added.length
      ? `${t("lib.discoveryNote", { title: added[0].track.title, reason: added[0].reason })}${added.length > 1 ? t("lib.discoveryMore", { count: added.length - 1 }) : ""}`
      : t("lib.playThisList"));
  }

  // 曲の行までスクロールし、少しのあいだ光らせる。行が無ければ何もしない（false を返す）
  function scrollToRow(id: string): boolean {
    // 表の行、または「曲」のタイル表示のタイル
    const row = rootRef.current?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"], .lib-song-tile[data-id="${CSS.escape(id)}"]`);
    if (!row) return false;
    // 近ければなめらかに、遠ければ（画面 2 つ分より先なら）一気に動かす（長い距離のなめらかなスクロールは待たされるため）
    const far = Math.abs(row.getBoundingClientRect().top - window.innerHeight / 2) > window.innerHeight * 2;
    row.scrollIntoView({ block: "center", behavior: far ? "auto" : "smooth" });
    setFlashId(id);
    window.setTimeout(() => setFlashId((f) => (f === id ? null : f)), 1600);
    return true;
  }

  // 一覧の種類・検索・参照先が変わったら、選択を外す
  useEffect(() => {
    setSelected(new Set());
    setSelecting(false);
    setPicker(null);
    setSelMenu(null); // 帯のメニューも閉じる（残すと、次に選んだときに勝手に開く）
    anchorRef.current = null;
  }, [source, search, deviceOnly, dislikeOnly, starMin, albumKey, artistKey, genreKey, baseUrl]);

  // 表から消えた曲（ライブラリから外したなど）は、選択からも外す
  useEffect(() => {
    setSelected((cur) => {
      if (cur.size === 0) return cur;
      const keep = new Set([...cur].filter((id) => shownIds.includes(id)));
      return keep.size === cur.size ? cur : keep;
    });
  }, [shownIds]);

  // 一覧の種類・検索・並べ替えが変わったら、描く行数を最初に戻す
  // （曲の情報を読み直したときなどには戻さない。戻すとスクロールの位置が飛んでしまうため）
  const pageKey = JSON.stringify([source, albumKey, artistKey, genreKey]); // 今のページ（一覧の種類と、開いているアルバムなど）
  // ページを移ったときは、そのページで前に描いていた行数にする。足りないと、App が覚えた深い位置まで戻れない。
  // 位置を戻すのは描いた直後なので、useEffect では間に合わず、描いている途中で決める
  const rowFilter = JSON.stringify([search, sort, deviceOnly, dislikeOnly, starMin, baseUrl, !!detail.artistAlbumOnly]);
  const [rowLimit, setRowLimit] = useState(() => rowLimits.current.get(pageKey) ?? ROW_STEP); // 曲の表で描く行数
  const [rowsFor, setRowsFor] = useState({ page: pageKey, filter: rowFilter });
  if (rowsFor.page !== pageKey || rowsFor.filter !== rowFilter) {
    rowLimits.current.set(rowsFor.page, rowLimit);
    setRowsFor({ page: pageKey, filter: rowFilter });
    setRowLimit(rowsFor.page !== pageKey ? rowLimits.current.get(pageKey) ?? ROW_STEP : ROW_STEP);
  }

  // 表の下端の目印が見えてきたら（少し手前から）、続きの行を描く
  useEffect(() => {
    if (!moreEl) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setRowLimit((n) => n + ROW_STEP);
      },
      { root: moreEl.closest(".content"), rootMargin: "800px 0px" },
    );
    observer.observe(moreEl);
    return () => observer.disconnect();
  }, [moreEl, rowLimit, shown.length]);

  // プレーヤーの曲名が押されたら、その曲を見せる。今の一覧に無ければ、検索を消して「曲」の一覧で探す
  useEffect(() => {
    if (!reveal) return;
    if (reveal.detail) {
      pendingReveal.current = null;
      detailTitle.current?.focus({ preventScroll: true });
      // 検索や端末フィルターで再生中の曲が隠れているときだけ絞り込みを解除する。
      if (!shown.some((t) => t.id === reveal.id)) {
        setQuery("");
        setSettledQuery("");
        setLibraryScope("all");
      }
      return;
    }
    pendingReveal.current = reveal.id;
    if (!isShell && shown.some((t) => t.id === reveal.id) && !showGrid) return;
    setQuery("");
    setSettledQuery("");
    setSource("songs");
    // 合図（reveal）が変わったときだけ動かす。一覧が変わるたびには動かさない
  }, [reveal]);

  // 探していた曲が表に出たら、その行まで描いてからスクロールする
  useEffect(() => {
    const id = pendingReveal.current;
    if (id === null || showGrid || isShell) return;
    const at = shown.findIndex((t) => t.id === id);
    if (at < 0) return;
    if (at >= rowLimit) {
      setRowLimit(at + ROW_STEP);
      return;
    }
    pendingReveal.current = null;
    // 表が描かれてから動かす
    window.requestAnimationFrame(() => scrollToRow(id));
  }, [reveal, shown, showGrid, rowLimit, source]);

  // タイルで見せている一覧の種類（アルバム・アーティスト・ジャンルのタイル、または「曲」のタイル表示）
  const groupKind: GridKind | null = gridKind === "home" ? null : gridKind;
  // 検索・絞り込み・並べ替えで中身が変わったら、一覧を一番上から見せる（下にスクロールしたままだと、結果が遥か上に出て見えない）。
  // ページを移ったとき（ページの値が変わったとき）は動かさず、App が覚えた位置に戻すのに任せる
  useScrollTopOnFilter(
    rootRef,
    pageKey,
    JSON.stringify([search, playlistSearch, libraryScope, dislikeOnly, starMin, sort, groupKind ? groupSort[groupKind] : null, albumArtistsOnly, !!detail.artistAlbumOnly]),
  );
  // ページ（開いている一覧・プレイリスト・アルバムなど）が変わったら、開いていたメニューと欄を閉じる。
  // Library は画面を移っても残るので、閉じないと、メニューの項目が移った先のプレイリストに効いてしまう
  // （戻るキーで別のプレイリストに戻ってから「プレイリストから外す」を押すと、確認なしで別のプレイリストの曲が消える、など）
  const pageNow = useRef("");
  pageNow.current = baseUrl + pageKey;
  useEffect(() => {
    setMenu(null);
    setCardMenu(null);
    setSelMenu(null);
    setSortMenu(null);
    setPlaylistMenu(null);
    setPicker(null);
    setRelink(null);
  }, [pageKey]);
  const songTiles = source === "songs" && viewMode.songs === "tiles";
  const groupTiles = groupKind !== null && viewMode[groupKind] === "tiles";
  const tileKind: TileKind | null = groupTiles ? groupKind : songTiles ? "songs" : null;
  // 表／タイルを切り替えられるページ
  const viewKind: TileKind | null = groupKind ?? (source === "songs" ? "songs" : null);

  // まとまりの並べ替え（追加日は、まとまりの中でいちばん新しく追加された曲の日時）
  const addedOf = useCallback((ids: string[]) => ids.reduce((max, id) => {
    const at = trackById.get(id)?.addedAt ?? "";
    return at > max ? at : max;
  }, ""), [trackById]);
  // まとまりの再生回数は、中の曲の再生回数の合計
  const playsSum = useCallback((ids: string[]) => ids.reduce((sum, id) => {
    const track = trackById.get(id);
    return sum + (track ? playsOf(track) : 0);
  }, 0), [trackById, playsOf]);
  const sortedAlbums = useMemo(() => sortGroups(albums, groupSort.albums, {
    name: (a) => a.title, artist: (a) => a.artist, added: (a) => addedOf(a.trackIds), count: (a) => a.trackIds.length, plays: (a) => playsSum(a.trackIds),
  }), [albums, groupSort.albums, addedOf, playsSum]);
  const sortedArtists = useMemo(() => sortGroups(artists, groupSort.artists, {
    name: (a) => a.name, added: (a) => addedOf(a.trackIds), count: (a) => a.trackIds.length, plays: (a) => playsSum(a.trackIds),
  }), [artists, groupSort.artists, addedOf, playsSum]);
  const sortedGenres = useMemo(() => sortGroups(genres, groupSort.genres, {
    name: (g) => g.genre, added: (g) => addedOf(g.trackIds), count: (g) => g.trackIds.length, plays: (g) => playsSum(g.trackIds),
  }), [genres, groupSort.genres, addedOf, playsSum]);

  const tracksOf = useCallback((trackIds: string[]) => trackIds.flatMap((id) => {
    const track = trackById.get(id);
    return track ? [track] : [];
  }), [trackById]);

  // 表とタイルが使う並びでグループをたどり、各グループ内の曲順も保つ。
  const groups = gridKind === "albums" ? sortedAlbums : gridKind === "artists" ? sortedArtists
    : gridKind === "genres" ? sortedGenres : null;
  const collectionTracks = useMemo(() => groups ? tracksOf([...new Set(groups.flatMap(({ trackIds }) => trackIds))]) : shown,
    [groups, shown, tracksOf]);
  const playableCount = useMemo(() => collectionTracks.filter(playable).length, [collectionTracks, playable]);
  // 全曲シャッフルだけはイマイチの曲を外す。検索やイマイチの絞り込み、アルバムの再生は明示した範囲を尊重する。
  const allSongs = source === "songs" && !searchPage && !search.trim() && !deviceOnly && !dislikeOnly && !starMin;
  const shuffleCount = allSongs ? collectionTracks.filter((track) => playable(track) && !marks.dislike.has(track.id)).length : playableCount;

  // まだキューが無ければ、下のプレーヤーからも今の一覧を再生できる。
  useEffect(() => {
    if (!preview) player.setIdleQueue(isShell || source === "playlists" ? [] : toPageQueue(collectionTracks), allSongs);
  }, [preview, player.setIdleQueue, source, toPageQueue, collectionTracks, allSongs]);

  function playCollection(action: CollectionAction, list: Track[] = collectionTracks) {
    const fromAllSongs = allSongs && list === collectionTracks;
    const items = toPageQueue(list);
    if (items.length === 0) return;
    if (action === "shuffle") {
      const candidates = items.flatMap((item, index) => !fromAllSongs || !marks.dislike.has(item.id) ? [index] : []);
      if (candidates.length === 0) return;
      player.requestQueue(items, candidates[Math.floor(Math.random() * candidates.length)], "shuffle", fromAllSongs);
    } else if (action === "play" || !player.current) {
      player.requestQueue(items, 0, "straight", action === "play" && fromAllSongs);
    } else if (action === "next") {
      player.playNext(items);
      setNotice(t("lib.queuedNext", { count: items.length }));
    } else {
      player.addToQueue(items);
      setNotice(t("lib.queuedEnd", { count: items.length }));
    }
  }

  const sortedPlaylists = useMemo(() => sortGroups(matchingPlaylists, groupSort.playlists, {
    name: (p) => p.name, added: (p) => p.created_at, count: (p) => p.track_ids.length,
  }), [matchingPlaylists, groupSort.playlists]);
  // プレイリストのページは 2 段に分ける。上：最初からあるもの（マイブーム・マイベスト）。いつも先頭で、並び順の影響を受けない。
  // 下：自分で作ったもの。並び順はこちらだけに効く（検索は両方に効く）
  const pinnedPlaylists = useMemo(() => matchingPlaylists.filter((p) => p.scope === "personal"), [matchingPlaylists]);
  const madePlaylists = useMemo(() => sortedPlaylists.filter((p) => p.scope !== "personal"), [sortedPlaylists]);

  // タイルのキー → そのまとまりの曲（タイルを選ぶと、その曲をまとめて選ぶ）
  const tileTracks = useMemo(() => new Map<string, string[]>(
    groupKind === "artists" ? artists.map((a) => [a.name, a.trackIds])
      : groupKind === "genres" ? genres.map((g) => [g.genre, g.trackIds])
        : groupKind === "albums" ? albums.map((a) => [a.key, a.trackIds])
          : groupKind === "playlists" ? matchingPlaylists.map((p) => [p.id, p.track_ids]) : [],
  ), [groupKind, albums, artists, genres, matchingPlaylists]);

  function selectTiles(keys: string[]) {
    setSelectedTiles(new Set(keys));
    setSelected(new Set(keys.flatMap((key) => tileTracks.get(key) ?? [])));
  }
  const toggleTile = (key: string) => selectTiles([...toggleIn(key)(selectedTiles)]);
  // ⌘・Ctrl・Shift を押しながらタイルを押すと、開かずに選ぶ（選び方は表と同じ）。指の端末で選んでいるあいだは、押すと追加・解除
  function selectTile(e: MouseEvent, key: string) {
    if (selecting) {
      e.preventDefault();
      e.stopPropagation();
      if (!longPress.consumed()) toggleTile(key);
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    clickGroupRow(e, key, groupKind === "artists" ? sortedArtists.map((a) => a.name)
      : groupKind === "genres" ? sortedGenres.map((g) => g.genre)
        : groupKind === "albums" ? sortedAlbums.map((a) => a.key)
          : [...pinnedPlaylists, ...madePlaylists].map((p) => p.id));
  }

  // 何も無いところからのドラッグで、タイルを四角で囲んで選ぶ
  const marquee = useMarquee({
    enabled: active && tileKind !== null,
    page: pageKey,
    rootRef,
    getSelected: () => (songTiles ? [...selected] : [...selectedTiles]),
    onSelect: (keys) => (songTiles ? setSelected(new Set(keys)) : selectTiles(keys)),
    onClear: clearSelection,
  });

  // ページや見せ方が変わったら、選んだタイルを外す（別のページのタイルが選ばれたまま残らないように）
  useEffect(() => {
    anchorTileRef.current = null;
    setSelectedTiles(new Set());
    setSelecting(false);
    setSelected((cur) => (cur.size === 0 ? cur : new Set()));
    setSelMenu(null);
  }, [gridKind, viewMode, playlistSearch, search, deviceOnly]); // 検索・絞り込みで、選んだタイルが見えなくなることもある

  // 下のスライダー・ピンチ・⌘＋ホイールで変える「大きさ」：タイルならタイルの幅、表なら行の左のジャケットの大きさ。
  // 表とタイルのどちらでもスライダーが同じ場所にあり、意味のある操作になる（切り替えても何も消えない・動かない）
  const zoom: { id: string; label: string; size: number; min: number; max: number; set: (size: number) => void } | null =
    tileKind !== null
      ? { id: `tile.${tileKind}`, label: t("lib.tileSize"), size: tileSize[tileKind], min: TILE_MIN, max: TILE_MAX,
        set: (size) => {
          setTileSize((cur) => ({ ...cur, [tileKind]: size }));
          writePref(`tile.${tileKind}`, size);
        } }
      : viewKind !== null
        ? { id: `thumb.${viewKind}`, label: t("lib.thumbSize"), size: thumbSize[viewKind], min: THUMB_MIN, max: THUMB_MAX,
          set: (size) => {
            setThumbSize((cur) => ({ ...cur, [viewKind]: size }));
            writePref(`thumb.${viewKind}`, size);
          } }
        : null;

  // 大きさを、⌘ / Ctrl＋ホイールと、トラックパッドのピンチでも変える（デスクトップの定番の操作）。
  // Mac の WebView（WebKit）はピンチを gesture のイベントで、ほかは Ctrl 付きのホイールで知らせるので、両方を受ける
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    if (!active || zoom === null) return;
    const scroller = rootRef.current?.closest<HTMLElement>(".content");
    if (!scroller) return;
    // 細かい動き（ゆっくりのピンチ）は 4px 刻みの丸めで消えてしまうので、丸める前の値を足し込んでおく
    let raw = zoomRef.current?.size ?? 0;
    const apply = (next: number) => {
      const z = zoomRef.current;
      if (!z) return;
      raw = Math.min(z.max, Math.max(z.min, next));
      const size = clampSize(raw, z.min, z.max);
      if (size !== z.size) z.set(size);
    };
    // スライダーなどで変わっていたら、足し込みを今の大きさに合わせ直す
    const current = () => {
      const z = zoomRef.current;
      if (z && Math.abs(raw - z.size) >= 4) raw = z.size;
      return raw;
    };
    // 指 2 本のピンチ（スマホ・タブレット）。スマホ幅のタイルは列の数を、それ以外は大きさを変える
    let fingers: { distance: number; size: number; cols: number } | null = null;
    const spread = (list: TouchList) => Math.hypot(list[0].clientX - list[1].clientX, list[0].clientY - list[1].clientY);
    const columnsNow = () => {
      const grid = rootRef.current?.querySelector(".lib-albums");
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const cols = tileKind !== null && scroller.closest(".app.mobile") ? columnsNow() : 0;
      fingers = { distance: spread(e.touches), size: current(), cols };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!fingers || e.touches.length !== 2) return;
      e.preventDefault();
      const scale = spread(e.touches) / fingers.distance;
      if (fingers.cols && tileKind !== null) {
        const next = pinchColumns(fingers.cols, scale);
        setTileCols((cur) => (cur[tileKind] === next ? cur : { ...cur, [tileKind]: next }));
        writePref(`cols.${tileKind}`, next);
      } else apply(fingers.size * scale);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) fingers = null;
    };
    let pinching = false; // gesture のイベントでピンチ中（同じ動きの Ctrl 付きホイールは無視する）
    let pinchBase = 0; // ピンチを始めたときの大きさ
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // ふつうのホイールは、そのままスクロール
      e.preventDefault();
      const z = zoomRef.current;
      // 1 目盛りの量は、範囲の広さに合わせる（タイルは 12px、ジャケットはそれより小さく）
      if (!pinching && z) apply(current() + wheelTileStep(e.deltaY) * ((z.max - z.min) / (TILE_MAX - TILE_MIN)));
    };
    // gesture のイベントは WebKit だけのもの（型が無いので、使う scale だけを読む）
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      pinching = true;
      pinchBase = current();
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (fingers) return; // 指の操作は、上の touch のイベントで受け取っている
      apply(pinchBase * ((e as Event & { scale?: number }).scale ?? 1));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      pinching = false;
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("gesturestart", onGestureStart);
    scroller.addEventListener("gesturechange", onGestureChange);
    scroller.addEventListener("gestureend", onGestureEnd);
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("gesturestart", onGestureStart);
      scroller.removeEventListener("gesturechange", onGestureChange);
      scroller.removeEventListener("gestureend", onGestureEnd);
    };
  }, [active, zoom?.id]);

  // Esc（とスマホの戻る操作）で選択を外す。メニューや窓が開いていれば、そちらが先に閉じる（順番は escapeStack.ts）
  useEscape(clearSelection, { active: active && (selecting || selected.size > 0 || selectedTiles.size > 0), modal: false });

  // ⌘A（Windows は Ctrl+A）で、表の曲をすべて選ぶ（Web ページの「画面の文字を全部選ぶ」ではなく、音楽アプリの全選択）
  useEffect(() => {
    if (!active || isShell) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key === "a" || e.key === "A") || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select") || el?.isContentEditable) return; // 入力欄では、文字の全選択のまま
      if (hasModal()) return;
      e.preventDefault();
      if (!showGrid) setSelected(new Set(shownIds));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, showGrid, shownIds, source]);

  // 選んだプレイリストを、キーで削除する（確認の窓を出す。曲そのものは消えない）。
  //   Mac：⌘⌫（macOS の「ゴミ箱に入れる」と同じ。⌫ だけでは、うっかり押したときにも反応するため ⌘ と組み合わせる）
  //   Windows：Delete（Windows の定番）
  // 1 つだけ選んでいるときも効く。マイブーム・マイベストは消せないので、選んでいても数えない
  useEffect(() => {
    if (!active || nowOpen || groupKind !== "playlists" || selectedTiles.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const pressed = IS_MAC
        ? e.key === "Backspace" && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
        : e.key === "Delete" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (!pressed) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select") || el?.isContentEditable) return; // 入力欄では、文字を消す操作のまま
      if (hasModal()) return; // 小さな窓が開いているあいだは受け取らない
      const deletable = playlists.filter((p) => selectedTiles.has(p.id) && p.scope !== "personal");
      if (deletable.length === 0 || busy) return;
      e.preventDefault();
      setConfirmDeleteMany(deletable);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, nowOpen, groupKind, selectedTiles, playlists, busy]);

  // 「/」か ⌘F（Windows は Ctrl+F）で検索欄へ（隠れているあいだは受け取らない）
  useEffect(() => {
    if (!active || isShell) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el?.closest("input, textarea, select") || el?.isContentEditable;
      const find = (e.key === "f" || e.key === "F") && (e.metaKey || e.ctrlKey);
      if (!find && (e.key !== "/" || typing)) return;
      if (hasModal()) return; // 小さな窓が開いているあいだは移らない
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, source]);

  // ===== プレイリスト =====

  // プレイリストの曲を保存し、一覧の表示も更新する
  async function saveTracks(plist: LibraryPlaylist, trackIds: string[], done: string, added = false): Promise<boolean> {
    if (busy || loading || !plist.writable) return false;
    setBusy(true);
    try {
      await api.setPlaylistTracks(plist, trackIds);
      setNotice(done, added ? plist.id : undefined);
      return true;
    } catch (e) {
      setNotice(t("lib.changeFailed", { error: describeError(String(e)) }));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // 曲を、プレイリストの末尾に足す。返すのは、増えた曲の数（足せなければ 0）
  async function addTo(plist: LibraryPlaylist, id: string): Promise<number> {
    if (plist.scope === "personal") return addToPersonalList(plist.id, [id]);
    const next = appendTrackId(plist.track_ids, id);
    if (next === null) {
      setNotice(t("lib.alreadyIn", { name: plist.name }));
      return 0;
    }
    return (await saveTracks(plist, next, t("lib.addedTo", { name: plist.name }), true)) ? 1 : 0;
  }

  async function addToPersonalList(id: string, ids: string[]): Promise<number> {
    try {
      const { message, added, playlistId } = await addToPlaylist(id, ids);
      setNotice(message, playlistId);
      return added;
    } catch (error) {
      setNotice(t("sidebar.addFailed", { error: describeError(String(error)) }));
      return 0;
    }
  }

  // 表示中のプレイリストで、曲を 1 つ上（-1）か下（+1）に動かす
  function moveInPlaylist(id: string, dir: -1 | 1) {
    if (!playlist) return;
    const next = moveTrackId(playlist.track_ids, id, dir);
    if (next === null) return;
    void saveTracks(playlist, next, t("lib.reordered"));
  }

  // ===== ドラッグ =====
  // 曲の行はどの一覧でもドラッグできる。プレイリストのタブに落とすと、そのプレイリストに追加する。
  // プレイリストを見ているときは、行の間に落とすと並べ替える。
  const draggable = !busy && !TOUCH; // 指の端末の長押しは「選ぶ」に使う

  function endDrag() {
    setDragIds([]);
    stopReorder.current?.();
    stopReorder.current = null;
  }

  // 並べ替えられるのは、プレイリストを本来の順で見ているときだけ（検索中は、入れる場所が分からなくなるため）
  const orderable = !!playlist?.writable && !search;
  const gripShown = orderable && TOUCH; // 指の端末は、行の右端の ≡ で動かす

  // ids の曲を、target の曲の前（after なら後ろ）へ動かして保存する。保存が終わるまでは、動かした順で見せる
  function moveTracks(ids: string[], target: string, after: boolean) {
    if (!playlist || busy || loading) return;
    const next = moveTrackIdsTo(playlist.track_ids, ids, target, after);
    if (!next) return;
    setPendingReorder({ playlistId: playlist.id, ids: next });
    void saveTracks(playlist, next, t("lib.reordered")).finally(() => setPendingReorder(null));
  }
  const reorder = useQueueSort(gripShown ? shown.slice(0, rowLimit).map((track, i) => ({ id: i, item: track.id })) : [],
    (moved, target, after) => moveTracks(moved.map((i) => shown[i].id), shown[target].id, after), selected);

  function reorderTracks(row: HTMLTableRowElement, ids: string[], event: { clientX: number; clientY: number; dataTransfer: DataTransfer }) {
    if (!orderable || busy || loading) return;
    const scroller = row.closest<HTMLElement>(".content");
    if (!scroller) return;
    stopReorder.current?.();
    stopReorder.current = startDragReorder(row, scroller, event, new Set(ids), (target, after) => moveTracks(ids, target, after));
  }

  // ===== まとめての操作（⌘ / Shift を押しながらのクリックで選んだ曲） =====

  // 選んだ曲（表の並びの順）
  const selectedIds = useMemo(() => shownIds.filter((id) => selected.has(id)), [shownIds, selected]);

  function clearSelection() {
    setSelected(new Set());
    setSelectedTiles(new Set());
    setSelecting(false);
    setPicker(null);
    setSelMenu(null);
  }

  // 行のクリック：⌘ なら選ぶ／外す、Shift なら起点からここまでを選ぶ、何も押していなければその 1 曲だけを選ぶ。
  // 再生はダブルクリック（か Enter、行頭の再生ボタン）。曲の一覧の定番の操作に合わせている
  function clickRow(e: MouseEvent, id: string) {
    setSelected((cur) => clickSelection(shownIds, cur, anchorRef.current, id, e));
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) setPicker(null);
    if (!e.shiftKey || !anchorRef.current) anchorRef.current = id;
  }

  // 指の端末：1 回押すと再生、長押しでメニュー。メニューの「選択」で選び始めると、押すたびに追加・解除
  const longPress = useLongPress();
  const rowSwipe = useRowSwipe();
  const toggleIn = (id: string) => (cur: Set<string>) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  function holdRow(e: ReactPointerEvent<HTMLElement>, id: string) {
    longPress.start(e, (at) => (selecting ? setSelected(toggleIn(id)) : setMenu({ id, ...at })));
  }

  function tapRow(e: MouseEvent, id: string, i: number) {
    if (!TOUCH) {
      clickRow(e, id);
      return;
    }
    if (longPress.consumed() || rowSwipe.consumed()) return;
    if (selecting) setSelected(toggleIn(id));
    else if ((e.target as HTMLElement).closest("button, a, input")) return;
    else if (playingId !== id) playFrom(shown, i);
    else if (!player.isPlaying) player.toggle();
  }

  // 行頭の再生ボタン：再生中の曲なら一時停止／再開、そうでなければその曲から流す
  function playButton(e: MouseEvent, id: string, i: number) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || selecting) return; // 修飾キー付きと、指で選んでいるあいだは、行の選択として扱う（行のクリックへ渡す）
    e.stopPropagation();
    if (playingId === id) player.toggle();
    else playFrom(shown, i);
  }

  // 複数の曲を、プレイリストの末尾に足す（入っている曲は飛ばす）
  async function addManyTo(plist: LibraryPlaylist, ids: string[]): Promise<number> {
    if (plist.scope === "personal") return addToPersonalList(plist.id, ids);
    if (ids.length === 1) return addTo(plist, ids[0]);
    const next = appendTrackIds(plist.track_ids, ids);
    if (next === null) {
      setNotice(t("lib.allAlreadyIn", { name: plist.name }));
      return 0;
    }
    const added = next.length - plist.track_ids.length;
    return (await saveTracks(plist, next, t("lib.addedCount", { name: plist.name, count: added }), true)) ? added : 0;
  }

  // 選んだ曲を、表示中のプレイリストから外す
  function removeSelectedFromPlaylist() {
    if (!playlist?.writable || busy || loading) return;
    const next = withoutTrackIds(playlist.track_ids, selectedIds);
    if (next === null) return;
    void saveTracks(playlist, next, t("lib.removedCount", { name: playlist.name, count: playlist.track_ids.length - next.length }));
    clearSelection();
  }

  // 選択中の曲だけを、開いているプレイリストから外す。
  useEffect(() => {
    if (!active || nowOpen || !playlist?.writable || busy || loading || !selectedIds.length || dragIds.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.shiftKey) return;
      const pressed = (e.key === "Delete" && !e.metaKey) || (IS_MAC && e.key === "Backspace" && e.metaKey);
      if (!pressed) return;
      const el = e.target;
      if (el instanceof HTMLElement && (el.isContentEditable || el.closest("input, textarea, select, [role='textbox'], [role='combobox']"))) return;
      if (hasModal()) return;
      e.preventDefault();
      removeSelectedFromPlaylist();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, nowOpen, playlist, busy, loading, selectedIds, dragIds.length]);

  // 曲を再生キューへ（next が真なら次に再生、偽ならキューの最後）。入れたら true
  // 運ぶ曲の呼び名（1 曲なら曲名、まとめてなら曲数）
  const labelOf = (list: Track[]) => (list.length === 1 ? list[0].title : t("common.songCount", { count: list.length }));

  function queueTracks(list: Track[], next: boolean, from?: Point): boolean {
    const items = toQueue(list);
    if (!items.length) {
      setNotice(t("lib.selectionUnplayable"));
      return false;
    }
    if (next) player.playNext(items);
    else player.addToQueue(items);
    setNotice(t(next ? "lib.queuedNext" : "lib.queuedEnd", { count: items.length }));
    // 指で払って入れたときは、曲が払った場所からプレーヤーへ飛んでいく（D.P.G.K.モード）
    if (from) burstDopaGlitter({ kind: next ? "queue-next" : "queue-last", ...from, label: labelOf(list), row: document.querySelector(".player") });
    return true;
  }

  // 表の行を指で払ったときの操作。左へ短く払うと次に再生、深く払うと最後に追加。右へ払うとプレイリストに追加。
  // 深く払う操作は、右手の親指を長く動かせて、左端からの「戻る」とも重ならない左向きに置く。
  // 払うだけで済む操作なので、プレイリストから外すなど、元に戻しにくいものは入れない
  const swipeActions = (list: Track[]): RowSwipeActions => ({
    left: [
      { label: t("queueChoice.next"), run: (at) => queueTracks(list, true, at) },
      { label: t("queueChoice.append"), run: (at) => queueTracks(list, false, at) },
    ],
    right: [{
      label: t("now.addToPlaylist"),
      run: (at) => setPicker({ ...at, ids: list.map((track) => track.id), anchor: false }),
    }],
  });

  function queueSelected(next: boolean) {
    if (queueTracks(shown.filter((t) => selected.has(t.id)), next)) clearSelection();
  }

  // 表示中のプレイリストから、曲を外す（曲そのものはライブラリに残る）
  function removeFromPlaylist(id: string) {
    if (!playlist) return;
    const next = withoutTrackId(playlist.track_ids, id);
    if (next === null) return;
    void saveTracks(playlist, next, t("lib.removedFrom", { name: playlist.name }));
  }

  // 表示中のプレイリストの名前を変える
  async function renameCurrent() {
    if (!playlist || busy) return;
    if (renameText.trim() === playlist.name) {
      setRenaming(false);
      return;
    }
    const problem = playlistNameError(renameText);
    if (problem) {
      setNotice(problem);
      return;
    }
    setBusy(true);
    try {
      await api.renamePlaylist(playlist, renameText.trim());
      setRenaming(false);
      setNotice(t("sidebar.renamed", { name: renameText.trim() }));
    } catch (e) {
      setNotice(t("sidebar.renameFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // 表示中のプレイリストを削除する（確認の窓で「削除」を押したとき。曲そのものは消えない）
  async function deleteCurrent() {
    setConfirmDelete(false);
    if (!playlist || busy) return;
    setBusy(true);
    const snapshot = snapshotForDopa(document.querySelector(".lib-head")); // D.P.G.K.モード：消える前の見出しを写し取る
    try {
      await api.deletePlaylist(playlist);
      burstDopaGlitter({ kind: "remove", snapshot });
      setSource("playlists", { replace: true }); // 消したプレイリストのページが、戻る先に残らないよう置き換える
      setNotice(t("sidebar.deleted", { name: playlist.name }));
    } catch (e) {
      setNotice(t("sidebar.deleteFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // 選んだプレイリストを、まとめて削除する（確認の窓で「削除」を押したとき。曲そのものは消えない）
  async function deleteMany(list: LibraryPlaylist[]) {
    setConfirmDeleteMany(null);
    if (busy) return;
    setBusy(true);
    let done = 0;
    let firstError: unknown = null;
    try {
      // 1 つずつ消す（プレイリストの書き換えは、同時に 1 つだけにしている）
      // D.P.G.K.モード：消える前のタイルを写し取っておき、消せたものから順に崩して見せる
      const snapshots = new Map(list.map((p) => [p.id, snapshotForDopa(document.querySelector(`[data-tile-key="${CSS.escape(p.id)}"]`))]));
      for (const p of list) {
        try {
          await api.deletePlaylist(p);
          burstDopaGlitter({ kind: "remove", snapshot: snapshots.get(p.id) });
          done += 1;
        } catch (e) {
          firstError ??= e;
        }
      }
      clearSelection();
      setNotice(firstError
        ? t("lib.deletedPartial", { done, rest: list.length - done, error: describeError(String(firstError)) })
        : t("lib.deletedMany", { count: done }));
    } finally {
      setBusy(false);
    }
  }

  // ===== 曲ごとの操作 =====

  // 端末に保存済みの曲を読む（Tauri の外では読めないので、空のまま）
  async function refreshOffline() {
    const read = ++offlineRead.current;
    const entries = await offlineEntries().catch(() => [] as OfflineEntry[]);
    if (read !== offlineRead.current) return;
    setOffline(Object.fromEntries(entries.map((e) => [e.id, e.path])));
    setOfflineMeta(new Map(entries.map((e) => [e.id, e])));
  }

  // 一括保存は１曲ずつ行い、途中で失敗しても保存済みの曲を使えるようにする。
  // 進み具合は、画面右下のパネル（DownloadPanel）に、曲ごとに出す。「中止」で、今の曲は途中でやめ、残りは始めない
  // force：保存済みの曲も、今の品質で入れ直す（設定の「データ」から。自分で保存したか自動かは、そのまま引き継ぐ）
  async function saveOffline(ids: string[], options: { force?: boolean } = {}, owner = ownerKey(ids)) {
    if (!baseUrl) return;
    if (offlineLock.current) {
      // ほかの保存が動いている。押した一覧は順番待ちにして、終わったら始める（同じ一覧を二重に入れない）
      if (offlineWork?.owner !== owner) setOfflineQueue((queue) => queue.some((job) => job.owner === owner) ? queue : [...queue, { ids, options, owner }]);
      return;
    }
    const quality = getDownloadPreferences().quality;
    const pending = [...new Set(ids)].flatMap((id) => {
      const remoteId = options.force ? (downloadedIds.get(id)?.[0] ?? byId.get(id)?.server?.id) : downloadSources.get(id);
      const track = byId.get(id)?.track;
      const origin = options.force && remoteId ? (offlineMeta.get(remoteId)?.origin ?? "manual") : "manual";
      return remoteId ? [{ id, remoteId, origin, title: track?.title?.trim() || t("unset.title"), artist: track?.artist?.trim() || "" }] : [];
    });
    if (!pending.length) return;
    offlineLock.current = true;
    cancelRequested.current = false;
    const work = { ids: new Set(pending.map(({ id }) => id)), completed: 0, total: pending.length, downloading: true, owner };
    setOfflineWork(work);
    setBatch(newBatch(pending));
    let completed = 0;
    // 前の「中止」の合図が残っていると、すぐ止まってしまうので、始める前に下ろす
    await resetDownloadCancel().catch(() => {});
    // 曲ごとの進み具合（届いたバイト数）を受け取る
    const unlisten = await onDownloadProgress((p) => setBatch((b) => b && progressItem(b, p.id, p.received, p.total))).catch(() => null);
    try {
      for (const item of pending) {
        if (cancelRequested.current) break;
        setBatch((b) => b && startItem(b, item.id));
        try {
          await downloadTrack(baseUrl, item.remoteId, { quality, origin: item.origin });
          setBatch((b) => b && finishItem(b, item.id, "done"));
        } catch (error) {
          const message = String(error);
          if (message.includes(DOWNLOAD_CANCELLED)) {
            setBatch((b) => b && finishItem(b, item.id, "cancelled"));
            break;
          }
          setBatch((b) => b && finishItem(b, item.id, "failed", describeError(message)));
        }
        completed += 1;
        setOfflineWork({ ...work, completed });
      }
      // 中止したら、まだ始めていない曲を「中止」にする
      setBatch((b) => b && cancelRest(b));
      await refreshOffline();
    } finally {
      unlisten?.();
      setBatch((b) => b && { ...b, cancelling: false, finished: true });
      offlineLock.current = false;
      setOfflineWork(null);
    }
  }

  // 前の保存が終わったら、順番待ちの先頭を始める（終わったあとの最新の状態で、保存済みの曲を除いて数え直す）
  useEffect(() => {
    if (offlineWork || offlineLock.current || offlineQueue.length === 0) return;
    const [next, ...rest] = offlineQueue;
    setOfflineQueue(rest);
    void saveOffline(next.ids, next.options, next.owner);
  }, [offlineWork, offlineQueue]);

  // プレイリストの顔。いろいろなアルバムの曲が入るので、アルバムの一覧と同じように、ジャケットが何種類もあれば重ね、
  // 1 種類ならその絵にする。絵が無いときは、いいね・お気に入りは評価の印、ほかは null（呼ぶ側の印を出す）。
  // small は表の行の小さな絵（重ねると見えないので 1 枚にする）
  function playlistCover(id: string, trackIds: string[], small = false) {
    const mark = MARK_CHOICES.find((kind) => MARK_LISTS[kind] === id);
    const covers = pickCovers(distinctCovers(tracksOf(trackIds)), coverSeed, mark ?? id).map((trackId) => artOf(trackId, true)).filter((url): url is string => url !== null);
    if (!covers.length) {
      if (mark) {
        const Icon = MARK_ICONS[mark];
        return { stacked: false, node: <span className={`mark-art mark-${mark}`}><Icon filled /></span> };
      }
      const art = playlistArt(trackIds); // 絵の印が無い曲（端末の曲など）でも、読める絵があれば出す
      return art ? { stacked: false, node: <img src={coverAt(art, small ? 160 : 480)} alt="" loading="lazy" draggable={false} /> } : null;
    }
    if (small || covers.length === 1) {
      return { stacked: false, node: <img src={coverAt(covers[0], small ? 160 : 480)} alt="" loading="lazy" draggable={false} /> };
    }
    return { stacked: true, node: <CoverStack stack={covers.map((src) => coverAt(src, 480))} seed={coverSeed} salt={mark ?? id} /> };
  }

  // プレイリストの見出しの「…」のメニュー（管理の操作。押すと窓が出るものには「…」を付ける）
  function playlistMenuEntries(): MenuEntry[] {
    if (!playlist) return [];
    const entries: MenuEntry[] = [];
    // 前の「新しいリストに切り替える」で残した過去の選曲は、振り返りで見られる
    if (playlist.id === "personal-current" && listening.profile.past.length) {
      entries.push({ kind: "item", label: t("lib.viewPast"), onSelect: openPastLists });
    }
    if (playlist.connected) {
      if (entries.length) entries.push({ kind: "divider" });
      entries.push(
        { kind: "item", label: t("sidebar.rename"), disabled: busy || renaming, onSelect: () => {
          setRenameText(playlist.name);
          setRenaming(true);
        } },
        { kind: "item", label: t("lib.deletePlaylistMenu"), danger: true, dopa: "remove", disabled: busy, onSelect: () => setConfirmDelete(true) },
      );
    }
    return entries;
  }

  // まとまりの並び順を変えて、覚えておく
  function setGroupSortFor(kind: GridKind, next: GroupSort) {
    setGroupSort((all) => ({ ...all, [kind]: next }));
    writePref(`sort.${kind}`, next);
  }

  // 表の行を、⌘・Ctrl・Shift を押しながらクリックしたとき：⌘ なら選ぶ／外す、Shift なら起点からここまで（普通のクリックは、その行を開く）
  function clickGroupRow(e: MouseEvent, key: string, order: string[]) {
    selectTiles([...clickSelection(order, selectedTiles, anchorTileRef.current, key, e)]);
    if (!e.shiftKey || !anchorTileRef.current) anchorTileRef.current = key;
  }

  // 一覧で使うプレイリストのジャケットは、中にある曲のうち画像を読める最初のもの。
  function playlistArt(ids: string[]) {
    for (const id of ids) {
      const art = artOf(id, trackById.get(id)?.hasCover === true);
      if (art) return art;
    }
    return null;
  }

  // まとまりの表に出す行と列
  function groupTableModel(kind: GridKind): { rows: GroupRow[]; titleLabel: string; columns: GroupColumn[]; thumbShape: "square" | "round" } {
    const secOf = (ids: string[]) => ids.reduce((sum, id) => sum + (trackById.get(id)?.durationSec ?? 0), 0);
    // 追加日は日付だけ（「2026/11/26」）
    const dateOf = (ids: string[]) => addedOf(ids).slice(0, 10).replace(/-/g, "/");
    const common = (ids: string[]) => ({
      count: t("common.songCount", { count: ids.length }),
      time: formatTotal(secOf(ids)),
      added: dateOf(ids),
      plays: playsSum(ids) > 0 ? t("lib.playsCount", { count: playsSum(ids) }) : "—",
    });
    const cols: Record<string, GroupColumn> = {
      artist: { id: "artist", label: t("sort.artist"), className: "c-artist", sortKey: "artist" },
      albums: { id: "albums", label: t("sort.album"), className: "c-small c-albums-count" },
      count: { id: "count", label: t("sort.count"), className: "c-small c-count", sortKey: "count" },
      time: { id: "time", label: t("lib.totalTime"), className: "c-small c-total-time" },
      added: { id: "added", label: t("sort.added"), className: "c-date", sortKey: "added" },
      plays: { id: "plays", label: t("sort.plays"), className: "c-small c-plays", sortKey: "plays" },
    };
    if (kind === "playlists") {
      return {
        titleLabel: t("nav.playlists"),
        thumbShape: "square",
        columns: [cols.count, cols.time, { ...cols.added, label: t("sort.created") }],
        rows: madePlaylists.map((p) => {
          return { key: p.id, title: p.name, trackIds: p.track_ids,
            thumb: playlistCover(p.id, p.track_ids, true)?.node ?? <PlaylistIcon />,
            cells: { ...common(p.track_ids), added: p.created_at.slice(0, 10).replace(/-/g, "/") } };
        }),
      };
    }
    if (kind === "albums") {
      return {
        titleLabel: t("sort.album"),
        thumbShape: "square",
        columns: [cols.artist, cols.count, cols.time, cols.added, cols.plays],
        rows: sortedAlbums.map((a) => {
          const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
          return { key: a.key, title: a.title, sub: a.artist, trackIds: a.trackIds,
            thumb: art ? <img src={coverAt(art, 160)} alt="" loading="lazy" draggable={false} /> : <NoteIcon />,
            cells: { artist: a.artist, ...common(a.trackIds) } };
        }),
      };
    }
    if (kind === "artists") {
      return {
        titleLabel: t("sort.artist"),
        thumbShape: "round",
        columns: [cols.albums, cols.count, cols.time, cols.added, cols.plays],
        rows: sortedArtists.map((a) => {
          const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
          return { key: a.name, title: a.name, trackIds: a.trackIds,
            thumb: art ? <img src={coverAt(art, 160)} alt="" loading="lazy" draggable={false} /> : <span className="group-initial">{[...a.name][0]}</span>,
            cells: { albums: t("lib.albumCountCell", { count: a.albumCount }), ...common(a.trackIds) } };
        }),
      };
    }
    return {
      titleLabel: t("sort.genre"),
      thumbShape: "square",
      columns: [cols.count, cols.time, cols.added, cols.plays],
      rows: sortedGenres.map((g) => {
        const hue = genreHue(g.genre);
        return { key: g.genre, title: g.genre || noGenre(), trackIds: g.trackIds,
          // ジャンルは、タイルと同じ色の小さな四角
          thumb: <span className={hue === null ? "group-genre none" : "group-genre"}
            style={hue === null ? undefined : ({ "--genre-hue": hue } as CSSProperties)}><NoteIcon /></span>,
          cells: common(g.trackIds) };
      }),
    };
  }

  // 設定の「データ」で「この品質で入れ直す」を押したとき：品質の違う保存を、今の品質で入れ直す（進み具合は右下のパネル）
  const redownloadRef = useRef<() => void>(() => {});
  redownloadRef.current = () => {
    const quality = getDownloadPreferences().quality;
    const ids = [...offlineMeta.values()]
      .filter((e) => e.requested !== quality) // 頼んだ品質で見る（小さくならない曲を入れ直し続けない）
      .flatMap((e) => {
        const trackId = byId.get(e.id)?.track.id;
        return trackId ? [trackId] : [];
      });
    void saveOffline(ids, { force: true });
  };
  useEffect(() => {
    if (preview || !supportsDownloads) return;
    const redownload = () => redownloadRef.current();
    const changed = () => void refreshOffline();
    window.addEventListener("mujica:redownload", redownload);
    window.addEventListener("mujica:offline-changed", changed);
    return () => {
      window.removeEventListener("mujica:redownload", redownload);
      window.removeEventListener("mujica:offline-changed", changed);
    };
  }, [supportsDownloads]);

  // 自動で保存した曲を、自分で保存した曲にする（自動では消されなくなる）
  async function keepOffline(trackId: string) {
    for (const id of downloadedIds.get(trackId) ?? []) await setOfflineOrigin(id, "manual").catch(() => {});
    await refreshOffline();
    setNotice(t("lib.pinned"));
  }

  // 一括保存を中止する（今の曲は途中でやめ、書きかけは消える。保存済みの曲は残る）
  async function cancelOffline() {
    cancelRequested.current = true;
    setOfflineQueue([]); // 順番待ちの保存も、始めない
    setBatch((b) => b && { ...b, cancelling: true });
    await cancelDownloads().catch(() => {});
  }

  // 曲の端末の保存を消す（ライブラリや音楽フォルダには影響しない）
  async function dropOffline(trackIds: string[]) {
    const targets = trackIds.filter((id) => downloadedIds.get(id)?.length);
    if (offlineLock.current || !targets.length) return;
    offlineLock.current = true;
    setOfflineWork({ ids: new Set(targets), completed: 0, total: targets.length, downloading: false, owner: "" });
    try {
      for (const trackId of targets) {
        for (const id of downloadedIds.get(trackId) ?? []) await deleteOffline(id);
      }
      setNotice(targets.length === 1 ? t("lib.dlDeletedOne") : t("lib.dlDeletedMany", { count: targets.length }));
    } catch (e) {
      setNotice(t("lib.deleteFailed", { error: describeError(String(e)) }));
    } finally {
      await refreshOffline();
      offlineLock.current = false;
      setOfflineWork(null);
    }
  }

  // この端末にだけある曲を、サーバーにアップロードする（置き場所はサーバーがタグから決める）。1 曲失敗しても、残りは続ける
  async function uploadTracks(trackIds: string[]) {
    const targets = trackIds.flatMap((id) => {
      const entry = byId.get(id);
      return entry?.device && !entry.server && !uploadingIds.current.has(id) ? [{ id, path: entry.device.path }] : [];
    });
    if (!online || !baseUrl || !targets.length) return;
    const url = baseUrl;
    for (const { id } of targets) uploadingIds.current.add(id);
    setUploading(new Set(uploadingIds.current));
    // 送っている途中なら、断らずに列に並べる
    if (isWorking()) setNotice(t("work.queued", { count: targets.length }));
    await enqueueWork(async () => {
      let sent = 0;
      let failed = 0;
      for (const [i, target] of targets.entries()) {
        setNotice(t("qd.uploading", { i: i + 1, n: targets.length }));
        try {
          await uploadFile(url, "", target.path);
          sent += 1;
        } catch {
          failed += 1;
        }
      }
      setNotice(failed === 0 ? t("qd.uploaded", { count: sent }) : t("add.uploadedPartial", { count: sent, failed }));
      for (const { id } of targets) uploadingIds.current.delete(id);
      setUploading(new Set(uploadingIds.current));
      if (sent > 0) reloadCatalog();
    });
  }

  // この端末のライブラリに追加した曲を削除する（アップロード済みの曲は、ストリーミングで聴ける）
  async function removeFromDevice(trackIds: string[]) {
    const targets = trackIds.flatMap((id) => byId.get(id)?.device?.id ?? []);
    if (!targets.length) return;
    // アップロードの途中なら、送り終わってから消す（送っている途中のファイルを消さない）
    if (isWorking()) setNotice(t("work.queued", { count: targets.length }));
    await enqueueWork(async () => {
      let removed = 0;
      try {
        for (const id of targets) {
          await removeLocalTrack(id);
          removed += 1;
        }
        setNotice(t("data.clearAllDone", { count: removed }));
      } catch (e) {
        setNotice(t("lib.deleteFailed", { error: describeError(String(e)) }));
      } finally {
        reloadCatalog();
      }
    });
  }

  // アップロードしていない曲は、削除するとアプリで聴けなくなるので、確認する
  function askRemoveFromDevice(trackIds: string[]) {
    const ids = trackIds.filter((id) => byId.get(id)?.device);
    if (ids.some((id) => !byId.get(id)?.server)) setConfirmRemoveLocal(ids);
    else void removeFromDevice(ids);
  }

  // 曲の情報（タグなど）を、音楽フォルダのファイルから読み直す。曲の情報の窓の「ファイルから情報を更新」から使う
  async function rescan(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.rescanTrack(id);
      setNotice(t("lib.tagsReread"));
    } catch (e) {
      setNotice(t("lib.rereadFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // 曲の移動先の候補（同じファイル名）を探す
  async function findCandidates(track: Track) {
    if (busy) return;
    setBusy(true);
    const page = pageNow.current;
    try {
      const result = await api.relinkCandidates(track.id);
      if (page !== pageNow.current) return; // 探しているあいだに別のページへ移ったら、出さない
      setRelink({ track, result });
    } catch (e) {
      setNotice(t("lib.candidatesFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // 候補の場所に、曲の参照先を直す（曲 ID は変わらない）
  async function relinkTo(path: string) {
    if (!relink || busy) return;
    const id = relink.track.id;
    setBusy(true);
    try {
      await api.relinkTrack(id, path);
      setRelink(null);
      setNotice(t("lib.relinked", { path }));
    } catch (e) {
      setNotice(t("lib.relinkFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // 曲をライブラリから外す（メニューで二度押しして実行）。音楽フォルダのファイルは消えない
  async function removeFromLibrary(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.removeTracks([id]);
      player.forget(id);
      setNotice(t("lib.unregistered"));
    } catch (e) {
      setNotice(t("lib.unregisterFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // ===== 曲のメニュー =====

  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);

  // 別の画面に移ったら、開いていたメニューを閉じる（戻ったときに古い位置に残らないように）
  useEffect(() => {
    if (!active) closeMenu();
  }, [active, closeMenu]);

  // 「…」ボタンや右クリックで、その曲のメニューを開く
  function openMenu(e: MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();
    // 「…」ボタンなら、ボタンの左下に開く。右クリックなら、押した位置に開く
    const button = (e.target as HTMLElement).closest("button");
    if (button) {
      const r = button.getBoundingClientRect();
      setMenu({ id, x: r.right - 220, y: r.bottom + 4 });
    } else {
      setMenu({ id, x: e.clientX, y: e.clientY });
    }
  }

  // 曲のメニューの項目（参照先や、プレイリストを見ているかで変わる）
  function menuEntries(track: Track): MenuEntry[] {
    const entries: MenuEntry[] = [];
    const add = (entry: MenuEntry) => {
      // 区切り線は、直前が区切り線のときは足さない（2 本続かないように）
      if (entry.kind === "divider" && entries[entries.length - 1]?.kind === "divider") return;
      entries.push(entry);
    };
    // 最後に区切り線が残っていたら外して返す
    const done = () => (entries[entries.length - 1]?.kind === "divider" ? entries.slice(0, -1) : entries);

    // いちばん上：曲名と、評価・スター（押しても閉じず、付いたことがその場で見える）
    add({ kind: "heading", label: track.title });
    if (canMark) {
      add({
        kind: "content",
        content: (
          <div className="menu-rating">
            <TrackMarks trackId={track.id} onNotice={setNotice} />
            <StarRating trackId={track.id} onNotice={setNotice} />
          </div>
        ),
      });
      add({ kind: "divider" });
    }

    if (TOUCH) add({ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect: () => { setSelecting(true); setSelected(new Set([track.id])); } });

    // 再生キューへの追加（どの一覧・参照先でも使える）
    add({
      kind: "item",
      label: t("queueChoice.next"),
      icon: <QueueIcon />,
      disabled: !playable(track),
      onSelect: () => {
        player.playNext(toQueue([track]));
        setNotice(t("lib.playNextNotice", { title: track.title }));
      },
    });
    add({
      kind: "item",
      label: t("lib.queueAppend"),
      icon: <QueueAddIcon />,
      disabled: !playable(track),
      onSelect: () => {
        player.addToQueue(toQueue([track]));
        setNotice(t("lib.appendNotice", { title: track.title }));
      },
    });
    add({ kind: "item", label: t("lib.addToPlaylistMenu"), icon: <PlaylistIcon />, disabled: busy || loading, onSelect: () => { if (menu) setPicker({ x: menu.x, y: menu.y, ids: [track.id], anchor: false }); } });
    add({ kind: "divider" });
    if (playlist !== null) {
      // ≡ で動かせるときは、メニューには出さない
      if (!gripShown) {
        const i = playlist.track_ids.indexOf(track.id);
        add({ kind: "item", label: t("lib.moveUp"), icon: <SortIcon />, disabled: busy || !playlist.writable || i <= 0, onSelect: () => moveInPlaylist(track.id, -1) });
        add({
          kind: "item",
          label: t("lib.moveDown"),
          icon: <SortIcon />,
          disabled: busy || !playlist.writable || i < 0 || i >= playlist.track_ids.length - 1,
          onSelect: () => moveInPlaylist(track.id, 1),
        });
      }
      add({ kind: "item", label: t("lib.removeFromPlaylist"), icon: <CloseIcon />, dopa: "remove", disabled: busy || !playlist.writable, onSelect: () => removeFromPlaylist(track.id) });
    }
    if (seasonPage) add({ kind: "item", label: t("season.removeShort"), icon: <CloseIcon />, dopa: "remove", disabled: !canMark, onSelect: () => removeFromSeason(track) });
    add({ kind: "divider" });
    add({ kind: "item", label: t("lib.trackInfo"), icon: <InfoIcon />, onSelect: () => setInfo(track) });
    add({ kind: "item", label: t("season.menuAdd"), icon: <CalendarIcon />, disabled: !canMark, onSelect: () => setSeasonTrack(track) });

    // この端末のライブラリに追加した曲の操作
    const entry = byId.get(track.id);
    if (supportsDownloads && entry?.device) {
      add({ kind: "divider" });
      if (!entry.server && baseUrl) {
        add({ kind: "item", label: t("lib.upload"), icon: <UploadIcon />, disabled: !online || uploading.has(track.id), onSelect: () => void uploadTracks([track.id]) });
      }
      add({ kind: "item", label: t("lib.removeLocal"), icon: <TrashIcon />, danger: true, dopa: "remove", disabled: uploading.has(track.id), onSelect: () => askRemoveFromDevice([track.id]) });
    }

    // ここから下はサーバーの曲だけの操作（端末のライブラリでは使えない）
    const server = entry?.server;
    if (!demo && !server) return done();
    add({ kind: "divider" });
    if (downloadedIds.has(track.id)) {
      add({ kind: "item", label: t("lib.deleteDownload"), icon: <TrashIcon />, dopa: "remove", disabled: !!offlineWork, onSelect: () => void dropOffline([track.id]) });
    } else if (downloadSources.has(track.id)) {
      add({ kind: "item", label: t("lib.saveToDevice"), icon: <DownloadedIcon />, disabled: savingNow([track.id]), onSelect: () => void saveOffline([track.id]) });
    }
    if (!demo && !online) return done();
    add({
      kind: "item",
      label: t(track.missing ? "lib.findNewLocationMissing" : "lib.findNewLocation"),
      icon: <SearchIcon />,
      disabled: busy,
      onSelect: () => void findCandidates(track),
    });
    add({ kind: "divider" });
    add({
      kind: "item",
      // 「…」は、押すと確認の窓が出る合図（macOS の決まり）
      label: t("lib.unregisterMenu"),
      icon: <TrashIcon />,
      danger: true,
      dopa: "remove",
      disabled: busy,
      onSelect: () => setConfirmRemove(track),
    });
    return done();
  }

  const menuTrack = menu ? (tracks.find((t) => t.id === menu.id) ?? null) : null;
  const shownSec = shown.reduce((sum, t) => sum + t.durationSec, 0);

  // 表の見出しのセル。「曲」の一覧では押すと並べ替える（昇順 → 降順 → 元の並び）
  function headCell(key: SortKey, label: string, className: string) {
    if (!sortable) return <th className={className}>{label}</th>;
    const on = sort?.key === key ? sort.dir : null;
    return (
      <th className={className} aria-sort={on === "asc" ? "ascending" : on === "desc" ? "descending" : "none"}>
        <button type="button" className={on ? "th-sort on" : "th-sort"} onClick={() => setSort((s) => nextSort(s, key))}>
          {label}
          {on && <ChevronRightIcon className={on === "asc" ? "sort-ind up" : "sort-ind down"} />}
        </button>
      </th>
    );
  }

  // 一覧が空のときに出す文言
  function emptyText(): { title: string; body: string } {
    if (searchPage && !search) return { title: t("lib.searchPlaceholder"), body: "" };
    if (playlistIndex) return { title: playlistSearch ? t("err.playlistNotFound") : t("lib.noPlaylists"), body: "" };
    if (dislikeOnly || starMin) return { title: t("lib.notFound"), body: "" };
    if (noAlbumArtistMatches) return { title: t("lib.noAlbumArtists"), body: t("lib.noAlbumArtistsBody") };
    if (deviceOnly) return search
      ? { title: t("lib.notFoundHere"), body: t("lib.searchAllBody", { search }) }
      : { title: t("lib.noSongsHere"), body: "" };
    if (search) return { title: t("lib.notFound"), body: t("lib.noMatch", { search }) };
    if (seasonPage) return { title: t("lib.noSongsYet"), body: "" };
    if (tracks.length === 0 && missing.length > 0) return { title: t("lib.libraryEmpty"), body: t("lib.libraryEmptyMissing", { count: missing.length }) };
    if (!playlist && source.startsWith("pl:")) return { title: t("err.playlistNotFound"), body: t("lib.pickAnotherPlaylist") };
    if (playlist) return { title: t("lib.noSongsYet"), body: t(TOUCH ? "lib.noSongsYetTouch" : "lib.noSongsYetBody") };
    if (!baseUrl && !demo)
      return { title: t("lib.libraryEmpty"), body: t("lib.libraryEmptyDevice") };
    return { title: t("lib.libraryEmpty"), body: t("lib.libraryEmptyServer") };
  }

  if (source === "game") {
    return <Game preview={preview} tracks={gameTracks} scope={listeningScope} headSlot={visiblePage ? headSlot : null} loading={loading}
      page={detail.game ?? GAME_HOME} onPage={(page, up) => onView("game", { detail: { game: page }, up })} />;
  }

  if (source === "reflection") {
    return (
      <>
        <Reflection
          headSlot={visiblePage ? headSlot : null}
          tab={detail.reflectionTab ?? "history"}
          onTab={(reflectionTab) => setSource("reflection", { detail: { reflectionTab } })}
          listens={listening.listens}
          past={listening.profile.past}
          ready={listening.ready}
          failed={listening.failed}
          available={canReplay}
          addable={(memory) => !!trackForMemory(memory)}
          onPlay={(memories) => playInOrder(memories.flatMap((memory) => {
            const track = trackForMemory(memory);
            return track ? [track] : [];
          }))}
          onAdd={(memory) => {
            const track = trackForMemory(memory);
            if (track) void addToPersonalList("personal-current", [track.id]);
          }}
        />
        {notice && <div className="toast" role="status">{notice.text}</div>}
      </>
    );
  }

  const collectionPlayback = (
    <CollectionPlayback key={JSON.stringify([source, albumKey, artistKey, genreKey, gridKind === "artists" ? albumArtistsOnly : detail.artistAlbumOnly])}
      canPlay={playableCount > 0} canShuffle={allSongs ? shuffleCount > 0 : shuffleCount > 1} onAction={playCollection} />
  );
  const noAlbumArtistMatches = gridKind === "artists" && albumArtistsOnly && visible.length > 0 && artists.length === 0;
  const emptyLibrary = emptyText();

  function toggleAlbumArtists() {
    const next = !albumArtistsOnly;
    anchorTileRef.current = null;
    clearSelection();
    setCardMenu(null);
    setAlbumArtistsOnly(next);
    writePref("artists.albumOnly", next);
  }
  // 「ダウンロード済みだけ表示」のフィルター。押すと入・切が替わるチップ（アイコン＋文字）にする。
  // ライブラリ全体に効く設定なので、ページごとではなく、上のバー（検索の隣）に 1 つだけ置く。
  // 入っているときは色が付く（もう一度押すと切れる。×は「チップを消す」合図なので付けない）
  const scopeControl = scopeAvailable && (
    <button
      type="button"
      className={deviceOnly ? "lib-filter-chip on" : "lib-filter-chip"}
      aria-pressed={deviceOnly}
      title={t(deviceOnly ? "lib.showAll" : "lib.showDeviceOnly")}
      onClick={() => setLibraryScope(deviceOnly ? "all" : "device")}
    >
      <DownloadedIcon />
      <span className="lib-filter-label">{t("lib.downloadedFilter")}</span>
    </button>
  );
  const searchTools = (
    <div className="lib-topbar-tools">
      {scopeControl}
      {source === "songs" && !searchPage && (
        <button type="button" className={dislikeOnly ? "lib-filter-chip on" : "lib-filter-chip"}
          aria-pressed={dislikeOnly} aria-label={t("mark.dislikeFilter")} title={t("mark.dislikeFilter")}
          onClick={() => setDislikeFilter(!dislikeOnly)}>
          <ThumbsDownIcon filled={dislikeOnly} />
          <span className="lib-filter-label">{t("mark.dislikeShort")}</span>
        </button>
      )}
      {source === "songs" && !searchPage && (
        <button type="button" className={starMin ? "lib-filter-chip on" : "lib-filter-chip"}
          aria-haspopup="menu" aria-expanded={!!starMenu} aria-label={t("stars.filter")} title={t("stars.filter")}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setStarMenu((cur) => (cur ? null : { x: r.left, y: r.bottom + 4 }));
          }}>
          <StarIcon filled={starMin > 0} />
          <span className="lib-filter-label">{starMin ? starFilterLabel(starMin) : t("stars.name")}</span>
        </button>
      )}
      <form className="lib-search" role="search" onSubmit={(event) => {
        event.preventDefault();
        const term = searchInput.trim();
        if (!term || playlistIndex) return;
        setSettledQuery(term);
        if (source === "home") setSource("songs");
      }}>
        <button type="submit" className="lib-search-submit" aria-label={t("lib.search")} title={t("lib.search")} disabled={!searchInput.trim()}>
          <SearchIcon />
        </button>
        <input
          ref={searchRef}
          type="search"
          placeholder={t(playlistIndex ? "lib.searchPlaylists" : shortSearchHint ? "lib.search" : "lib.searchPlaceholder")}
          aria-label={t(playlistIndex ? "lib.searchPlaylists" : "lib.searchSongs")}
          value={searchInput}
          onChange={(e) => (playlistIndex ? setPlaylistQuery : setQuery)(e.target.value)}
        />
      </form>
    </div>
  );
  const headCover = playlist ? playlistCover(playlist.id, playlist.track_ids) : null; // 開いたプレイリストの見出しの絵
  const seasonCover = seasonPage && seasonal ? playlistCover(seasonal.season.id, seasonal.tracks.map((track) => track.id)) : null; // 季節の曲のページの見出しの絵
  const showDownloadColumn = supportsDownloads && (!!baseUrl || localPaths.size > 0);
  // 曲の表で出す補助列（表の実際の幅から決める。曲名はいつも出す）
  const cols = trackColumns(tableWidth);
  // ホームの「いいね」のカード
  const likesCard = () => (
    <MyBoomCard
      kind={t("nav.playlists")}
      title={t("personal.current")}
      meta={currentTracks.length === 0 ? t("lib.noSongsYet") : `${t("common.songCount", { count: currentTracks.length })}・${formatTotal(currentTracks.reduce((sum, t) => sum + t.durationSec, 0))}`}
      tracks={currentTracks}
      artOf={artOf}
      playable={playable}
      mark={<span className="mark-art mark-like"><ThumbsUpIcon filled /></span>}
      seed={coverSeed}
      salt="like"
      onOpen={() => setSource(`pl:${MARK_LISTS.like}`)}
    >
      {currentTracks.length === 0 ? (
        <button type="button" className="btn" onClick={() => setSource("songs")}>{t("mb.browse")}</button>
      ) : (
        <>
          <button type="button" className="btn primary" data-dopa="play" disabled={!currentTracks.some(playable)} onClick={() => playFirst(currentTracks)}><PlayIcon />{t("player.play")}</button>
          <button type="button" className="btn" data-dopa="shuffle" disabled={!currentTracks.some(playable) || currentTracks.length < 2} onClick={() => playCollection("shuffle", currentTracks)}><ShuffleIcon />{t("player.shuffle")}</button>
          {mixable && <button type="button" className="btn" onClick={playMixed}>{t("lib.playMixed")}</button>}
        </>
      )}
    </MyBoomCard>
  );
  // 選んだタイルの印（ジャケットの右上）
  const tileMark = (key: string) => groupKind !== null && (selecting || selectedTiles.has(key)) && <SelectionMark on={selectedTiles.has(key)} label={selectedTilesLabel(groupKind, 1)} />;
  // プレイリストのタイル 1 枚。いいね・お気に入りは、評価の印と色を付けた大きなカードにする（中身と操作は同じ）
  function playlistTile(p: LibraryPlaylist) {
    const mark = MARK_CHOICES.find((kind) => MARK_LISTS[kind] === p.id);
    const MarkIcon = mark && MARK_ICONS[mark];
    const cover = playlistCover(p.id, p.track_ids);
    return (
      <div key={p.id} data-tile-key={p.id} className={`lib-album${mark ? ` lib-mark-card mark-${mark}` : ""}${selectedTiles.has(p.id) ? " selected" : ""}`}
        onClickCapture={(e) => selectTile(e, p.id)} onContextMenu={(e) => (TOUCH ? e.preventDefault() : openCardMenu(e, p.track_ids, p.name))}
        onPointerDown={(e) => holdCard(e, p.id, p.track_ids, p.name)}>
        {MarkIcon && <MarkIcon filled className="lib-mark-icon" />}
        <div className="lib-album-art" draggable={!TOUCH && p.track_ids.length > 0}
          onDragStart={(e) => startTrackDrag(e, p.track_ids, p.name)}>
          <button type="button" className={cover?.stacked ? "lib-album-cover stack" : "lib-album-cover"} aria-label={t("lib.open", { name: p.name })} onClick={() => openPlaylist(p.id)}>
            {cover?.node ?? <PlaylistIcon />}
          </button>
          {tileMark(p.id)}
          {p.track_ids.length > 0 && cardActions(p.track_ids, p.name)}
        </div>
        <button type="button" className="lib-album-text" tabIndex={-1} title={p.name} onClick={() => openPlaylist(p.id)}>
          <MarqueeLabel text={p.name} className="lib-album-title" />
          <span className="lib-album-sub">{t("common.songCount", { count: p.track_ids.length })}</span>
        </button>
      </div>
    );
  }

  // 曲の表の見た目の設定と、列見出し（一覧のページでは、スクロールする本文の外に描くので、関数にして使い回す。
  // 中で使う値の一部はこの後ろで決まるので、描くときに呼ぶ）
  // アルバムのページでは、見出しに同じジャケットが大きく出ているので、行の小さなジャケットは出さない
  const rowArt = album === null;
  const trackTableStyle = source === "songs" ? ({ "--thumb": `${thumbSize.songs}px` } as CSSProperties) : undefined;
  const trackHead = () => (
    <thead>
      <tr>
        {cols.num && <th className="c-num">#</th>}
        {headCell("title", t("sort.title"), "c-title")}
        {cols.artist && headCell("artist", t("sort.artist"), "c-artist")}
        {album === null && cols.album && headCell("album", t("sort.album"), "c-album")}
        {cols.genre && headCell("genre", t("sort.genre"), "c-genre")}
        {cols.stars && headCell("stars", t("stars.name"), "c-stars")}
        {cols.time && headCell("time", t("sort.time"), "c-time")}
        <th className="c-more" aria-label={t("lib.colActions")} />
        {showDownloadColumn && <th className="c-download" scope="col" aria-label={t("lib.colSaved")}>{downloadAllCell()}</th>}
        {gripShown && <th className="c-grip" />}
      </tr>
    </thead>
  );

  function playlistDownloadControl() {
    if (!showDownloadColumn || !playlist?.track_ids.length) return null;
    // 見出しのボタンは検索結果だけでなく、プレイリスト全体を対象にする。
    const ids = playlist.track_ids;
    const count = ids.filter((id) => downloadSources.has(id)).length;
    const saved = ids.every((id) => localPaths.has(id));
    const working = savingNow(ids);
    const label = t(working ? "lib.downloading" : saved ? "lib.savedOnDevice" : "lib.download");
    const description = working || saved ? label
      : count > 0 ? t("lib.downloadUnsaved", { count })
      : t(online ? "lib.nothingToDownload" : "lib.connectToDownload");
    return (
      <button type="button" className="btn" disabled={!count || working} title={description}
        onClick={() => void saveOffline(ids)}>
        {working ? <span className="lib-download-spinner" aria-hidden="true" /> : saved ? <SavedOnDeviceIcon /> : <DownloadedIcon />}
        {label}
      </button>
    );
  }

  // タイルの並び（.lib-albums）に渡す、タイルの最小幅
  const tileStyle = tileKind === null ? undefined : ({
    "--tile-min": `${tileSize[tileKind]}px`,
    ...(tileCols[tileKind] ? { "--tile-columns": `repeat(${tileCols[tileKind]}, minmax(0, 1fr))` } : {}),
  } as CSSProperties);

  // 並び順（ページ名のすぐ右）。下に並ぶ中身の設定なので、中身の見出しの横に置く。
  // メニューは「何で並べるか」と「向き」の 2 段（デスクトップの定番）
  type Choice = { label: string; checked: boolean; pick: () => void };
  const sortModel: { button: string; keys: Choice[]; dirs: Choice[] } | null = (() => {
    if (groupKind) {
      const kind = groupKind;
      const cur = groupSort[kind];
      const set = (next: GroupSort) => setGroupSortFor(kind, next);
      const words = dirLabels(cur.key);
      return {
        button: `${t(GROUP_SORTS[kind].find((o) => o.key === cur.key)?.label ?? "sort.default")}・${shortDir(cur.key, cur.dir)}`,
        // 同じものを選び直したときは、向きをそのままにする
        keys: GROUP_SORTS[kind].map((o) => ({ label: t(o.label), checked: o.key === cur.key,
          pick: () => set(o.key === cur.key ? cur : { key: o.key, dir: defaultDir(o.key) }) })),
        dirs: dirOrder(cur.key).map((dir) => ({ label: words[dir], checked: cur.dir === dir, pick: () => set({ ...cur, dir }) })),
      };
    }
    if (source === "songs") {
      const words = sort ? dirLabels(sort.key) : null;
      return {
        button: songSortLabel(sort),
        keys: SONG_SORTS.map((o) => ({ label: t(o.label), checked: o.key === (sort?.key ?? null),
          pick: () => setSort(o.key === null ? null : o.key === sort?.key ? sort : { key: o.key, dir: defaultDir(o.key) }) })),
        // 「標準」（サーバーの並び）には向きが無い
        dirs: sort && words ? dirOrder(sort.key).map((dir) => ({ label: words[dir], checked: sort.dir === dir, pick: () => setSort({ ...sort, dir }) })) : [],
      };
    }
    return null;
  })();
  const sortLabel = sortModel?.button ?? "";
  const sortControl = sortModel !== null && (
    <button
      type="button"
      className="lib-sort"
      aria-haspopup="menu"
      aria-expanded={!!sortMenu}
      aria-label={t("lib.sortBy", { label: sortLabel })}
      title={t("lib.changeSort")}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setSortMenu((cur) => (cur ? null : { x: r.left, y: r.bottom + 4 }));
      }}
    >
      <SortIcon />
      <span className="lib-sort-label">{sortLabel}</span>
      <ChevronRightIcon className="lib-sort-chevron" />
    </button>
  );

  // タイルのホバーには「再生」だけを出す（押し間違いを防ぎ、いちばん大事な操作を目立たせる）。
  // ダウンロードは、右クリックのメニューと、開いたページの見出しで行う。全曲を保存済みなら、角に印を常に出す
  function cardActions(trackIds: string[], label: string) {
    const saved = !!baseUrl && trackIds.length > 0 && trackIds.every((id) => localPaths.has(id));
    const working = savingNow(trackIds);
    return (
      <>
        {(saved || working) && (
          <span className="lib-card-saved" role="img" aria-label={t(working ? "lib.savingShort" : "lib.savedHere")} title={t(working ? "lib.savingShort" : "lib.savedHere")}>
            {working ? <span className="lib-download-spinner" aria-hidden="true" /> : <SavedOnDeviceIcon />}
          </span>
        )}
        <div className="lib-card-actions">
          <button type="button" className="lib-album-play" data-dopa="play" aria-label={t("lib.playNamed", { name: label })} title={t("player.play")}
            onClick={() => playInOrder(tracksOf(trackIds))}><PlayIcon /></button>
        </div>
      </>
    );
  }

  // タイルの右クリックのメニュー（再生のしかたと、端末への保存）
  function openCardMenu(event: MouseEvent, trackIds: string[], label: string) {
    event.preventDefault();
    setCardMenu({ x: event.clientX, y: event.clientY, trackIds, label });
  }
  // 指の端末：タイルや行を長押しすると、右クリックと同じメニューを開く。選んでいるあいだは、押したときと同じく追加・解除
  function holdGroup(at: HoldPoint, key: string, trackIds: string[], label: string) {
    if (selecting) toggleTile(key);
    else setCardMenu({ ...at, key, trackIds, label });
  }
  function holdCard(event: ReactPointerEvent<HTMLElement>, key: string, trackIds: string[], label: string) {
    longPress.start(event, (at) => holdGroup(at, key, trackIds, label), ".lib-card-actions");
  }
  function cardMenuEntries({ key, trackIds, label }: NonNullable<typeof cardMenu>): MenuEntry[] {
    const list = tracksOf(trackIds);
    const count = trackIds.filter((id) => downloadSources.has(id)).length;
    const saved = !!baseUrl && trackIds.length > 0 && trackIds.every((id) => localPaths.has(id));
    const entries: MenuEntry[] = [
      { kind: "heading", label },
      ...(key === undefined ? [] : [{ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect: () => { setSelecting(true); selectTiles([key]); } } as MenuEntry]),
      { kind: "item", label: t("player.play"), icon: <PlayIcon />, dopa: "play", onSelect: () => playCollection("play", list) },
      { kind: "item", label: t("lib.shufflePlay"), icon: <ShuffleIcon />, dopa: "shuffle", disabled: list.length < 2, onSelect: () => playCollection("shuffle", list) },
      { kind: "item", label: t("queueChoice.next"), icon: <QueueIcon />, onSelect: () => playCollection("next", list) },
      { kind: "item", label: t("lib.queueAppend"), icon: <QueueAddIcon />, onSelect: () => playCollection("append", list) },
    ];
    if (showDownloadColumn && (count > 0 || saved)) {
      entries.push({ kind: "divider" });
      entries.push(count > 0
        ? { kind: "item", label: t("lib.saveToDeviceN", { count }), icon: <DownloadedIcon />, disabled: savingNow(trackIds), onSelect: () => void saveOffline(trackIds) }
        : { kind: "item", label: t("lib.allSaved"), icon: <SavedOnDeviceIcon />, disabled: true, onSelect: () => {} });
    }
    return entries;
  }

  // 開いたアルバムなどの曲表では、「保存」列の見出しからまとめて操作できる。
  // ダウンロード済みで絞っているとき、または一覧の曲がすべて端末にあるときは、ダウンロードの削除になる
  // （曲の行と同じく、チェックの印にポインターを乗せるとゴミ箱に変わる）。削除するのは、その一覧にあるダウンロードだけ。
  const bulkDownloadable = album !== null || (source === "artists" && artistKey !== null)
    || (source === "genres" && genreKey !== null) || playlist !== null || seasonPage;
  function downloadAllCell() {
    if (!bulkDownloadable) return null;
    const ids = shownIds;
    const count = ids.filter((id) => downloadSources.has(id)).length;
    const working = savingNow(ids);
    if (working) return <span className="lib-track-storage" role="img" aria-label={t("lib.savingShort")} title={t("lib.savingShort")}><span className="lib-download-spinner" aria-hidden="true" /></span>;
    // この端末にだけある曲があれば、見出しからまとめてアップロードできる
    const unsent = ids.filter((id) => unsentIds.has(id));
    if (supportsDownloads && unsent.length > 0 && count === 0) {
      const label = t("lib.uploadN", { count: unsent.length });
      return (
        <button type="button" className="lib-track-download" disabled={unsent.every((id) => uploading.has(id))} aria-label={label} title={label}
          onClick={() => void uploadTracks(unsent)}>
          <UploadIcon />
        </button>
      );
    }
    if (deviceOnly || count === 0) {
      // 取り込んだ音源も端末にあるので、ダウンロードの ID がある曲だけを使う。
      const downloaded = ids.filter((id) => downloadedIds.has(id));
      if (downloaded.length > 0) {
        const label = t("lib.deleteDownloadsN", { count: downloaded.length });
        return (
          <button ref={bulkOfflineButton} type="button" className="lib-track-download saved" data-dopa="remove" disabled={!!offlineWork}
            aria-label={label} title={label} aria-haspopup="dialog" onClick={() => setConfirmDropOffline(downloaded)}>
            <SavedOnDeviceIcon className="lib-download-check" />
            <TrashIcon className="lib-download-trash" />
          </button>
        );
      }
    }
    if (count > 0) {
      const label = t(count === ids.length ? "lib.downloadAll" : "lib.downloadRemaining", { count });
      return (
        <button type="button" className="lib-track-download" disabled={savingNow(ids)} aria-label={label} title={label}
          onClick={() => void saveOffline(ids)}>
          <DownloadedIcon />
        </button>
      );
    }
    const saved = ids.length > 0 && ids.every((id) => localPaths.has(id));
    return saved ? <span className="lib-track-storage saved" role="img" aria-label={t("lib.allSaved")} title={t("lib.allSaved")}><SavedOnDeviceIcon /></span> : null;
  }

  // 端末のライブラリに追加した曲の「保存」列。サーバーに無ければ ↑、あれば ✓（ホバーでごみ箱）
  function localStorageCell(track: Track) {
    const entry = byId.get(track.id);
    if (!baseUrl || !entry?.device) {
      return <span className="lib-track-storage" role="img" aria-label={t("lib.importedHere")} title={t("lib.importedHere")}><StorageIcon /></span>;
    }
    const sent = !!entry.server;
    const working = uploading.has(track.id);
    const action = t(sent ? "lib.removeLocal" : "lib.upload");
    return (
      <button type="button" className={`lib-track-download${sent ? " saved" : ""}`} data-dopa={sent ? "remove" : undefined}
        aria-label={`「${track.title}」：${action}`}
        title={sent ? t("lib.removeLocalHint") : online ? action : t("lib.uploadOffline")}
        disabled={working || (!sent && !online)}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
        onDoubleClick={(event) => event.stopPropagation()}
        onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onClick={(event) => {
          event.stopPropagation();
          if (!sent) void uploadTracks([track.id]);
          else if (event.detail > 0 && TOUCH) openMenu(event, track.id);
          else askRemoveFromDevice([track.id]);
        }}>
        {working ? <span className="lib-download-spinner" aria-hidden="true" /> : sent ? (
          <><SavedOnDeviceIcon className="lib-download-check" /><TrashIcon className="lib-download-trash" /></>
        ) : <UploadIcon />}
      </button>
    );
  }

  function trackDownload(track: Track) {
    const downloaded = downloadedIds.has(track.id);
    const working = offlineWork?.ids.has(track.id);
    if (!downloaded && localPaths.has(track.id)) {
      return localStorageCell(track);
    }
    if (!downloaded && !downloadSources.has(track.id) && !working) return null;
    // 自動で保存した曲（スマートダウンロード）か。押すと消すのではなく、自分で保存した曲にする
    const auto = downloaded && (downloadedIds.get(track.id) ?? []).every((id) => offlineMeta.get(id)?.origin === "smart");
    const action = t(auto ? "lib.pinAction" : downloaded ? "lib.deleteDownload" : "lib.download");
    return (
      <button type="button" className={`lib-track-download${downloaded ? " saved" : ""}${auto ? " auto" : ""}`} data-dopa={downloaded && !auto ? "remove" : undefined}
        aria-label={`「${track.title}」：${action}`}
        title={auto ? t("lib.autoSavedHint")
          : downloaded ? t("lib.deleteDownloadHint") : action}
        disabled={downloaded ? !!offlineWork : savingNow([track.id])}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
        onDoubleClick={(event) => event.stopPropagation()}
        onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onClick={(event) => {
          event.stopPropagation();
          if (!downloaded) void saveOffline([track.id]);
          else if (auto) void keepOffline(track.id);
          else if (event.detail > 0 && TOUCH) openMenu(event, track.id);
          else void dropOffline([track.id]);
        }}>
        {working ? <span className="lib-download-spinner" aria-hidden="true" /> : auto ? (
          <SavedOnDeviceIcon className="lib-download-check" />
        ) : downloaded ? (
          <><SavedOnDeviceIcon className="lib-download-check" /><TrashIcon className="lib-download-trash" /></>
        ) : <DownloadedIcon />}
      </button>
    );
  }

  return (
    <div className="lib" ref={rootRef}>
      {/* ドラッグでの範囲選択の四角 */}
      {marquee.band && (
        <div
          className="lib-marquee"
          aria-hidden="true"
          style={{
            left: marquee.band.left,
            top: marquee.band.top,
            width: Math.max(0, marquee.band.right - marquee.band.left),
            height: Math.max(0, marquee.band.bottom - marquee.band.top),
          }}
        />
      )}
      {/* 検索欄は、上部のバーの右に置く（ライブラリを見ているときだけ）。スマホは、一覧の見出しの中に置く */}
      {visiblePage && searchSlot && !searchInHead && createPortal(searchTools, searchSlot)}

      {/* 選び始めるボタン（指の端末）。長押しのメニューの「選択」でも始められる */}
      {TOUCH && visiblePage && selectSlot && !selecting && !isShell && !(searchPage && !search)
        && (groupKind !== null ? gridCount > 0 : !showGrid && shown.length > 0) && createPortal(
        <button type="button" className="select-start" onClick={() => setSelecting(true)}>{t("lib.select")}</button>,
        selectSlot,
      )}

      {/* 一覧の見出しと、表の列見出しの置き場所。スクロールする本文の外（上部のバーのすぐ下）に描く */}
      {visiblePage && browseTitle && headSlot && createPortal(
        <>
          <header className={gridKind && gridKind !== "home" ? "lib-browse-head over-grid" : "lib-browse-head"}>
            <div className={gridKind === "artists" ? "lib-browse-title lib-artist-browse-title" : "lib-browse-title"}>
              <h1 className="page-title">{browseTitle}</h1>
              {gridKind === "artists" ? (
                <div className="lib-artist-tools">
                  {sortControl}
                  <button type="button" className={albumArtistsOnly ? "lib-filter-chip on" : "lib-filter-chip"}
                    aria-pressed={albumArtistsOnly} onClick={toggleAlbumArtists}>
                    {t("lib.albumArtistsOnly")}
                  </button>
                </div>
              ) : !playlistIndex && !(searchPage && !search) && sortControl}
            </div>
            {!playlistIndex && !(searchPage && !search) && collectionPlayback}
            {searchInHead && <div className="lib-head-search">{searchTools}</div>}
          </header>
          <div className="lib-col-head" ref={setColHead} />
        </>,
        headSlot,
      )}
      {demo && <div className="banner" role="status">{t("lib.demoBanner")}</div>}
      {/* 控え（キャッシュ）も無く、表示するものが何も無いときは、小さなバナーではなく、大きな案内（下の ServerUnreachable）を出す */}
      {serverError && !noServerAndNothing && (
        <div className="banner" role="status">
          <span>{t("lib.serverUnreachable")}</span>
          <button type="button" className="link" disabled={loading} onClick={reload}>{t("lib.reload")}</button>
          <button type="button" className="link" onClick={onOpenSettings}>{t("lib.connectionSettings")}</button>
        </div>
      )}
      {deviceError && (
        <div className="banner danger" role="alert">
          <WarningIcon />
          <span>{t("lib.deviceLoadFailed")}</span>
          <button type="button" className="link" disabled={loading} onClick={reload}>{t("lib.reload")}</button>
        </div>
      )}

      {/* ===== 見出し：プレイリストやアルバムを開いているとき ===== */}
      {playlist && (
        <header className={playlist.scope === "personal" ? "lib-head lib-head-with-playback personal-list-head" : "lib-head lib-head-with-playback"}>
          <button type="button" className="lib-back" aria-label={t("lib.backToPlaylists")} title={t("lib.backToPlaylists")}
            onClick={() => setSource("playlists")}>
            <BackIcon />
          </button>
          <div
            className={headCover?.stacked ? "lib-head-art pl stack" : "lib-head-art pl"}
            aria-hidden="true"
            draggable={!TOUCH && shownIds.length > 0}
            onDragStart={(e) => startTrackDrag(e, shownIds, playlist?.name ?? "")}
            title={TOUCH ? undefined : t("lib.dragToAdd")}
          >
            {headCover?.node ?? <NoteIcon />}
          </div>
          <div className="lib-head-info">
            <div className="lib-head-kind">{t("nav.playlists")}</div>
            {renaming ? (
              <form
                className="lib-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  void renameCurrent();
                }}
              >
                <input
                  autoFocus
                  aria-label={t("sidebar.renameField")}
                  maxLength={200}
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Escape") return;
                    e.preventDefault(); // 名前の変更だけをやめる（選択などは外さない）
                    setRenaming(false);
                  }}
                />
                <button type="submit" className="btn primary" disabled={busy || !renameText.trim()}>
                  {t("lib.save")}
                </button>
                <button type="button" className="btn" onClick={() => setRenaming(false)}>
                  {t("lib.stop")}
                </button>
              </form>
            ) : (
              <h2 className="lib-head-title"><MarqueeLabel className="lib-head-label" text={playlist.name} /></h2>
            )}
            <div className="lib-head-sub">
              {t("common.songCount", { count: shown.length })}{shown.length > 0 && ` ・ ${formatTotal(shownSec)}`}
              {playlist.pending && t("lib.pendingSend")}
            </div>
          </div>
          {/* 名前の変更・削除などは、再生やダウンロードと分けて「…」にしまう */}
          <div className="lib-head-actions">
            {collectionPlayback}
            {playlistDownloadControl()}
            {playlist.writable && (
              <button type="button" className="btn" disabled={busy || loading} onClick={() => setEditing(playlist)}>{t("pledit.open")}</button>
            )}
            {mixable && (
              <button type="button" className="btn" onClick={playMixed}>{t("lib.playMixed")}</button>
            )}
            {playlistMenuEntries().length > 0 && (
              <button
                type="button"
                className="btn lib-head-more"
                aria-haspopup="menu"
                aria-expanded={!!playlistMenu}
                aria-label={t("lib.playlistActions")}
                title={t("lib.playlistActions")}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPlaylistMenu((cur) => (cur ? null : { x: r.right - 220, y: r.bottom + 4 }));
                }}
              >
                <MoreIcon />
              </button>
            )}
          </div>
        </header>
      )}

      {seasonPage && seasonal && (
        <header className="lib-head lib-head-with-playback">
          <button type="button" className="lib-back" aria-label={t("app.back")} title={t("app.back")} onClick={() => setSource("home")}>
            <BackIcon />
          </button>
          <div
            className={seasonCover?.stacked ? "lib-head-art pl stack" : "lib-head-art pl"}
            aria-hidden="true"
            draggable={!TOUCH && shownIds.length > 0}
            onDragStart={(e) => startTrackDrag(e, shownIds, t(SEASON_TITLE[seasonal.season.id]))}
            title={TOUCH ? undefined : t("lib.dragToAdd")}
          >
            {seasonCover?.node ?? <NoteIcon />}
          </div>
          <div className="lib-head-info">
            <h2 className="lib-head-title"><MarqueeLabel className="lib-head-label" text={t(SEASON_TITLE[seasonal.season.id])} /></h2>
            <div className="lib-head-sub">
              {t("common.songCount", { count: shown.length })}{shown.length > 0 && ` ・ ${formatTotal(shownSec)}`}
            </div>
          </div>
          <div className="lib-head-actions">
            {collectionPlayback}
          </div>
        </header>
      )}

      {album && (
        <header className="lib-head lib-head-with-playback">
          <button type="button" className="lib-back" onClick={() => setAlbumKey(null)} aria-label={t("lib.backToAlbums")} title={t("lib.backToAlbums")}>
            <BackIcon />
          </button>
          {(() => {
            // ジャケットが何種類もあるアルバムは、一覧のタイルと同じように重ねる（見出しは大きいので、乗せても散らさない）。
            // 再生中の曲がこのアルバムにあれば、その曲の絵を表にする
            const kinds = album.coverTrackIds.length;
            const playing = player.current ? trackById.get(player.current.id) : undefined;
            const playingHere = playing && playing.hasCover && album.trackIds.includes(playing.id) ? playing : undefined;
            let ids = album.coverTrackIds;
            if (playingHere) {
              const same = ids.find((id) => trackById.get(id)?.coverHash === playingHere.coverHash);
              ids = [playingHere.id, ...ids.filter((id) => id !== same)];
            }
            const picked = kinds > 1
              ? (playingHere ? [ids[0], ...pickCovers(ids.slice(1), coverSeed, album.key, MAX_STACKED_COVERS - 1)] : pickCovers(ids, coverSeed, album.key))
              : [];
            const stack = picked.map((id) => artOf(id, true)).filter((url): url is string => url !== null);
            return (
              <div
                className={stack.length > 1 ? "lib-head-art stack" : "lib-head-art"}
                aria-hidden="true"
                draggable={!TOUCH && shownIds.length > 0}
                onDragStart={(e) => startTrackDrag(e, shownIds, album?.title ?? "")}
                title={t("lib.dragToAdd")}
              >
                {stack.length > 1 ? (
                  <CoverStack stack={stack} seed={coverSeed} salt={album.key} />
                ) : album.coverTrackId && artOf(album.coverTrackId, true) ? (
                  <img src={artOf(album.coverTrackId, true) ?? ""} alt="" />
                ) : (
                  <NoteIcon />
                )}
              </div>
            );
          })()}
          <div className="lib-head-info">
            <div className="lib-head-kind">{t("sort.album")}</div>
            <div className="lib-detail-title">
              <h2 ref={detailTitle} tabIndex={-1} className="lib-head-title">
                <MarqueeLabel className="lib-head-label" text={album.title} />
              </h2>
            </div>
            <div className="lib-head-sub">
              {formatArtists(album.artist)} ・ {t("common.songCount", { count: shown.length })} ・ {formatTotal(shownSec)}
            </div>
          </div>
          <div className="lib-head-actions">
            {collectionPlayback}
          </div>
        </header>
      )}

      {source === "artists" && artistKey !== null && (
        <header className="lib-head lib-head-with-playback">
          <button type="button" className="lib-back" onClick={() => setArtistKey(null)} aria-label={t("lib.backToArtists")} title={t("lib.backToArtists")}>
            <BackIcon />
          </button>
          <div
            className="lib-head-art round"
            aria-hidden="true"
            draggable={!TOUCH && shownIds.length > 0}
            onDragStart={(e) => startTrackDrag(e, shownIds, artistKey ?? "")}
            title={t("lib.dragToAdd")}
          >
            {(() => {
              const cover = shown.find((t) => t.hasCover);
              const art = cover ? artOf(cover.id, true) : null;
              return art ? <img src={art} alt="" /> : <span className="lib-initial">{[...(artistKey ?? "?")][0]}</span>;
            })()}
          </div>
          <div className="lib-head-info">
            <div className="lib-head-kind">{t(detail.artistAlbumOnly ? "lib.albumArtistKind" : composedFrom === 0 ? "lib.composerKind" : "sort.artist")}</div>
            <div className="lib-detail-title">
              <h2 ref={detailTitle} tabIndex={-1} className="lib-head-title">
                <MarqueeLabel className="lib-head-label" text={artistKey} />
              </h2>
            </div>
            <div className="lib-head-sub">
              {t("lib.albumsN", { count: groupAlbums(shown).length })} ・ {t("common.songCount", { count: shown.length })} ・ {formatTotal(shownSec)}
            </div>
          </div>
          <div className="lib-head-actions">
            {collectionPlayback}
          </div>
        </header>
      )}

      {source === "genres" && genreKey !== null && (
        <header className="lib-head lib-head-with-playback">
          <button type="button" className="lib-back" onClick={() => setGenreKey(null)} aria-label={t("lib.backToGenres")} title={t("lib.backToGenres")}>
            <BackIcon />
          </button>
          <div
            className={genreHue(genreKey ?? "") === null ? "lib-head-art genre none" : "lib-head-art genre"}
            style={genreHue(genreKey ?? "") === null ? undefined : ({ "--genre-hue": genreHue(genreKey ?? "") } as CSSProperties)}
            aria-hidden="true"
            draggable={!TOUCH && shownIds.length > 0}
            onDragStart={(e) => startTrackDrag(e, shownIds, genreKey || noGenre())}
            title={t("lib.dragToAdd")}
          >
            <NoteIcon />
          </div>
          <div className="lib-head-info">
            <div className="lib-head-kind">{t("sort.genre")}</div>
            <div className="lib-detail-title"><h2 className="lib-head-title">{genreKey || noGenre()}</h2></div>
            <div className="lib-head-sub">
              {t("common.songCount", { count: shown.length })} ・ {formatTotal(shownSec)}
            </div>
          </div>
          <div className="lib-head-actions">
            {collectionPlayback}
          </div>
        </header>
      )}

      {/* ===== 移動先の候補（「移動先を探す」を選んだとき） ===== */}
      {relink && <RelinkPanel key={relink.track.id} title={relink.track.title} result={relink.result} busy={busy}
        onPick={(path) => void relinkTo(path)} onClose={() => setRelink(null)} />}

      {/* ===== ホーム ===== */}
      {gridKind === "home" && !loading && (albums.length > 0 ? (
        <Home
          albums={albums}
          tracks={visible}
          recentIds={recentIds}
          lastHeard={listening.ready ? lastHeard : null}
          season={seasonal && { id: seasonal.season.id, tracks: seasonal.tracks }}
          seasonCurrent={!!seasonal && player.current?.season === seasonal.season.id}
          onToggle={player.toggle}
          onPlaySeason={(index) => {
            if (seasonal) player.requestQueue(toPageQueue(seasonal.tracks, seasonal.season.id), index);
          }}
          onOpenSeason={() => setSource("season")}
          likes={likesCard()}
          artOf={artOf}
          playable={playable}
          coverSeed={coverSeed}
          onOpenAlbum={openAlbumFromHome}
          onPlayAlbum={(key) => {
            const list = visible.filter((t) => `${t.albumArtist}\u0000${t.album}` === key);
            playFirst(list);
          }}
          currentId={playingId}
          playing={isPlaying}
          onPlayTrack={playFrom}
        />
      ) : likesCard())}
      {gridKind === "home" && discovery && (
        <section className="listening-home-card">
          <header>
            <h2>{discovery.title}</h2>
            <button type="button" className="btn" onClick={() => playFirst(discovery.tracks)}><PlayIcon />{t("lib.playAllMixed")}</button>
          </header>
          <p className="listening-note">{t("lib.discoveryBasis")}</p>
          <ul className="reflection-rows">
            {discovery.tracks.slice(0, 5).map((track, index) => (
              <li key={track.id}>
                <span className="reflection-track"><strong>{track.title}</strong><span>{formatArtists(track.artist)}</span></span>
                <button type="button" className="btn" data-dopa="play" aria-label={t("lib.playNamed", { name: track.title })} onClick={() => playFrom(discovery.tracks, index)}><PlayIcon /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ===== 一覧：プレイリストの上の段（いいね・お気に入り）と、作ったプレイリストの見出し。タイルでも表でも同じ ===== */}
      {playlistIndex && pinnedPlaylists.length > 0 && <div className="lib-mark-cards">{pinnedPlaylists.map(playlistTile)}</div>}
      {playlistIndex && (madePlaylists.length > 0 || !playlistSearch) && (
        // 並び順が効くのは、この下だけなので、ページ名の横ではなく、ここに置く
        <div className="lib-pl-made-head">
          <h2 className="lib-pl-made-title">{madePlaylistsLabel()}</h2>
          {madePlaylists.length > 0 && sortControl}
          <button type="button" className="btn lib-pl-create" aria-label={t("now.newPlaylist")} title={t("now.newPlaylist")}
            disabled={busy || loading} onClick={() => setNewPlaylistFor("empty")}>
            <PlusIcon />{t("common.create")}
          </button>
        </div>
      )}

      {/* ===== 一覧：アルバムなどのまとまりの表 ===== */}
      {groupKind !== null && !groupTiles && (!playlistIndex || madePlaylists.length > 0) && (() => {
        const kind = groupKind;
        const model = groupTableModel(kind);
        const order = model.rows.map((r) => r.key);
        return (
          <div className="lib-table-frame" ref={setTableFrame}>
          <GroupTable
            {...model}
            columns={model.columns.filter((c) => groupColumnVisible(c.id, tableWidth))}
            thumbSize={thumbSize[kind]}
            mark={tileMark}
            picking={selecting}
            headInto={colHead}
            headWidth={tableWidth}
            // プレイリストの表には、列見出しを出さない。
            // 並び順は「マイプレイリスト」の見出しの横にあり、値には単位が付いている（「4 曲」「18分」）ので、無くても読める
            showHead={kind !== "playlists"}
            titleSortKey="name"
            sort={groupSort[kind]}
            onSort={(key: GroupSortKey) => {
              const cur = groupSort[kind];
              // 同じ列なら向きを逆に、別の列ならその列のはじめの向きで
              setGroupSortFor(kind, cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: defaultDir(key) });
            }}
            selected={selectedTiles}
            onRowClick={(e, key) => clickGroupRow(e, key, order)}
            onToggle={toggleTile}
            onHold={(at, row) => holdGroup(at, row.key, row.trackIds, row.title)}
            onOpen={kind === "albums" ? setAlbumKey : kind === "artists" ? setArtistKey : kind === "genres" ? setGenreKey : openPlaylist}
            onPlay={(row) => playInOrder(tracksOf(row.trackIds))}
            onMenu={(e, row) => openCardMenu(e, row.trackIds, row.title)}
            swipeActions={(row) => swipeActions(tracksOf(row.trackIds))}
            onDragRow={(e, row) => {
              // 選んだ行をつかんだら、選んだものの曲をまとめて運ぶ
              const ids = selectedTiles.has(row.key) && selectedTiles.size > 1 ? selectedIds : row.trackIds;
              startTrackDrag(e, ids, row.title);
            }}
          />
          </div>
        );
      })()}

      {playlistIndex && groupTiles && madePlaylists.length > 0 && (
        <div className="lib-albums" style={tileStyle}>{madePlaylists.map(playlistTile)}</div>
      )}

      {/* ===== 一覧：アーティストのタイル ===== */}
      {gridKind === "artists" && groupTiles && (
        <div className="lib-albums" style={tileStyle}>
          {sortedArtists.map((a) => {
            const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
            return (
              <div key={a.name} data-tile-key={a.name} className={selectedTiles.has(a.name) ? "lib-album selected" : "lib-album"}
                onClickCapture={(e) => selectTile(e, a.name)} onContextMenu={(e) => (TOUCH ? e.preventDefault() : openCardMenu(e, a.trackIds, a.name))}
        onPointerDown={(e) => holdCard(e, a.name, a.trackIds, a.name)}>
                <div
                  className="lib-album-art"
                  draggable={!TOUCH}
                  onDragStart={(e) => startTrackDrag(e, a.trackIds, a.name)}
                >
                  <button
                    type="button"
                    className="lib-album-cover round"
                    aria-label={t("lib.open", { name: a.name })}
                    onClick={() => setArtistKey(a.name)}
                  >
                    {art ? <img src={art} alt="" loading="lazy" /> : <span className="lib-initial">{[...a.name][0]}</span>}
                  </button>
                  {tileMark(a.name)}
                  {cardActions(a.trackIds, a.name)}
                </div>
                <button type="button" className="lib-album-text center" tabIndex={-1} title={t("lib.artistTileTitle", { name: a.name, albums: a.albumCount, count: a.trackIds.length })} onClick={() => setArtistKey(a.name)}>
                  <MarqueeLabel text={a.name} className="lib-album-title" />
                  <span className="lib-album-sub">
                    {t("lib.artistTileSub", { albums: a.albumCount, count: a.trackIds.length })}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ===== 一覧：ジャンルのタイル（ジャケットを 4 枚並べる） ===== */}
      {gridKind === "genres" && groupTiles && (
        <div className="lib-albums" style={tileStyle}>
          {sortedGenres.map((g) => {
            const arts = g.coverTrackIds.map((id) => artOf(id, true)).filter((a): a is string => a !== null);
            const hue = genreHue(g.genre);
            return (
              <div key={g.genre} data-tile-key={g.genre} className={selectedTiles.has(g.genre) ? "lib-album selected" : "lib-album"}
                onClickCapture={(e) => selectTile(e, g.genre)} onContextMenu={(e) => (TOUCH ? e.preventDefault() : openCardMenu(e, g.trackIds, g.genre || noGenre()))}
        onPointerDown={(e) => holdCard(e, g.genre, g.trackIds, g.genre || noGenre())}>
                <div
                  className="lib-album-art"
                  draggable={!TOUCH}
                  onDragStart={(e) => startTrackDrag(e, visible.filter((t) => inGenre(t.genre, g.genre)).map((t) => t.id), g.genre || noGenre())}
                >
                  {/* ジャンルの色のカード。名前を大きく、そのジャンルのジャケットを 1 枚だけ斜めに差し込む（ジャンルごとの色は genreStyle.ts） */}
                  <button
                    type="button"
                    className={hue === null ? "lib-album-cover genre-tile none" : "lib-album-cover genre-tile"}
                    style={hue === null ? undefined : ({ "--genre-hue": hue } as CSSProperties)}
                    aria-label={t("lib.open", { name: g.genre || noGenre() })}
                    onClick={() => setGenreKey(g.genre)}
                  >
                    <span className="genre-name">{g.genre || noGenre()}</span>
                    <span className="genre-count">{t("common.songCount", { count: g.trackIds.length })}</span>
                    {arts[0] && <img className="genre-art" src={arts[0]} alt="" loading="lazy" />}
                  </button>
                  {tileMark(g.genre)}
                  {cardActions(g.trackIds, g.genre || noGenre())}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===== 一覧：ジャケットの並び、または曲の表 ===== */}
      {playlistIndex || gridKind === "home" || gridKind === "artists" || gridKind === "genres" || (gridKind === "albums" && !groupTiles) ? null : showGrid ? (
        <div className="lib-albums" style={tileStyle}>
          {sortedAlbums.map((a) => {
            const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
            // ジャケットが何種類もあるアルバムは、数枚を選んで重ねる（表の 1 枚が先頭）
            const kinds = a.coverTrackIds.length;
            const stack = albumStackOf(a, coverSeed, artOf);
            return (
              <div key={a.key} data-tile-key={a.key} className={selectedTiles.has(a.key) ? "lib-album selected" : "lib-album"}
                onClickCapture={(e) => selectTile(e, a.key)} onContextMenu={(e) => (TOUCH ? e.preventDefault() : openCardMenu(e, a.trackIds, a.title))}
        onPointerDown={(e) => holdCard(e, a.key, a.trackIds, a.title)}>
                {/* ジャケット（押すとアルバムを開く）と、その上に重ねる再生ボタン */}
                <div
                  className="lib-album-art"
                  draggable={!TOUCH}
                  onDragStart={(e) => startTrackDrag(e, visible.filter((t) => `${t.albumArtist}\u0000${t.album}` === a.key).map((t) => t.id), a.title)}
                >
                  <button
                    type="button"
                    className={stack.length > 1 ? "lib-album-cover stack" : "lib-album-cover"}
                    aria-label={stack.length > 1 ? t("lib.openStack", { name: a.title, kinds }) : t("lib.open", { name: a.title })}
                    onClick={() => setAlbumKey(a.key)}
                  >
                    {stack.length > 1 ? <CoverStack stack={stack} seed={coverSeed} salt={a.key} /> : art ? <img src={art} alt="" loading="lazy" /> : <NoteIcon />}
                  </button>
                  {tileMark(a.key)}
                  {cardActions(a.trackIds, a.title)}
                </div>
                {/* 名前の部分も押せるようにする（キーボードではジャケットのボタンで足りるので、移動先からは外す） */}
                <button type="button" className="lib-album-text" tabIndex={-1} title={`${a.title} — ${formatArtists(a.artist)}`} onClick={() => setAlbumKey(a.key)}>
                  <MarqueeLabel text={a.title} className="lib-album-title" />
                  <span className="lib-album-sub">
                    {formatArtists(a.artist)} ・ {t("common.songCount", { count: a.trackIds.length })}
                    {a.trackIds.some((id) => unsentIds.has(id)) && (
                      <span className="lib-unsent">{t("lib.unsentCount", { count: a.trackIds.filter((id) => unsentIds.has(id)).length })}</span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      ) : songTiles ? (
        shown.length > 0 && (
          // 「曲」のタイル表示。操作は表と同じ：クリックで選ぶ、ダブルクリック・Enter で再生、右クリックでメニュー、ドラッグでプレイリストへ
          <div className="lib-albums lib-song-tiles" style={tileStyle}>
            {shown.slice(0, rowLimit).map((t, i) => {
              const playing = player.current?.id === t.id;
              const isSelected = selected.has(t.id);
              const marked = selecting || (isSelected && selected.size > 1); // 選択の印は、パソコンでは 2 曲以上を選んでいるときだけ出す
              const art = artOf(t.id, t.hasCover);
              return (
                <div
                  key={t.id}
                  data-tile-key={t.id}
                  data-id={t.id}
                  aria-current={playing || undefined}
                  tabIndex={0}
                  draggable={!TOUCH}
                  className={["lib-album", "lib-song-tile", playing && "playing", isSelected && "selected", !playable(t) && "missing", flashId === t.id && "flash"]
                    .filter(Boolean)
                    .join(" ")}
                  onDragStart={(e) => {
                    const ids = isSelected ? selectedIds : [t.id];
                    setDragIds(ids);
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids));
                    if (ids.length === 1) e.dataTransfer.setData(TRACKS_LABEL_MIME, t.title);
                  }}
                  onDragEnd={endDrag}
                  onPointerDown={(e) => holdRow(e, t.id)}
                  onClick={(e) => tapRow(e, t.id, i)}
                  onDoubleClick={(e) => {
                    if (!TOUCH && !e.metaKey && !e.ctrlKey && !e.shiftKey) playFrom(shown, i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") playFrom(shown, i);
                  }}
                  onContextMenu={(e) => (TOUCH ? e.preventDefault() : openMenu(e, t.id))}
                >
                  <div className="lib-album-art">
                    <div className="lib-album-cover">{art ? <img src={art} alt="" loading="lazy" draggable={false} /> : <NoteIcon />}</div>
                    {playing && (
                      <span className="lib-song-current-mark">
                        <EqIcon playing={player.isPlaying} />
                      </span>
                    )}
                    {marked && <SelectionMark on={isSelected} />}
                    {MARK_CHOICES.some((mark) => marks[mark].has(t.id)) && (
                      <span className="tile-marks" aria-hidden="true">
                        {MARK_CHOICES.map((mark) => {
                          const Icon = MARK_ICONS[mark];
                          return marks[mark].has(t.id) ? <Icon key={mark} filled className={`mark-${mark}-icon`} /> : null;
                        })}
                      </span>
                    )}
                    <div className="lib-card-actions">
                      <button type="button" className="lib-album-play" data-dopa="play" aria-label={t.title && tr("lib.playNamed", { name: t.title })} title={tr("player.play")}
                        onClick={(e) => playButton(e, t.id, i)}>
                        {playing && player.isPlaying ? <PauseIcon /> : <PlayIcon />}
                      </button>
                    </div>
                  </div>
                  <div className="lib-album-text">
                    <MarqueeLabel text={t.title} className="lib-album-title" />
                    <MarqueeLabel text={formatArtists(t.artist)} className="lib-album-sub" />
                  </div>
                </div>
              );
            })}
            {/* まだ描いていないタイルがあるときの目印（見えてきたら続きを描く） */}
            {rowLimit < shown.length && <div ref={setMoreEl} className="lib-more" aria-hidden="true" />}
          </div>
        )
      ) : (
        shown.length > 0 && (
          // 枠（.lib-table-frame）が表の実際の幅を測る。狭いときは補助の列から順に省き、曲名の幅を先に確保する
          <div className="lib-table-frame" ref={setTableFrame}>
          {/* key：出す列が変わったら表を作り直す。Safari は、列を減らしても幅を計算し直さず、表が画面からはみ出す */}
          <table key={[...Object.values(cols), gripShown].join()} ref={trackHeadClip} className="lib-table lib-track-table" style={trackTableStyle}>
            {browseTitle && colHead
              // 一覧のページ：列見出しは、スクロールする本文の外に、同じ幅の枠で描く（列の幅がそろう）
              ? createPortal(
                <div className="lib-table-frame lib-table-head" style={{ width: tableWidth }}>
                  <table className="lib-table lib-track-table" style={trackTableStyle}>
                    {trackHead()}
                  </table>
                </div>,
                colHead,
              )
              : trackHead()}
            <tbody>
              {shown.slice(0, rowLimit).map((t, i) => {
                const playing = player.current?.id === t.id;
                const isSelected = selected.has(t.id);
                const marked = selecting || (isSelected && selected.size > 1); // 選択の印は、パソコンでは 2 曲以上を選んでいるときだけ出す
                return (
                  <Fragment key={t.id}>
                  {/* アーティストのページ：ここから先は、その人が作曲した曲 */}
                  {i === composedFrom && (
                    <tr className="lib-section-row">
                      <td colSpan={2 + [cols.num, cols.artist, album === null && cols.album, cols.genre, cols.stars, cols.time, showDownloadColumn].filter(Boolean).length}>{tr("lib.composedSection")}</td>
                    </tr>
                  )}
                  <tr
                    key={t.id}
                    data-id={t.id}
                    aria-current={playing || undefined}
                    tabIndex={0}
                    draggable={draggable}
                    data-reorder-id={orderable ? t.id : undefined}
                    {...(gripShown ? reorder.rowProps(i) : undefined)}
                    className={[
                      playing && "playing",
                      menu?.id === t.id && "menu-open",
                      !playable(t) && "missing",
                      flashId === t.id && "flash",
                      dragIds.includes(t.id) && "dragging",
                      isSelected && "selected",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onDragStart={(e) => {
                      // 選んだ曲をつかんだら、選んだ曲をまとめて動かす
                      const ids = isSelected ? selectedIds : [t.id];
                      setDragIds(ids);
                      e.dataTransfer.effectAllowed = "copyMove";
                      // サイドバーのプレイリストに落とすと追加できるよう、曲の ID も運ぶ
                      e.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids));
                      if (ids.length === 1) e.dataTransfer.setData(TRACKS_LABEL_MIME, t.title); // 何も無いところに落とすと、曲名のプレイリストができる
                      reorderTracks(e.currentTarget, ids, e);
                    }}
                    onDragEnd={endDrag}
                    data-row-swipe={TOUCH && !selecting ? "" : undefined}
                    onPointerDown={(e) => {
                      holdRow(e, t.id);
                      if (TOUCH && !selecting) rowSwipe.start(e, swipeActions([t]));
                    }}
                    onClick={(e) => tapRow(e, t.id, i)}
                    onDoubleClick={(e) => {
                      if (!TOUCH && !e.metaKey && !e.ctrlKey && !e.shiftKey) playFrom(shown, i);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) playFrom(shown, i);
                    }}
                    onContextMenu={(e) => (TOUCH ? e.preventDefault() : openMenu(e, t.id))}
                  >
                    {cols.num && <td className="c-num">
                      {marked ? <SelectionMark on={isSelected} />
                        : playing ? <EqIcon playing={player.isPlaying} className="lib-eq" /> : <span className="num">{i + 1}</span>}
                    </td>}
                    <td className="c-title">
                      <div className="title-cell">
                        {/* 小さなジャケット。無い曲・端末の曲は ♪ の枠で、高さと操作をそろえる。
                            ホバーで ▶ が重なり、押すと再生（再生中の曲なら一時停止）。どの一覧でも同じ場所・同じ操作にする */}
                        {rowArt && (
                        <button type="button" className="row-art" disabled={!playable(t)}
                          data-dopa={playing && player.isPlaying ? "pause" : "play"} aria-label={`${tr(playing && player.isPlaying ? "player.pause" : "player.play")} ${t.title}`}
                          onClick={(e) => playButton(e, t.id, i)} onDoubleClick={(e) => e.stopPropagation()}>
                          {artOf(t.id, t.hasCover) ? <img src={coverAt(artOf(t.id, t.hasCover) ?? "", 160)} alt="" loading="lazy" /> : <NoteIcon />}
                          {playing && player.isPlaying ? <PauseIcon className="art-play" /> : <PlayIcon className="art-play" />}
                        </button>
                        )}
                        <div className="title-body">
                          <div className="title-line">
                            {/* 切れている文字は、乗せたセルだけ横に流して読めるようにする（表では、いつも流すと探すのをじゃまするため） */}
                            {/* 番号の列が無い幅では、選択の印は曲名の左に出す */}
                            {marked && !cols.num && <SelectionMark on={isSelected} />}
                            <MarqueeLabel text={t.title} className="title-text" title={t.title} />
                            {playing && (!cols.num || marked) && <EqIcon playing={player.isPlaying} className="lib-eq" />}
                            {canMark && byId.has(t.id) && <TrackMarks trackId={t.id} className="row-marks" onNotice={setNotice} />}
                            {unsentIds.has(t.id) && (
                              <span className="lib-unsent" title={tr("lib.unsentTitle")}>
                                {tr("lib.unsentBadge")}
                              </span>
                            )}
                          </div>
                          {/* 狭い幅では、アーティストを曲名の下にまとめて出す */}
                          <MarqueeLabel text={formatArtists(t.artist)} className="title-sub" />
                        </div>
                      </div>
                    </td>
                    {cols.artist && <td className="c-artist"><MarqueeLabel text={formatArtists(t.artist)} className="cell-marquee" title={formatArtists(t.artist)} /></td>}
                    {album === null && cols.album && <td className="c-album"><MarqueeLabel text={t.album} className="cell-marquee" title={t.album} /></td>}
                    {cols.genre && <td className="c-genre"><MarqueeLabel text={formatGenres(t.genre)} className="cell-marquee" title={formatGenres(t.genre)} /></td>}
                    {cols.stars && <td className="c-stars"><StarsView count={stars.get(t.id) ?? 0} /></td>}
                    {cols.time && <td className="c-time">{formatTime(t.durationSec)}</td>}
                    <td className="c-more">
                      <button
                        type="button"
                        className="row-more"
                        aria-label={tr("lib.trackActions", { name: t.title })}
                        title={tr("lib.colActions")}
                        onClick={(e) => openMenu(e, t.id)}
                      >
                        <MoreIcon />
                      </button>
                    </td>
                    {showDownloadColumn && <td className="c-download">{trackDownload(t)}</td>}
                    {gripShown && <td className="c-grip"><QueueGrip id={i} title={t.title} sort={reorder} /></td>}
                  </tr>
                  </Fragment>
                );
              })}
              {/* まだ描いていない行があるときの目印（見えてきたら続きを描く） */}
              {rowLimit < shown.length && (
                <tr ref={setMoreEl} className="lib-more" aria-hidden="true">
                  {/* 列の数とちょうど同じにする（多いと見えない列ができて、余った幅をその列が取ってしまう）。曲名と「…」の 2 列はいつもある */}
                  <td colSpan={2 + [cols.num, cols.artist, album === null && cols.album, cols.genre, cols.stars, cols.time, showDownloadColumn, gripShown].filter(Boolean).length} />
                </tr>
              )}
            </tbody>
          </table>
          </div>
        )
      )}

      {/* 一覧が空のとき */}

      {noServerAndNothing && serverError && (
        <ServerUnreachable baseUrl={baseUrl} error={serverError} busy={loading} onRetry={reload} onOpenSettings={onOpenSettings} />
      )}

      {/* 読み込みに失敗したときは「空」と誤解させないよう、出さない */}
      {/* 検索ページで、まだ何も入れていないとき：最近の検索と、ジャンルから探す */}
      {searchStart && (
        <div className="lib-search-start">
          {recents.length > 0 && (
            <section className="lib-recents" aria-label={t("lib.recentSearches")}>
              <div className="lib-search-start-head">
                <h3>{t("lib.recentSearches")}</h3>
                <button type="button" className="link" onClick={() => rememberRecents([])}>{t("lib.clearRecentSearches")}</button>
              </div>
              <ul>
                {recents.map((term) => (
                  <li key={term}>
                    <button type="button" className="lib-recent-pick" onClick={() => { setQuery(term); setSettledQuery(term); }}>
                      <HistoryIcon />
                      <span>{term}</span>
                    </button>
                    <button type="button" className="lib-recent-remove" data-dopa="remove" aria-label={t("lib.removeRecentSearch", { term })} title={t("lib.removeRecentSearch", { term })}
                      onClick={() => rememberRecents(recents.filter((q) => q !== term))}>
                      <CloseIcon />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {startGenres.length > 0 && (
            <section aria-label={t("lib.browseGenres")}>
              <div className="lib-search-start-head"><h3>{t("lib.browseGenres")}</h3></div>
              <div className="lib-genre-cards">
                {startGenres.map((g) => {
                  const hue = genreHue(g.genre);
                  const art = g.coverTrackIds.map((id) => artOf(id, true)).find((a): a is string => a !== null);
                  return (
                    <button key={g.genre} type="button" className={hue === null ? "lib-album-cover genre-tile none" : "lib-album-cover genre-tile"}
                      style={hue === null ? undefined : ({ "--genre-hue": hue } as CSSProperties)}
                      aria-label={t("lib.open", { name: g.genre })} onClick={() => onView("genres", { detail: { genre: g.genre } })}>
                      <span className="genre-name">{g.genre}</span>
                      <span className="genre-count">{t("common.songCount", { count: g.trackIds.length })}</span>
                      {art && <img className="genre-art" src={art} alt="" loading="lazy" />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {recents.length === 0 && startGenres.length === 0 && (
            <div className="empty">
              <div className="empty-icon"><SearchIcon /></div>
              <h2>{t("lib.searchPlaceholder")}</h2>
            </div>
          )}
        </div>
      )}
      {!searchStart && !loading && (!error || (playlistIndex && !noServerAndNothing) || (deviceOnly && !deviceError)) && (showGrid ? gridCount === 0 : shown.length === 0) && (
        <div className="empty">
          <div className="empty-icon">{search ? <SearchIcon /> : <NoteIcon />}</div>
          <h2>{emptyLibrary.title}</h2>
          {emptyLibrary.body && <p>{emptyLibrary.body}</p>}
          {dislikeOnly || starMin ? <button type="button" className="btn" onClick={() => { setDislikeFilter(false); setStarFilter(0); }}>{t("lib.clearFilter")}</button>
            : noAlbumArtistMatches ? <button type="button" className="btn" onClick={toggleAlbumArtists}>{t("lib.clearFilter")}</button>
            : deviceOnly && <button type="button" className="btn" onClick={() => setLibraryScope("all")}>{t("lib.showAllBtn")}</button>}
          {/* 開いていたプレイリストが無いとき（ほかの端末で消したなど）は、プレイリストの一覧へ */}
          {!playlist && source.startsWith("pl:") && (
            <button type="button" className="btn" onClick={() => setSource("playlists", { replace: true })}>{t("lib.toPlaylistList")}</button>
          )}
          {!dislikeOnly && !starMin && !noAlbumArtistMatches && !playlistIndex && !seasonPage && !search && !searchPage && !playlist && !source.startsWith("pl:") && !deviceOnly && baseUrl && (
            <button type="button" className="btn primary" onClick={onOpenQiDrive}>
              {t("lib.openQiDrive")}
            </button>
          )}
          {!dislikeOnly && !starMin && !noAlbumArtistMatches && !playlistIndex && !seasonPage && !search && !searchPage && !playlist && !deviceOnly && !baseUrl && !demo && (
            <button type="button" className="btn primary" onClick={onOpenDeviceSync}>{t("lib.importDeviceAudio")}</button>
          )}
        </div>
      )}
      {loading && tracks.length === 0 && <div className="lib-loading">{t("lib.loading")}</div>}

      {/* 件数と合計時間（一覧のページは、下端のステータスバーに出すので、ここには出さない） */}
      {!browseTitle && gridKind !== "home" && (showGrid ? gridCount > 0 : shown.length > 0) && (
        <div className="lib-foot">
          {gridKind === "albums"
            ? t("lib.albumsN", { count: albums.length })
            : gridKind === "artists"
              ? t("lib.artistsN", { count: artists.length })
              : gridKind === "genres"
                ? t("lib.genresN", { count: genres.length })
                : `${t("common.songCount", { count: shown.length })} ・ ${formatTotal(shownSec)}`}
          {/* 読み込み中は、全体の何曲まで読めたかを出す */}
          {loading && t("lib.loadingSuffix")}
        </div>
      )}

      {/* 選んだ曲をまとめて操作する帯（一覧の下端に、スクロールしても見えるように置く）。
          1 曲を選んだだけ（クリックしただけ）のときは出さない。1 曲の操作は行の「…」メニューでできる */}
      {/* 並びは「左：×と件数」「右：操作」。
          操作は、キュー・プレイリスト・ダウンロード・評価 だけを見せる（スマホでは同じ幅で 1 列に並べる）。
          消す系の操作（プレイリストから外す・ダウンロードを削除）は「…」にしまう（足す操作と並べると押し間違えるため） */}
      {(selecting || (groupKind !== null && selectedTiles.size > (groupTiles ? 0 : 1)) || (selectedIds.length > 1 && !showGrid)) && (() => {
        const toDownload = selectedIds.filter((id) => downloadSources.has(id)).length;
        const downloaded = selectedIds.filter((id) => downloadedIds.get(id)?.length).length;
        const moreEntries: MenuEntry[] = [];
        if (showDownloadColumn && downloaded > 0) {
          moreEntries.push({ kind: "item", label: t("lib.deleteDownloadsMenu", { count: downloaded }), dopa: "remove", disabled: !!offlineWork,
            onSelect: () => { const ids = selectedIds; clearSelection(); void dropOffline(ids); } });
        }
        if (supportsDownloads) {
          const unsent = selectedIds.filter((id) => unsentIds.has(id));
          const onDevice = selectedIds.filter((id) => byId.get(id)?.device);
          if (unsent.length > 0) {
            moreEntries.push({ kind: "item", label: t("lib.uploadN", { count: unsent.length }), disabled: unsent.every((id) => uploading.has(id)),
              onSelect: () => { clearSelection(); void uploadTracks(unsent); } });
          }
          if (onDevice.length > 0) {
            moreEntries.push({ kind: "item", label: t("lib.removeLocalN", { count: onDevice.length }), danger: true, dopa: "remove",
              onSelect: () => { clearSelection(); askRemoveFromDevice(onDevice); } });
          }
        }
        if (playlist?.writable) {
          moreEntries.push({ kind: "item", label: t("lib.removeFromPlaylist"), danger: true, dopa: "remove", disabled: busy, onSelect: removeSelectedFromPlaylist });
        }
        // プレイリストのページで選んだときは、まとめて削除できる（最初からあるマイブーム・マイベストは消せないので、数えない）
        if (groupKind === "playlists") {
          const deletable = playlists.filter((p) => selectedTiles.has(p.id) && p.scope !== "personal");
          if (deletable.length > 0) {
            moreEntries.push({ kind: "item", label: t("lib.deletePlaylistsMenu", { count: deletable.length }), danger: true, dopa: "remove", disabled: busy,
              onSelect: () => setConfirmDeleteMany(deletable) });
          }
        }
        // ボタンの上にメニューを開く（帯は画面の下にあるため）
        const openAbove = (kind: "queue" | "rate" | "more") => (e: MouseEvent<HTMLButtonElement>) => {
          const r = e.currentTarget.getBoundingClientRect();
          setSelMenu((cur) => (cur?.kind === kind ? null : { kind, x: r.left, y: r.top - 6 }));
        };
        const selectedCount = groupKind !== null ? selectedTiles.size : selectedIds.length;
        const bar = (
          <div className="selbar" role="toolbar" aria-label={t("lib.selectionToolbar")}>
            <button type="button" className="selbar-clear" onClick={clearSelection} aria-label={t("lib.clearSelection")} title={t("lib.clearSelectionHint")}>
              <CloseIcon />
            </button>
            {/* スマホは幅が狭いので、選んだ印と同じ色の数字だけにする */}
            <span className="selbar-count" role="img" title={t("common.songCount", { count: selectedIds.length })}
              aria-label={groupKind !== null ? selectedTilesLabel(groupKind, selectedCount) : t("select.songs", { count: selectedCount })}>
              {tabSlot ? selectedCount : t("select.count", { count: selectedCount })}
            </span>
            <div className="selbar-actions">
              <button type="button" className="selbar-btn" aria-haspopup="menu" aria-expanded={selMenu?.kind === "queue"} disabled={!selectedIds.length} onClick={openAbove("queue")}>
                <QueueIcon /><span>{t("lib.queueShort")}</span>
              </button>
              <button
                type="button"
                className="selbar-btn"
                disabled={busy || !selectedIds.length}
                title={t("now.addToPlaylist")}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPicker((cur) => (cur ? null : { x: r.left, y: r.top - 6, ids: selectedIds, anchor: true }));
                }}
              >
                <PlaylistIcon />
                <span>{t("nav.playlists")}</span>
              </button>
              {showDownloadColumn && (
                <button
                  type="button"
                  className="selbar-btn"
                  disabled={savingNow(selectedIds) || toDownload === 0}
                  title={toDownload === 0 ? t("lib.allOnDevice") : t("lib.downloadRemaining", { count: toDownload })}
                  onClick={() => { const ids = selectedIds; clearSelection(); void saveOffline(ids); }}
                >
                  <DownloadedIcon />
                  <span>{t("lib.download")}</span>
                </button>
              )}
              {canMark && (
                <button type="button" className="selbar-btn" aria-haspopup="menu" aria-expanded={selMenu?.kind === "rate"} disabled={busy || !selectedIds.length} onClick={openAbove("rate")}>
                  <ThumbsUpIcon /><span>{t("mark.rate")}</span>
                </button>
              )}
            </div>
            {moreEntries.length > 0 && (
              <button type="button" className="selbar-btn selbar-more" aria-haspopup="menu" aria-expanded={selMenu?.kind === "more"}
                aria-label={t("lib.moreActions")} title={t("lib.moreActions")} onClick={openAbove("more")}>
                <MoreIcon />
              </button>
            )}
            {selMenu && (
              <TrackMenu
                x={selMenu.x}
                y={selMenu.y}
                above
                anchor
                onClose={() => setSelMenu(null)}
                entries={selMenu.kind === "queue" ? [
                  { kind: "item", label: t("queueChoice.next"), onSelect: () => queueSelected(true) },
                  { kind: "item", label: t("lib.queueAppend"), onSelect: () => queueSelected(false) },
                ] : selMenu.kind === "rate" ? MARK_CHOICES.map((mark) => ({
                  kind: "item", label: t(MARK_LABELS[mark].off), dopa: mark,
                  onSelect: () => void setMark(mark, selectedIds).then((result) => setNotice(result.message, result.playlistId), (error) => setNotice(t("lib.changeFailed", { error: describeError(String(error)) }))),
                })) : moreEntries}
              />
            )}
          </div>
        );
        // スマホは、下のタブと同じ場所・同じ高さで入れ替える（一覧を隠さず、画面も動かない）
        return tabSlot ? visiblePage && createPortal(bar, tabSlot) : bar;
      })()}
      {picker && (
        <TrackMenu
          x={picker.x}
          y={picker.y}
          above={picker.anchor}
          anchor={picker.anchor}
          cascade={!picker.anchor}
          onClose={() => setPicker(null)}
          entries={[
            { kind: "heading", label: t("lib.addSelectedTo", { count: picker.ids.length }) },
            {
              kind: "item",
              label: t("now.newPlaylistMenu"),
              disabled: busy || loading,
              onSelect: () => setNewPlaylistFor({ ids: picker.ids, label: t("common.songCount", { count: picker.ids.length }) }),
            },
            ...playlists
              .filter((p) => p.id !== playlist?.id && !isPersonalList(p.id))
              .map((p): MenuEntry => {
                const already = picker.ids.every((id) => p.track_ids.includes(id));
                return {
                  kind: "item",
                  label: already ? t("now.alreadyAdded", { name: p.name })
                    : p.scope === "server" && picker.ids.some((id) => unsentIds.has(id)) ? t("now.uploadAndAdd", { name: p.name }) : p.name,
                  disabled: busy || !p.writable || already,
                  onSelect: () => {
                    const { x, y, ids } = picker;
                    void addManyTo(p, ids).then((count) => {
                      // D.P.G.K.モード：入ったプレイリストの行へ、曲が飛んでいく。スマホは行が見えていないので、ライブラリのタブへ
                      const row = document.querySelector('.tabbar [data-tab="library"]') ?? document.querySelector(`.side [data-playlist-id="${CSS.escape(p.id)}"]`);
                      if (count) burstDopaGlitter({ kind: "add", x, y, row, label: labelOf(tracksOf(ids)), count });
                    });
                    clearSelection();
                  },
                };
              }),
          ]}
        />
      )}

      {newPlaylistFor && (
        <NewPlaylistDialog tracks={newPlaylistFor === "empty" ? undefined : newPlaylistFor} notify={setNotice} onClose={() => setNewPlaylistFor(null)}
          // 空のまま作ったら、サイドバーから作ったときと同じく、そのプレイリストを開く
          onCreated={newPlaylistFor === "empty" ? openPlaylist : clearSelection} />
      )}

      {/* 一覧の下端のステータスバー：件数と、表／タイル・タイルの大きさ。スクロールする本文の外（下）に描く */}
      {visiblePage && browseTitle && footSlot && !(searchPage && !search) && createPortal(
        <LibraryStatusBar
          count={(groupKind === "albums" ? t("lib.albumsN", { count: sortedAlbums.length })
            : groupKind === "artists" ? t("lib.artistsN", { count: sortedArtists.length })
            : groupKind === "genres" ? t("lib.genresN", { count: sortedGenres.length })
            : groupKind === "playlists" ? t("lib.playlistsN", { count: sortedPlaylists.length })
            : `${t("common.songCount", { count: shown.length })} ・ ${formatTotal(shownSec)}`) + (loading ? t("lib.loadingSuffix") : "")}
          mode={viewKind === null ? null : viewMode[viewKind]}
          onMode={(mode) => {
            if (viewKind === null) return;
            setViewMode((cur) => ({ ...cur, [viewKind]: mode }));
            writePref(viewKind === "songs" ? "songsView" : `mode.${viewKind}`, mode);
          }}
          size={zoom?.size ?? null}
          min={zoom?.min ?? TILE_MIN}
          max={zoom?.max ?? TILE_MAX}
          onSize={(size) => zoom?.set(size)}
          label={zoom?.label ?? ""}
        />,
        footSlot,
      )}

      {/* スマートダウンロード（F26）。設定でオンのときだけ働く */}
      {supportsDownloads && baseUrl && (
        <SmartDownloader
          enabled={downloadPrefs.smart}
          online={online}
          baseUrl={baseUrl}
          quality={downloadPrefs.quality}
          capBytes={downloadPrefs.smartCapGb * 1e9}
          entries={smartEntries}
          serverIdOf={(trackId) => byId.get(trackId)?.server?.id ?? null}
          lastListenAt={(serverId) => {
            const track = trackById.get(byId.get(serverId)?.track.id ?? "");
            return track ? lastHeard.get(trackKey(track)) : undefined;
          }}
          protectedTrackIds={() => playlists.filter((p) => p.scope === "personal").flatMap((p) => p.track_ids)}
          busy={() => offlineLock.current}
          onChanged={refreshOffline}
        />
      )}

      {/* 操作の結果（少しすると消える） */}
      {notice && (
        <NoticeToast notice={notice} openId={playlist?.id ?? null} onOpen={(id) => {
          setNotice(null);
          openPlaylist(id);
        }} />
      )}
      {/* 棚から外したあとの通知。押すと元に戻す */}
      {undo && !notice && (
        <div className="toast" role="status">
          {undo.text}
          <button type="button" className="link" onClick={undo.run}>{t("season.undo")}</button>
        </div>
      )}
      {seasonTrack && (
        <SeasonPicker track={seasonTrack} pins={seasonPins} onToggle={(season, on) => toggleSeason(seasonTrack, season as SeasonId, on)} onClose={() => setSeasonTrack(null)} />
      )}

      {/* 一括ダウンロードの進み具合（画面右下。^ / ⌄ で曲の一覧を開閉） */}
      {batch && (
        <DownloadPanel
          batch={batch}
          open={batchOpen}
          onToggle={() => setBatchOpen((v) => !v)}
          onCancel={() => void cancelOffline()}
          onClose={() => setBatch(null)}
        />
      )}

      {menu && menuTrack && <TrackMenu x={menu.x} y={menu.y} pressed={menu.pressed} entries={menuEntries(menuTrack)} onClose={closeMenu} />}
      {active && editing && playlist?.id === editing.id && (
        <PlaylistEditor
          name={editing.name}
          trackIds={editing.track_ids}
          tracks={tracks}
          art={(track) => {
            const src = artOf(track.id, track.hasCover);
            return src ? coverAt(src, 160) : null;
          }}
          onSave={(ids) => {
            // 開いているあいだにほかの所で足された曲は、消さずに残す（今の中身と比べる）
            const latest = playlists.find((p) => p.id === editing.id) ?? editing;
            return saveTracks(latest, keepAddedElsewhere(editing.track_ids, latest.track_ids, ids), t("pledit.saved", { name: editing.name }));
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmDelete && playlist && (
        <ConfirmDialog
          title={t("sidebar.deleteConfirm", { name: playlist.name })}
          message={t("sidebar.deleteConfirmMessage")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => void deleteCurrent()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      {confirmDeleteMany && (
        <ConfirmDialog
          title={confirmDeleteMany.length === 1 ? t("sidebar.deleteConfirm", { name: confirmDeleteMany[0].name }) : t("lib.confirmDeleteMany", { count: confirmDeleteMany.length })}
          message={t("sidebar.deleteConfirmMessage")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => void deleteMany(confirmDeleteMany)}
          onCancel={() => setConfirmDeleteMany(null)}
        />
      )}
      {confirmRemove && (
        <ConfirmDialog
          title={t("lib.confirmRemoveTitle", { title: confirmRemove.title })}
          message={t("lib.confirmRemoveMsg")}
          confirmLabel={t("lib.remove")}
          dopa="remove"
          onConfirm={() => {
            const id = confirmRemove.id;
            setConfirmRemove(null);
            void removeFromLibrary(id);
          }}
          onCancel={() => setConfirmRemove(null)}
        />
      )}
      {active && confirmRemoveLocal && (
        <ConfirmDialog
          title={t("lib.confirmRemoveLocalTitle", { count: confirmRemoveLocal.length })}
          message={t("lib.confirmRemoveLocalMsg")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => {
            const ids = confirmRemoveLocal;
            setConfirmRemoveLocal(null);
            void removeFromDevice(ids);
          }}
          onCancel={() => setConfirmRemoveLocal(null)}
        />
      )}
      {active && confirmDropOffline && (
        <ConfirmDialog
          title={t("lib.confirmDropDlTitle", { count: confirmDropOffline.length })}
          message={t("lib.confirmDropDlMsg")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => {
            const ids = confirmDropOffline;
            setConfirmDropOffline(null);
            void dropOffline(ids);
          }}
          onCancel={() => {
            setConfirmDropOffline(null);
            bulkOfflineButton.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {starMenu && (
        <TrackMenu
          x={starMenu.x}
          y={starMenu.y}
          anchor
          onClose={() => setStarMenu(null)}
          // 選んでいる項目をもう一度選ぶと、絞り込みを解除する
          entries={STAR_FILTERS.map((min): MenuEntry => ({ kind: "item", label: starFilterLabel(min), checked: starFilter === min,
            onSelect: () => setStarFilter(starFilter === min ? 0 : min) }))}
        />
      )}
      {sortMenu && (
        <TrackMenu
          x={sortMenu.x}
          y={sortMenu.y}
          anchor
          onClose={() => setSortMenu(null)}
          entries={sortModel ? [
            { kind: "heading", label: t("lib.sortHeading") },
            ...sortModel.keys.map((o): MenuEntry => ({ kind: "item", label: o.label, checked: o.checked, onSelect: o.pick })),
            ...(sortModel.dirs.length ? [{ kind: "divider" } as MenuEntry] : []),
            ...sortModel.dirs.map((o): MenuEntry => ({ kind: "item", label: o.label, checked: o.checked, onSelect: o.pick })),
          ] : []}
        />
      )}
      {playlistMenu && playlist && (
        <TrackMenu
          x={playlistMenu.x}
          y={playlistMenu.y}
          anchor
          onClose={() => setPlaylistMenu(null)}
          entries={playlistMenuEntries()}
        />
      )}
      {cardMenu && (
        <TrackMenu x={cardMenu.x} y={cardMenu.y} pressed={cardMenu.pressed} entries={cardMenuEntries(cardMenu)} onClose={() => setCardMenu(null)} />
      )}
      {info && (
        <TrackInfo
          track={info}
          where={demo ? "demo" : byId.get(info.id)?.server ? "server" : "device"}
          offline={localPaths.has(info.id)}
          // サーバーの曲で、つながっているときだけ、ファイルから情報を更新できる（ふだんは、ファイルの変更を自動で見つけて更新する）
          onRefresh={!demo && byId.get(info.id)?.server && online ? () => { const id = info.id; setInfo(null); void rescan(id); } : undefined}
          refreshing={busy}
          savedQuality={(() => {
            const meta = (downloadedIds.get(info.id) ?? []).map((id) => offlineMeta.get(id)).find(Boolean);
            return meta ? `${QUALITY_LABELS[meta.quality]}${meta.origin === "smart" ? t("lib.autoSavedSuffix") : ""}` : undefined;
          })()}
          onClose={() => setInfo(null)}
        />
      )}
    </div>
  );
}
