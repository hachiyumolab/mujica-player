// ライブラリ画面。
// Mujica API（または端末・デモ）の曲を一覧にし、行をクリックするとその曲から再生する。
// 再生そのものは画面の外のプレーヤー（PlayerContext）が受け持つので、別の画面に移っても音は止まらない。
// 同じカタログを使い、検索と絞り込みは画面で行う。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { t, useI18n } from "../i18n";
import type { CSSProperties, MouseEvent } from "react";
import { hasModal } from "../escapeStack";
import "./Library.css";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { RelinkCandidates } from "../qiDrive/client";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary, startTrackDrag, type View } from "../library/LibraryContext";
import { watchListening } from "../listening/listeningStore";
import { MARK_LISTS, type TrackMark } from "../listening/listeningData";
import { MARK_CHOICES, MARK_ICONS, TrackMarks } from "../player/TrackMarks";
import { StarRating } from "../player/StarRating";
import { createPortal } from "react-dom";
import { silentWavBytes } from "./silentWav";
import { getStreamQuality } from "../library/streamQuality";
import {
  audioUrl,
  coverAt,
  coverUrl,
  groupAlbums,
  distinctCovers, pickCovers,
  MAX_STACKED_COVERS,
  groupArtists,
  artistPageTracks,
  groupGenres,
  moveTrackIdsTo,
  playlistTracks,
  artistNames,
  matchTracks,
  sortTracks,
  toTrack,
  type Album,
  type Track,
  formatArtists,
} from "./libraryData";
import { formatTotal } from "./playback";
import { usePlayer, type QueueItem } from "../player/PlayerContext";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import { seasonalPick, type SeasonId } from "./seasonalData";
import { SeasonPicker } from "./SeasonPicker";
import { SEASON_TITLE } from "./seasonTitles";
import { CollectionPlayback, type CollectionAction } from "./CollectionPlayback";
import { Home } from "./Home";
import { IS_MAC } from "../keyboard";
import { genreHue, genreName, inGenre } from "./genreStyle";
import type { ViewOptions } from "../App";
import { albumKeyOf, loadRecent, pushRecent, saveRecent, todayKey } from "./homeData";
import { TrackInfo } from "./TrackInfo";
import { ServerUnreachable } from "./ServerUnreachable";
import { MarqueeLabel } from "../MarqueeLabel";
import { ConfirmDialog } from "./ConfirmDialog";
import { RelinkPanel } from "./RelinkPanel";
import { SongAdder } from "./SongAdder";
import { MyBoomCard } from "./MyBoomCard";
import { CoverStack } from "./AlbumStack";
import { QUALITY_LABELS } from "../library/smartDownload";
import { LibraryStatusBar } from "./LibraryStatusBar";
import { GroupTable } from "./GroupTable";
import { useMarquee } from "./useMarquee";
import { TOUCH } from "../device";
import { useLongPress, type HoldPoint } from "./useLongPress";
import { type Point, type RowSwipeActions } from "./useRowSwipe";
import { NewPlaylistDialog, type NewPlaylistTracks } from "./NewPlaylistDialog";
import { useScrollTopOnFilter } from "./listScroll";
import { burstDopaGlitter } from "../dopagakiBus";
import { IS_PWA } from "../pwa";
import {
  defaultDir,
  TILE_MAX,
  TILE_MIN,
  selectedTilesLabel,
  groupColumnVisible,
  readPref,
  sortGroups,
  writePref,
  type GridKind,
  type GroupSortKey,
} from "./gridView";
import { PlaylistDownloadButton } from "./DownloadCells";
import { LibraryDownloads } from "./LibraryDownloads";
import { useLibraryDownloads } from "./useLibraryDownloads";
import { useGridPrefs } from "./useGridPrefs";
import { useGridZoom } from "./useGridZoom";
import { DetailHead } from "./DetailHead";
import { SelectionMark } from "./SelectionMark";
import { SelectionBar } from "./SelectionBar";
import { PlaylistPicker, type PickerTarget } from "./PlaylistPicker";
import { FilterControl, SortControl, groupSortModel, songSortModel } from "./ListControls";
import { TrackTable } from "./TrackTable";
import { useLibraryEdits } from "./useLibraryEdits";
import { useResumeQueue } from "./useResumeQueue";
import { useRowLimit } from "./useRowLimit";
import { useSelection } from "./useSelection";
import { AlbumTile, ArtistTile, GenreTile, PlaylistTile, type TileActions } from "./CollectionTiles";
import { SearchStart, useRecentSearches } from "./SearchStart";
import { groupTableModel } from "./groupTableModel";
import type { BrowseState } from "./useBrowseState";
import { GAME_HOME, type GamePage } from "../game/gamePage";
import { Game, type GameTrack } from "./Game";
import { Reflection, type ReflectionTab } from "./Reflection";
import { discoveryTracks, homeDiscovery, mixDiscovery, outsidePlaylist, playCounts, trackKey, type TrackMemory } from "../listening/listeningData";
import {
  CalendarIcon,
  CloseIcon,
  DownloadedIcon,
  InfoIcon,
  MoreIcon,
  NoteIcon,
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
  TrashIcon,
  UploadIcon,
  WarningIcon,
} from "../icons";
import { describeError } from "../qiDrive/errors";
import { LINK_NOTICE_MS, NOTICE_MS, useNoticeTimeout } from "../useNoticeTimeout";
import { NoticeToast, type Notice } from "../NoticeToast";

const NO_MARKS: TrackMark[] = []; // 評価で絞り込まないとき（毎回同じものを渡し、一覧を作り直さない）

// プレイリストのページの、下の段（自分で作ったプレイリスト）の見出し
// 読むたびに今の言語にするため、関数にしてある
const madePlaylistsLabel = () => t("lib.myPlaylists");

// 表示する一覧（サイドバーで選ぶ）。`pl:` の後ろはプレイリストの ID。
type SourceKey = View;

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
    libraryScope, setLibraryScope, markFilter, setMarkFilter, starFilter, setStarFilter, rowLimits,
  } = browse;
  const player = usePlayer();
  const { tracks: catalog, byId, playlists, demo, online, loading, serverError, deviceError, reload,
    listening, listeningScope, resolveMemory, marks, canMark, stars, seasonPins, setSeasonPin, missing } = useLibrary();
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
  // 評価とスターでの絞り込みは、曲の一覧だけに適用する
  const filterable = source === "songs" && !searchPage;
  const onlyMarks = filterable ? markFilter : NO_MARKS;
  const onlyStars = filterable ? starFilter : null;
  const filtering = onlyMarks.length > 0 || onlyStars !== null;
  const [renaming, setRenaming] = useState(false); // 表示中のプレイリストの名前を変更中か
  const [renameText, setRenameText] = useState(""); // 表示中のプレイリストの新しい名前
  const [confirmDelete, setConfirmDelete] = useState(false); // プレイリストの削除の確認の窓を開いているか
  const [confirmDeleteMany, setConfirmDeleteMany] = useState<LibraryPlaylist[] | null>(null); // 選んだプレイリストをまとめて削除する前の、確認の窓に出すもの
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; pressed?: HTMLElement } | null>(null); // 開いている曲のメニュー
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; pressed?: HTMLElement; key?: string; trackIds: string[]; label: string } | null>(null); // タイルや行の右クリック・長押しのメニュー（key は長押しのとき。「選択」で選ぶもの）
  const [confirmRemove, setConfirmRemove] = useState<Track | null>(null); // ライブラリから外す前の、確認の窓に出す曲
  const [relink, setRelink] = useState<{ track: Track; result: RelinkCandidates } | null>(null); // 移動先の候補
  const [notice, showNotice] = useState<Notice | null>(null); // 操作の結果（少しすると消える）
  const setNotice = useCallback((text: string | null, playlistId?: string) => showNotice(text === null ? null : { text, playlistId }), []);
  const edits = useLibraryEdits(setNotice);
  const { busy } = edits;
  const downloads = useLibraryDownloads({ active, preview, baseUrl, setNotice });
  const { supportsDownloads, showColumn: showDownloadColumn, localPaths, downloadedIds, downloadSources, unsentIds, offlineMeta, uploading, offlineWork,
    savingNow, saveOffline, dropOffline, uploadTracks, askRemoveFromDevice, setConfirmDropOffline } = downloads;
  const [flashId, setFlashId] = useState<string | null>(null); // 場所を見せた曲（少しのあいだ光らせる）
  const pendingReveal = useRef<string | null>(null); // 一覧を切り替えてから見せる曲
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false); // 曲の行をドラッグしているか
  const [picker, setPicker] = useState<PickerTarget | null>(null); // 曲を足すプレイリストの選択肢
  const [newPlaylistFor, setNewPlaylistFor] = useState<NewPlaylistTracks | "empty" | null>(null); // 新しく作るプレイリストの窓（入れる曲か、空のまま作るか）
  const [addingTo, setAddingTo] = useState<string | null>(null); // 「曲を追加」の画面を開いているプレイリストの ID
  const [playlistMenu, setPlaylistMenu] = useState<{ x: number; y: number } | null>(null); // プレイリストの見出しの「…」のメニュー
  const gridPrefs = useGridPrefs(); // 一覧の見せ方（表かタイルか・並び順・大きさ）
  const { viewMode, groupSort, tileCols, tileSize, thumbSize } = gridPrefs;
  const rootRef = useRef<HTMLDivElement>(null); // 範囲選択でタイルを探す範囲
  // 表の枠（.lib-table-frame）と、その実際の幅。サイドバーの開閉やウィンドウの幅で変わる
  const [tableFrame, setTableFrame] = useState<HTMLDivElement | null>(null);
  const [tableWidth, setTableWidth] = useState(0);
  useEffect(() => {
    if (!tableFrame) return;
    // 丸めずに持つ。外に描く列見出しの枠に同じ幅を渡し、列の位置を小数までそろえる
    const observer = new ResizeObserver(() => setTableWidth(tableFrame.getBoundingClientRect().width));
    observer.observe(tableFrame);
    return () => observer.disconnect();
  }, [tableFrame]);
  // 表の列見出しの置き場所（一覧の見出しの下。スクロールする本文の外）
  const [colHead, setColHead] = useState<HTMLDivElement | null>(null);
  const [pendingReorder, setPendingReorder] = useState<{ playlistId: string; ids: string[] } | null>(null);
  const [info, setInfo] = useState<Track | null>(null); // 「曲の情報」で見ている曲
  const [seasonTrack, setSeasonTrack] = useState<Track | null>(null); // 「季節の曲に追加…」で見ている曲
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null); // 棚から外したあと、元に戻すための通知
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
    return matchTracks(list, search).filter((track) => (!deviceOnly || localPaths.has(track.id)) && onlyMarks.every((mark) => marks[mark].has(track.id)) && (!onlyStars || (onlyStars.exact ? stars.get(track.id) === onlyStars.count : (stars.get(track.id) ?? 0) >= onlyStars.count)));
  }, [tracks, playlist, pendingReorder, source, seasonPage, seasonal, search, deviceOnly, localPaths, onlyMarks, marks, onlyStars, stars]);
  const albums = useMemo(() => groupAlbums(visible), [visible]);
  // 表示する曲が０件になっても、開いているアルバムの名前とジャケットは残す。
  const album = useMemo(() => albumKey === null ? null
    : groupAlbums(tracks.filter((track) => albumKeyOf(track) === albumKey))[0] ?? null, [albumKey, tracks]);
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

  const heardAt = (id: string) => {
    const track = trackById.get(id);
    return track && lastHeard.get(trackKey(track));
  };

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
  const [recents, rememberRecents] = useRecentSearches(searchPage ? search : "", shown.length > 0);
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

  useResumeQueue({ preview, tracks, playable, supportsDownloads, toItems, coverOf });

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
    const row = rootRef.current?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`);
    if (!row) return false;
    // 近ければなめらかに、遠ければ（画面 2 つ分より先なら）一気に動かす（長い距離のなめらかなスクロールは待たされるため）
    const far = Math.abs(row.getBoundingClientRect().top - window.innerHeight / 2) > window.innerHeight * 2;
    row.scrollIntoView({ block: "center", behavior: far ? "auto" : "smooth" });
    setFlashId(id);
    window.setTimeout(() => setFlashId((f) => (f === id ? null : f)), 1600);
    return true;
  }

  const pageKey = JSON.stringify([source, albumKey, artistKey, genreKey]); // 今のページ（一覧の種類と、開いているアルバムなど）
  const { rowLimit, setMoreEl, showRow } = useRowLimit(pageKey,
    JSON.stringify([search, sort, deviceOnly, onlyMarks, onlyStars, baseUrl, !!detail.artistAlbumOnly]), rowLimits, shown.length);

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
    if (!showRow(at)) return;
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
    JSON.stringify([search, playlistSearch, libraryScope, onlyMarks, onlyStars, sort, groupKind ? groupSort[groupKind] : null, albumArtistsOnly, !!detail.artistAlbumOnly]),
  );
  // ページ（開いている一覧・プレイリスト・アルバムなど）が変わったら、開いていたメニューと欄を閉じる。
  // Library は画面を移っても残るので、閉じないと、メニューの項目が移った先のプレイリストに効いてしまう
  // （戻るキーで別のプレイリストに戻ってから「プレイリストから外す」を押すと、確認なしで別のプレイリストの曲が消える、など）
  const pageNow = useRef("");
  pageNow.current = baseUrl + pageKey;
  useEffect(() => {
    setMenu(null);
    setCardMenu(null);
    setPlaylistMenu(null);
    setPicker(null);
    setRelink(null);
  }, [pageKey]);
  const groupTiles = groupKind !== null && viewMode[groupKind] === "tiles";
  const tileKind = groupTiles ? groupKind : null;
  // 表のジャケットの大きさを変えられるページ
  const thumbKind = groupKind ?? (source === "songs" ? "songs" : null);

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
  const allSongs = source === "songs" && !searchPage && !search.trim() && !deviceOnly && !filtering;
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

  // ===== 選択（まとめて操作するもの） =====
  const selection = useSelection({
    active, rootRef, shownIds, tileTracks,
    resetKey: JSON.stringify([baseUrl, pageKey, gridKind, groupTiles, search, playlistSearch, deviceOnly, onlyMarks, onlyStars]),
    onReset: () => setPicker(null),
  });
  const { selected, selectedIds, selectedTiles, selecting, clear: clearSelection, toggleTile, selectTiles } = selection;
  // 指の端末：1 回押すと再生・開く、長押しでメニュー。メニューの「選択」で選び始めると、押すたびに追加・解除
  const longPress = useLongPress();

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
    selection.clickTile(e, key, groupKind === "artists" ? sortedArtists.map((a) => a.name)
      : groupKind === "genres" ? sortedGenres.map((g) => g.genre)
        : groupKind === "albums" ? sortedAlbums.map((a) => a.key)
          : [...pinnedPlaylists, ...madePlaylists].map((p) => p.id));
  }

  // 何も無いところからのドラッグで、タイルを四角で囲んで選ぶ
  const marquee = useMarquee({
    enabled: active && tileKind !== null,
    page: pageKey,
    rootRef,
    getSelected: () => [...selectedTiles],
    onSelect: selectTiles,
    onClear: clearSelection,
  });

  const zoom = useGridZoom({ active, rootRef, tileKind, thumbKind, prefs: gridPrefs });

  // ⌘A（Windows は Ctrl+A）で、表の曲をすべて選ぶ（Web ページの「画面の文字を全部選ぶ」ではなく、音楽アプリの全選択）
  useEffect(() => {
    if (!active || isShell) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key === "a" || e.key === "A") || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select") || el?.isContentEditable) return; // 入力欄では、文字の全選択のまま
      if (hasModal()) return;
      e.preventDefault();
      if (!showGrid) selection.selectAll();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, showGrid, shownIds, source]);

  const deletablePlaylists = () => playlists.filter((p) => selectedTiles.has(p.id) && p.scope !== "personal");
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
      const deletable = deletablePlaylists();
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

  // 並べ替えられるのは、プレイリストを本来の順で見ているときだけ（検索中は、入れる場所が分からなくなるため）
  const orderable = !!playlist?.writable && !search;
  const gripShown = orderable && TOUCH; // 指の端末は、行の右端の ≡ で動かす

  // ids の曲を、target の曲の前（after なら後ろ）へ動かして保存する。保存が終わるまでは、動かした順で見せる
  function moveTracks(ids: string[], target: string, after: boolean) {
    if (!playlist || busy || loading) return;
    const next = moveTrackIdsTo(playlist.track_ids, ids, target, after);
    if (!next) return;
    setPendingReorder({ playlistId: playlist.id, ids: next });
    void edits.saveTracks(playlist, next, t("lib.reordered")).finally(() => setPendingReorder(null));
  }

  // 選んだ曲を、表示中のプレイリストから外す
  function removeSelectedFromPlaylist() {
    if (!playlist?.writable || busy || loading) return;
    edits.removeFrom(playlist, selectedIds, true);
    clearSelection();
  }

  // 選んだものを外す・削除する操作（選択中の帯の「…」）。最初からあるプレイリスト（いいね・お気に入り）は消せないので、数えない
  function selectionRemovals(): MenuEntry[] {
    if (playlist?.writable) return [{ kind: "item", label: t("lib.removeFromPlaylist"), danger: true, dopa: "remove", disabled: busy, onSelect: removeSelectedFromPlaylist }];
    const deletable = groupKind === "playlists" ? deletablePlaylists() : [];
    return deletable.length === 0 ? [] : [{ kind: "item", label: t("lib.deletePlaylistsMenu", { count: deletable.length }), danger: true, dopa: "remove", disabled: busy,
      onSelect: () => setConfirmDeleteMany(deletable) }];
  }

  // 選択中の曲だけを、開いているプレイリストから外す。
  useEffect(() => {
    if (!active || nowOpen || !playlist?.writable || busy || loading || !selectedIds.length || dragging) return;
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
  }, [active, nowOpen, playlist, busy, loading, selectedIds, dragging]);

  // 運ぶ曲の呼び名（1 曲なら曲名、まとめてなら曲数）
  const labelOf = (list: Track[]) => (list.length === 1 ? list[0].title : t("common.songCount", { count: list.length }));

  // 曲を再生キューへ（next が真なら次に再生、偽ならキューの最後）。入れたら true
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

  // 表示中のプレイリストを削除する（確認の窓で「削除」を押したとき。曲そのものは消えない）
  async function deleteCurrent() {
    setConfirmDelete(false);
    // 消したプレイリストのページが、戻る先に残らないよう置き換える
    if (playlist && await edits.deleteOpen(playlist)) setSource("playlists", { replace: true });
  }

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

  // アルバムの見出しの絵。ジャケットが何種類もあれば、一覧のタイルと同じように重ねる（見出しは大きいので、乗せても散らさない）。
  // 再生中の曲がこのアルバムにあれば、その曲の絵を表にする
  function albumHeadStack(shownAlbum: Album): string[] {
    const { key, coverTrackIds, trackIds } = shownAlbum;
    if (coverTrackIds.length < 2) return [];
    const playing = player.current ? trackById.get(player.current.id) : undefined;
    const here = playing?.hasCover && trackIds.includes(playing.id) ? playing : null;
    const same = here && coverTrackIds.find((id) => trackById.get(id)?.coverHash === here.coverHash);
    const picked = here
      ? [here.id, ...pickCovers(coverTrackIds.filter((id) => id !== same), coverSeed, key, MAX_STACKED_COVERS - 1)]
      : pickCovers(coverTrackIds, coverSeed, key);
    return picked.map((id) => artOf(id, true)).filter((url): url is string => url !== null);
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

  // 一覧で使うプレイリストのジャケットは、中にある曲のうち画像を読める最初のもの。
  function playlistArt(ids: string[]) {
    for (const id of ids) {
      const art = artOf(id, trackById.get(id)?.hasCover === true);
      if (art) return art;
    }
    return null;
  }

  // 曲の移動先の候補（同じファイル名）を探して、選ぶ欄を出す
  function findCandidates(track: Track) {
    const page = pageNow.current;
    void edits.findCandidates(track.id, (result) => {
      if (page === pageNow.current) setRelink({ track, result }); // 探しているあいだに別のページへ移ったら、出さない
    });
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

    if (TOUCH) add({ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect: () => selection.startWith(track.id) });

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
        add({ kind: "item", label: t("lib.moveUp"), icon: <SortIcon />, disabled: busy || !playlist.writable || i <= 0, onSelect: () => edits.moveIn(playlist, track.id, -1) });
        add({
          kind: "item",
          label: t("lib.moveDown"),
          icon: <SortIcon />,
          disabled: busy || !playlist.writable || i < 0 || i >= playlist.track_ids.length - 1,
          onSelect: () => edits.moveIn(playlist, track.id, 1),
        });
      }
      add({ kind: "item", label: t("lib.removeFromPlaylist"), icon: <CloseIcon />, dopa: "remove", disabled: busy || !playlist.writable, onSelect: () => edits.removeFrom(playlist, [track.id]) });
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
      onSelect: () => findCandidates(track),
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

  // 一覧が空のときに出す文言
  function emptyText(): { title: string; body: string } {
    if (searchPage && !search) return { title: t("lib.searchPlaceholder"), body: "" };
    if (playlistIndex) return { title: playlistSearch ? t("err.playlistNotFound") : t("lib.noPlaylists"), body: "" };
    if (filtering) return { title: t("lib.notFound"), body: "" };
    if (emptyPlaylist) return { title: t("lib.noSongsYet"), body: "" };
    if (noAlbumArtistMatches) return { title: t("lib.noAlbumArtists"), body: t("lib.noAlbumArtistsBody") };
    if (deviceOnly) return search
      ? { title: t("lib.notFoundHere"), body: t("lib.searchAllBody", { search }) }
      : { title: t("lib.noSongsHere"), body: "" };
    if (search) return { title: t("lib.notFound"), body: t("lib.noMatch", { search }) };
    if (seasonPage) return { title: t("lib.noSongsYet"), body: "" };
    if (tracks.length === 0 && missing.length > 0) return { title: t("lib.libraryEmpty"), body: t("lib.libraryEmptyMissing", { count: missing.length }) };
    if (!playlist && source.startsWith("pl:")) return { title: t("err.playlistNotFound"), body: t("lib.pickAnotherPlaylist") };
    if (playlist) return { title: t("lib.noSongsYet"), body: "" };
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
            if (track) void edits.addToPersonalList("personal-current", [track.id]);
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
  const emptyPlaylist = !!playlist && playlist.track_ids.length === 0 && !search;
  const emptyLibrary = emptyText();

  function toggleAlbumArtists() {
    const next = !albumArtistsOnly;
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
  // 開いたページの見出しに出すもの
  const songCount = t("common.songCount", { count: shown.length });
  const listLength = shown.length > 0 ? `${songCount} ・ ${formatTotal(shownSec)}` : songCount;
  const detailHeading = (text: string) => (
    <div className="lib-detail-title">
      <h2 ref={detailTitle} tabIndex={-1} className="lib-head-title"><MarqueeLabel className="lib-head-label" text={text} /></h2>
    </div>
  );
  const albumArt = album?.coverTrackId ? artOf(album.coverTrackId, true) : null;
  const albumStack = album ? albumHeadStack(album) : [];
  const artistCover = artistKey === null ? undefined : shown.find((track) => track.hasCover);
  const artistArt = artistCover ? artOf(artistCover.id, true) : null;
  const headCover = playlist ? playlistCover(playlist.id, playlist.track_ids) : null; // 開いたプレイリストの見出しの絵
  const seasonCover = seasonPage && seasonal ? playlistCover(seasonal.season.id, seasonal.tracks.map((track) => track.id)) : null; // 季節の曲のページの見出しの絵
  // 曲の行に出す評価。押すとこの一覧から曲が消えるものは出さない（押し間違いで、確認も無く外れるため。外すのは「…」のメニューから）
  const listedMarks = playlist ? MARK_CHOICES.filter((mark) => MARK_LISTS[mark] === playlist.id) : onlyMarks;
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
  // タイルの並び（.lib-albums）に渡す、タイルの最小幅
  const tileStyle = tileKind === null ? undefined : ({
    "--tile-min": `${tileSize[tileKind]}px`,
    ...(tileCols[tileKind] ? { "--tile-columns": `repeat(${tileCols[tileKind]}, minmax(0, 1fr))` } : {}),
  } as CSSProperties);

  // 並び順（ページ名のすぐ右）。下に並ぶ中身の設定なので、中身の見出しの横に置く。絞り込みは、並べ替えのすぐ左。
  // key：別のページに移ったら、開いていたメニューを閉じる
  const sortModel = groupKind ? groupSortModel(groupKind, groupSort[groupKind], (next) => gridPrefs.setGroupSort(groupKind, next))
    : source === "songs" ? songSortModel(sort, setSort) : null;
  const sortControl = sortModel && <SortControl key={`sort ${pageKey}`} model={sortModel} />;
  const clearFilter = () => {
    setMarkFilter([]);
    setStarFilter(null);
  };
  const filterControl = filterable && (
    <FilterControl key={`filter ${pageKey}`} marks={markFilter} stars={starFilter} count={shown.length} onMarks={setMarkFilter} onStars={setStarFilter} onClear={clearFilter} />
  );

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
    const saved = downloads.isAllSaved(trackIds);
    const entries: MenuEntry[] = [
      { kind: "heading", label },
      ...(key === undefined ? [] : [{ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect: () => selection.startWithTile(key) } as MenuEntry]),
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

  const tileActions: TileActions = {
    selected: selectedTiles, mark: tileMark, onClick: selectTile, onMenu: openCardMenu, onHold: holdCard, onPlay: (ids) => playInOrder(tracksOf(ids)), downloads,
  };
  const playlistTiles = (list: LibraryPlaylist[]) => list.map((p) => (
    <PlaylistTile key={p.id} playlist={p} cover={playlistCover(p.id, p.track_ids)} actions={tileActions} onOpen={openPlaylist} />
  ));

  // 開いたアルバムなどの曲表では、「保存」列の見出しからまとめて操作できる。
  // ダウンロード済みで絞っているとき、または一覧の曲がすべて端末にあるときは、ダウンロードの削除になる
  // （曲の行と同じく、チェックの印にポインターを乗せるとゴミ箱に変わる）。削除するのは、その一覧にあるダウンロードだけ。
  const bulkDownloadable = album !== null || (source === "artists" && artistKey !== null)
    || (source === "genres" && genreKey !== null) || playlist !== null || seasonPage;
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

      {/* 選び始めるボタン（指の端末）。長押しのメニューの「選択」でも始められる。選んでいるあいだは、同じ場所で終えられる */}
      {TOUCH && visiblePage && selectSlot && !isShell && !(searchPage && !search)
        && (groupKind !== null ? gridCount > 0 : !showGrid && shown.length > 0) && createPortal(
        <button type="button" className="select-start" onClick={selecting ? clearSelection : selection.start}>{t(selecting ? "lib.clearSelection" : "lib.select")}</button>,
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
              ) : !playlistIndex && !(searchPage && !search) && <>{filterControl}{sortControl}</>}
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
        <DetailHead className={playlist.scope === "personal" ? "personal-list-head" : undefined} backLabel={t("lib.backToPlaylists")} onBack={() => setSource("playlists")}
          artClass={headCover?.stacked ? "pl stack" : "pl"} art={headCover?.node ?? <NoteIcon />} trackIds={shownIds} dragLabel={playlist.name}
          kind={t("nav.playlists")}
          title={renaming ? (
            <form
              className="lib-rename"
              onSubmit={(e) => {
                e.preventDefault();
                void edits.rename(playlist, renameText).then((ok) => { if (ok) setRenaming(false); });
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
          sub={<>{listLength}{playlist.pending && t("lib.pendingSend")}</>}>
          {/* 曲が無いあいだは、押せないボタンを並べない（曲の追加は、下の空の画面に出す） */}
          {!emptyPlaylist && collectionPlayback}
          {!emptyPlaylist && showDownloadColumn && <PlaylistDownloadButton ids={playlist.track_ids} downloads={downloads} />}
          {!emptyPlaylist && playlist.writable && (
            <button type="button" className="btn lib-head-more" disabled={busy || loading} aria-label={t("pladd.add")} title={t("pladd.add")}
              onClick={() => setAddingTo(playlist.id)}><PlusIcon /></button>
          )}
          {mixable && (
            <button type="button" className="btn" onClick={playMixed}>{t("lib.playMixed")}</button>
          )}
          {/* 名前の変更・削除などは、再生やダウンロードと分けて「…」にしまう */}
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
        </DetailHead>
      )}

      {seasonPage && seasonal && (
        <DetailHead backLabel={t("app.back")} onBack={() => setSource("home")}
          artClass={seasonCover?.stacked ? "pl stack" : "pl"} art={seasonCover?.node ?? <NoteIcon />} trackIds={shownIds} dragLabel={t(SEASON_TITLE[seasonal.season.id])}
          title={<h2 className="lib-head-title"><MarqueeLabel className="lib-head-label" text={t(SEASON_TITLE[seasonal.season.id])} /></h2>}
          sub={listLength}>
          {collectionPlayback}
        </DetailHead>
      )}

      {album && (
        <DetailHead backLabel={t("lib.backToAlbums")} onBack={() => setAlbumKey(null)}
          artClass={albumStack.length > 1 ? "stack" : ""}
          art={albumStack.length > 1 ? <CoverStack stack={albumStack} seed={coverSeed} salt={album.key} />
            : albumArt ? <img src={albumArt} alt="" /> : <NoteIcon />}
          trackIds={shownIds} dragLabel={album.title} kind={t("sort.album")} title={detailHeading(album.title)}
          sub={`${formatArtists(album.artist)} ・ ${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}
        </DetailHead>
      )}

      {source === "artists" && artistKey !== null && (
        <DetailHead backLabel={t("lib.backToArtists")} onBack={() => setArtistKey(null)}
          artClass="round" art={artistArt ? <img src={artistArt} alt="" /> : <span className="lib-initial">{[...artistKey][0]}</span>}
          trackIds={shownIds} dragLabel={artistKey}
          kind={t(detail.artistAlbumOnly ? "lib.albumArtistKind" : composedFrom === 0 ? "lib.composerKind" : "sort.artist")} title={detailHeading(artistKey)}
          sub={`${t("lib.albumsN", { count: groupAlbums(shown).length })} ・ ${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}
        </DetailHead>
      )}

      {source === "genres" && genreKey !== null && (
        <DetailHead backLabel={t("lib.backToGenres")} onBack={() => setGenreKey(null)}
          artClass={genreHue(genreKey) === null ? "genre none" : "genre"}
          artStyle={genreHue(genreKey) === null ? undefined : ({ "--genre-hue": genreHue(genreKey) } as CSSProperties)}
          art={<NoteIcon />} trackIds={shownIds} dragLabel={genreName(genreKey)}
          kind={t("sort.genre")} title={<div className="lib-detail-title"><h2 className="lib-head-title">{genreName(genreKey)}</h2></div>}
          sub={`${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}
        </DetailHead>
      )}

      {/* ===== 移動先の候補（「移動先を探す」を選んだとき） ===== */}
      {relink && <RelinkPanel key={relink.track.id} title={relink.track.title} result={relink.result} busy={busy}
        onPick={(path) => void edits.relinkTo(relink.track.id, path).then((ok) => { if (ok) setRelink(null); })} onClose={() => setRelink(null)} />}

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
      {playlistIndex && pinnedPlaylists.length > 0 && <div className="lib-mark-cards">{playlistTiles(pinnedPlaylists)}</div>}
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
        const model = groupTableModel(kind, {
          albums: sortedAlbums, artists: sortedArtists, genres: sortedGenres, playlists: madePlaylists, playlistCover, artOf, trackById, addedOf, playsSum,
        });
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
              gridPrefs.setGroupSort(kind, cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: defaultDir(key) });
            }}
            selected={selectedTiles}
            onRowClick={(e, key) => selection.clickTile(e, key, order)}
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
        <div className="lib-albums" style={tileStyle}>{playlistTiles(madePlaylists)}</div>
      )}

      {/* ===== 一覧：アーティストのタイル ===== */}
      {gridKind === "artists" && groupTiles && (
        <div className="lib-albums" style={tileStyle}>
          {sortedArtists.map((a) => <ArtistTile key={a.name} artist={a} artOf={artOf} actions={tileActions} onOpen={setArtistKey} />)}
        </div>
      )}

      {/* ===== 一覧：ジャンルのタイル ===== */}
      {gridKind === "genres" && groupTiles && (
        <div className="lib-albums" style={tileStyle}>
          {sortedGenres.map((g) => <GenreTile key={g.genre} genre={g} artOf={artOf} actions={tileActions} onOpen={setGenreKey} />)}
        </div>
      )}

      {/* ===== 一覧：ジャケットの並び、または曲の表 ===== */}
      {playlistIndex || gridKind === "home" || gridKind === "artists" || gridKind === "genres" || (gridKind === "albums" && !groupTiles) ? null : showGrid ? (
        <div className="lib-albums" style={tileStyle}>
          {sortedAlbums.map((a) => <AlbumTile key={a.key} album={a} artOf={artOf} coverSeed={coverSeed} actions={tileActions} onOpen={setAlbumKey} />)}
        </div>
      ) : (
        shown.length > 0 && (
          <TrackTable key={source} tracks={shown} rowLimit={rowLimit} onMoreEl={setMoreEl}
            frameRef={setTableFrame} width={tableWidth} thumbSize={source === "songs" ? thumbSize.songs : undefined}
            inAlbum={album !== null} composedFrom={composedFrom} headInto={browseTitle ? colHead : null} sort={sortable ? { value: sort, set: setSort } : undefined}
            listedMarks={listedMarks} flashId={flashId} menuId={menu?.id ?? null}
            artOf={artOf} playable={playable} onPlay={(i) => playFrom(shown, i)} onMenu={openMenu} swipeActions={swipeActions} notify={setNotice}
            selected={selected} selectedIds={selectedIds} selecting={selecting} onRowClick={selection.clickRow} onToggle={selection.toggle}
            onHold={(at, id) => (selecting ? selection.toggle(id) : setMenu({ id, ...at }))}
            active={active} locked={busy || loading} draggable={!busy && !TOUCH} onDragging={setDragging} orderable={orderable} onReorder={moveTracks}
            downloads={downloads} bulkDownload={bulkDownloadable} deviceOnly={deviceOnly} />
        )
      )}

      {/* 一覧が空のとき */}

      {noServerAndNothing && serverError && (
        <ServerUnreachable baseUrl={baseUrl} error={serverError} busy={loading} onRetry={reload} onOpenSettings={onOpenSettings} />
      )}

      {/* 読み込みに失敗したときは「空」と誤解させないよう、出さない */}
      {/* 検索ページで、まだ何も入れていないとき：最近の検索と、ジャンルから探す */}
      {searchStart && (
        <SearchStart recents={recents} onRecents={rememberRecents} onPick={(term) => { setQuery(term); setSettledQuery(term); }}
          genres={startGenres} artOf={artOf} onOpenGenre={(genre) => onView("genres", { detail: { genre } })} />
      )}
      {!searchStart && !loading && (!error || (playlistIndex && !noServerAndNothing) || (deviceOnly && !deviceError)) && (showGrid ? gridCount === 0 : shown.length === 0) && (
        <div className="empty">
          <div className="empty-icon">{search ? <SearchIcon /> : <NoteIcon />}</div>
          <h2>{emptyLibrary.title}</h2>
          {emptyLibrary.body && <p>{emptyLibrary.body}</p>}
          {filtering ? <button type="button" className="btn" onClick={clearFilter}>{t("lib.clearFilter")}</button>
            : noAlbumArtistMatches ? <button type="button" className="btn" onClick={toggleAlbumArtists}>{t("lib.clearFilter")}</button>
            : emptyPlaylist ? playlist.writable && (
              <button type="button" className="btn primary" disabled={busy || loading} onClick={() => setAddingTo(playlist.id)}>
                <PlusIcon />{t("pladd.add")}
              </button>
            )
            : deviceOnly && <button type="button" className="btn" onClick={() => setLibraryScope("all")}>{t("lib.showAllBtn")}</button>}
          {/* 開いていたプレイリストが無いとき（ほかの端末で消したなど）は、プレイリストの一覧へ */}
          {!playlist && source.startsWith("pl:") && (
            <button type="button" className="btn" onClick={() => setSource("playlists", { replace: true })}>{t("lib.toPlaylistList")}</button>
          )}
          {!filtering && !noAlbumArtistMatches && !playlistIndex && !seasonPage && !search && !searchPage && !playlist && !source.startsWith("pl:") && !deviceOnly && baseUrl && (
            <button type="button" className="btn primary" onClick={onOpenQiDrive}>
              {t("lib.openQiDrive")}
            </button>
          )}
          {!filtering && !noAlbumArtistMatches && !playlistIndex && !seasonPage && !search && !searchPage && !playlist && !deviceOnly && !baseUrl && !demo && (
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
      {(selecting || (groupKind !== null && selectedTiles.size > (groupTiles ? 0 : 1)) || (selectedIds.length > 1 && !showGrid)) && (!tabSlot || visiblePage) && (
        <SelectionBar ids={selectedIds} tabSlot={tabSlot} busy={busy} downloads={downloads} notify={setNotice}
          label={groupKind !== null ? selectedTilesLabel(groupKind, selectedTiles.size) : t("select.songs", { count: selectedIds.length })}
          onClear={clearSelection} onQueue={queueSelected} removals={selectionRemovals()}
          onPick={(at) => setPicker((cur) => (cur ? null : { ...at, ids: selectedIds, anchor: true }))} />
      )}
      {picker && (
        <PlaylistPicker at={picker} currentId={playlist?.id ?? null} unsentIds={unsentIds} busy={busy || loading} onClose={() => setPicker(null)}
          onNew={() => setNewPlaylistFor({ ids: picker.ids, label: t("common.songCount", { count: picker.ids.length }) })}
          onAdd={(p) => {
            const { x, y, ids } = picker;
            void edits.addTo(p, ids).then((count) => {
              // D.P.G.K.モード：入ったプレイリストの行へ、曲が飛んでいく。スマホは行が見えていないので、ライブラリのタブへ
              const row = document.querySelector('.tabbar [data-tab="library"]') ?? document.querySelector(`.side [data-playlist-id="${CSS.escape(p.id)}"]`);
              if (count) burstDopaGlitter({ kind: "add", x, y, row, label: labelOf(tracksOf(ids)), count });
            });
            clearSelection();
          }} />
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
          mode={groupKind === null ? null : viewMode[groupKind]}
          onMode={(mode) => {
            if (groupKind !== null) gridPrefs.setViewMode(groupKind, mode);
          }}
          size={zoom?.size ?? null}
          min={zoom?.min ?? TILE_MIN}
          max={zoom?.max ?? TILE_MAX}
          onSize={(size) => zoom?.set(size)}
          label={zoom?.label ?? ""}
        />,
        footSlot,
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

      <LibraryDownloads active={active} baseUrl={baseUrl} downloads={downloads} heardAt={heardAt} />

      {menu && menuTrack && <TrackMenu x={menu.x} y={menu.y} pressed={menu.pressed} entries={menuEntries(menuTrack)} onClose={closeMenu} />}
      {active && playlist && addingTo === playlist.id && (
        <SongAdder
          trackIds={playlist.track_ids}
          tracks={tracks}
          art={(track) => {
            const src = artOf(track.id, track.hasCover);
            return src ? coverAt(src, 160) : null;
          }}
          onAdd={async (ids) => (await edits.addTo(playlist, ids)) > 0}
          onClose={() => setAddingTo(null)}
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
          onConfirm={() => {
            setConfirmDeleteMany(null);
            void edits.deleteMany(confirmDeleteMany).then((ok) => { if (ok) clearSelection(); });
          }}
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
            void edits.unregister(id);
          }}
          onCancel={() => setConfirmRemove(null)}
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
          onRefresh={!demo && byId.get(info.id)?.server && online ? () => { const id = info.id; setInfo(null); void edits.rescan(id); } : undefined}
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
