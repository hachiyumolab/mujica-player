// ライブラリ画面。
// Mujica API（または端末・デモ）の曲を一覧にし、行をクリックするとその曲から再生する。
// 再生そのものは画面の外のプレーヤー（PlayerContext）が受け持つので、別の画面に移っても音は止まらない。
// 同じカタログを使い、検索と絞り込みは画面で行う。
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { t, useI18n } from "../i18n";
import type { CSSProperties, MouseEvent, Ref, SetStateAction } from "react";
import type { CollectionAction } from "./CollectionPlayback";
import "./Library.css";
import type { RelinkCandidates } from "../qiDrive/client";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary, startTrackDrag, type View } from "../library/LibraryContext";
import { watchListening } from "../listening/listeningStore";
import { MARK_LISTS, type TrackMark } from "../listening/listeningData";
import { MARK_CHOICES } from "../player/TrackMarks";
import { createPortal } from "react-dom";
import {
  albumKeyOf, coverAt, distinctCovers, groupAlbums, groupArtists, artistCover, artistPageTracks, byNameRank, groupGenres, moveTrackIdsTo, playlistTracks, artistNames, matchTracks, sortTracks, toTrack,
  type Sort, type Track, formatArtists,
} from "./libraryData";
import { formatTotal } from "./playback";
import { usePlayer } from "../player/PlayerContext";
import type { MenuEntry } from "./TrackMenu";
import { SeasonPicker } from "./SeasonPicker";
import { useGenreEdit } from "./useGenreEdit";
import { seasonHeading } from "./seasonTitles";
import { CollectionPlayback } from "./CollectionPlayback";
import { genreHue, genreName, inGenre } from "./genreStyle";
import type { ViewOptions } from "../App";
import { loadRecent, pushRecent, saveRecent } from "./homeData";
import { TrackInfo } from "./TrackInfo";
import { ServerUnreachable } from "./ServerUnreachable";
import { MarqueeLabel } from "../MarqueeLabel";
import { ConfirmDialog } from "./ConfirmDialog";
import { RelinkPanel } from "./RelinkPanel";
import { SongAdder } from "./SongAdder";
import { CoverStack } from "./AlbumStack";
import { QUALITY_LABELS } from "../library/smartDownload";
import { LibraryStatusBar } from "./LibraryStatusBar";
import { GroupTable } from "./GroupTable";
import { useMarquee } from "./useMarquee";
import { TOUCH } from "../device";
import { useLongPress, type HoldPoint } from "./useLongPress";
import { type RowSwipeActions } from "./useRowSwipe";
import { NewPlaylistDialog, type NewPlaylistTracks } from "./NewPlaylistDialog";
import { useScrollTopOnFilter } from "./listScroll";
import { burstDopaGlitter } from "../dopagakiBus";
import { IS_PWA } from "../pwa";
import { defaultDir, TILE_MAX, TILE_MIN, selectedTilesLabel, groupColumnVisible, readPref, sortGroups, writePref, type GridKind, type GroupSortKey } from "./gridView";
import { LibraryDownloads } from "./LibraryDownloads";
import { useLibraryDownloads } from "./useLibraryDownloads";
import { useGridPrefs } from "./useGridPrefs";
import { useGridZoom } from "./useGridZoom";
import { DetailHead } from "./DetailHead";
import { SelectionMark } from "./SelectionMark";
import { SelectionBar, SelectionMenu } from "./SelectionBar";
import { PlaylistPicker, type PickerTarget } from "./PlaylistPicker";
import { FilterControl, SortControl, groupSortModel, songSortModel } from "./ListControls";
import { TrackTable } from "./TrackTable";
import { useLibraryEdits } from "./useLibraryEdits";
import { useResumeQueue } from "./useResumeQueue";
import { useRowWindow } from "./useRowWindow";
import { useSelection } from "./useSelection";
import { AlbumTile, ArtistTile, GenreTile, PlaylistTile, type TileActions } from "./CollectionTiles";
import { CollectionSections } from "./CollectionSections";
import { artistSections, genreSections } from "./pageSections";
import { SearchHits } from "./SearchHits";
import { findHits } from "./findHits";
import { useReadings } from "../useReadings";
import { SearchStart, useRecentSearches } from "./SearchStart";
import { LibraryEmpty } from "./LibraryEmpty";
import { LibraryHome } from "./LibraryHome";
import { GroupMenu, SongMenu, playlistEditEntries, type GroupMenuTarget, type SongMenuTarget } from "./LibraryMenus";
import { PlaylistHead } from "./PlaylistHead";
import { useCovers } from "./useCovers";
import { useLibraryKeys } from "./useLibraryKeys";
import { tracksLabel, useLibraryPlayback } from "./useLibraryPlayback";
import { useSeason } from "./useSeason";
import { groupTableModel } from "./groupTableModel";
import type { BrowseState } from "./useBrowseState";
import { GAME_HOME, type GamePage } from "../game/gamePage";
import type { RangeGroup } from "../game/gameRange";
import type { GameSearch } from "../game/Picker";
import { Game, type GameTrack } from "./Game";
import { Reflection, type ReflectionTab } from "./Reflection";
import { discoveryTracks, homeDiscovery, mixDiscovery, outsidePlaylist, playCounts, trackKey, type TrackMemory } from "../listening/listeningData";
import { DownloadedIcon, NoteIcon, PlusIcon, SearchIcon, WarningIcon } from "../icons";
import { LINK_NOTICE_MS, NOTICE_MS, useNoticeTimeout } from "../useNoticeTimeout";
import { NoticeToast, type Notice, type Notify } from "../NoticeToast";

const NO_MARKS: TrackMark[] = []; // 評価で絞り込まないとき（毎回同じものを渡し、一覧を作り直さない）

// プレイリストのページの、下の段（自分で作ったプレイリスト）の見出し
// 読むたびに今の言語にするため、関数にしてある
const madePlaylistsLabel = () => t("lib.myPlaylists");

// 表示する一覧（サイドバーで選ぶ）。`pl:` の後ろはプレイリストの ID。
type SourceKey = View;

export type PlayPlaylist = (id: string, action: CollectionAction, notify: Notify) => void;

type Props = {
  nowOpen: boolean; // 再生画面が手前にあるときは、裏の一覧を編集しない。
  active: boolean; // 操作できるか（隠れているあいだと、preview では、キー操作を受け取らない）
  preview?: boolean; // 戻る操作の間だけ、後ろに見せる画面か。描くだけで、キューや保存には触らない
  browse: BrowseState; // 一覧の見せ方。手前の画面と後ろの画面で共有する
  coverSeed: number; // 重ねて見せるジャケットを選ぶ乱数の種。ページを開くたびに変わる（見ている間は変えない。ちらつくため）
  baseUrl: string; // Mujica API の接続先（設定画面で保存したもの。変わったら読み直す）
  view: View; // 見ている一覧（サイドバーで選ぶ）
  detail: { album: string | null; artist: string | null; artistAlbumOnly?: true; genre: string | null; reflectionTab?: ReflectionTab; game?: GamePage };
  playRef?: Ref<PlayPlaylist>; // サイドバーのメニューから、プレイリストを再生する・キューに入れる
  onSelecting?: (selecting: boolean) => void; // 指の端末で、選び始めた・終えたことを知らせる
  onView: (view: View, options?: ViewOptions) => void; // 一覧や詳細を移る（アルバムを開く・プレイリストを消したときなど）
  onEditLyrics?: (id: string) => void; // 曲の歌詞の編集を開く（開けない幅では渡さない）
  searchSlot: HTMLElement | null; // 検索欄を置く場所（上部のバーの右）
  searchInHead?: boolean; // 検索欄を、上部のバーではなく一覧の見出し（ページ名の下）に置く（スマホ）
  headSlot: HTMLElement | null; // 一覧の見出しを置く場所（上部のバーのすぐ下。スクロールする本文の外）
  selectSlot: HTMLElement | null; // 「選択」ボタンを置く場所（指の端末。画面の右上）
  tabSlot: HTMLElement | null; // スマホの下のタブ。選んでいる間、操作の帯をここに重ねる
  overlaySlot: HTMLElement | null; // 本文の切り抜きの外で、アプリの寸法や配色を引き継ぐ場所
  footSlot: HTMLElement | null; // ステータスバーを置く場所（本文の下。スクロールする本文の外）
  reveal: { id: string; n: number; detail?: true } | null; // プレーヤーから曲やその詳細を開く
  searchAsk?: number; // 増えたら、検索欄へ移る（検索欄の無い画面で、検索のキーを押したとき）
  searchReset?: number; // 増えたら、検索語を消す（スマホで、今いるタブをもう一度押したとき）
  onOpenSettings: () => void;
  onOpenQiDrive: () => void;
  onOpenDeviceSync: () => void;
};

// 検索語を分けるページ（一覧の種類と、開いているアルバムなど）
const searchKeyOf = (view: View, ...detail: (string | null)[]) => JSON.stringify([view, ...detail.filter((key) => key !== null)]);

export function Library({ active, preview = false, browse, coverSeed, nowOpen, baseUrl, view, detail, onView, onEditLyrics, searchSlot, searchInHead = false, searchAsk = 0, searchReset = 0, headSlot, selectSlot, tabSlot, footSlot, overlaySlot, reveal, playRef, onSelecting, onOpenSettings, onOpenQiDrive, onOpenDeviceSync }: Props) {
  useI18n(); // 言語が変わったら描き直す
  const visiblePage = active || preview; // 見出しとステータスバーを描くか
  const {
    sorts, setSort: setPageSort, searches, setSearch, playlistQuery, setPlaylistQuery,
    libraryScope, setLibraryScope, markFilter, setMarkFilter, starFilter, setStarFilter, rowWindows,
  } = browse;
  const player = usePlayer();
  const { tracks: catalog, byId, playlists, demo, online, loading, serverError, playlistsFailed, deviceError, reload,
    listening, listeningScope, resolveMemory, marks, stars, seasonPins } = useLibrary();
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
  const searchKey = searchKeyOf(view, albumKey, artistKey, genreKey);
  const search = source === "home" || playlistIndex ? "" : searches[searchKey]?.settled ?? "";
  const searchInput = playlistIndex ? playlistQuery : searches[searchKey]?.input ?? "";
  // 開いた先（アルバム・プレイリストなど）の中で入れた検索語は、離れたら消す。次に開いたときは、いつも全曲を見せる
  const inDetail = view.startsWith("pl:") || view === "season" || albumKey !== null || artistKey !== null || genreKey !== null;
  useEffect(() => {
    if (preview || !inDetail) return;
    return () => setSearch(searchKey, "", true);
  }, [preview, inDetail, searchKey, setSearch]);
  function openPlaylist(id: string) {
    setSource(`pl:${id}`);
  }
  // 評価とスターでの絞り込みは、曲の一覧だけに適用する
  const filterable = source === "songs" && !searchPage;
  const onlyMarks = filterable ? markFilter : NO_MARKS;
  const onlyStars = filterable ? starFilter : null;
  const filtering = onlyMarks.length > 0 || onlyStars !== null;
  const [confirmDeleteMany, setConfirmDeleteMany] = useState<LibraryPlaylist[] | null>(null); // 選んだプレイリストをまとめて削除する前の、確認の窓に出すもの
  const [renameOnOpen, setRenameOnOpen] = useState(false); // 次に開くプレイリストで、すぐに名前を変えるか
  const [menu, setMenu] = useState<SongMenuTarget | null>(null); // 開いている曲のメニュー
  const [cardMenu, setCardMenu] = useState<GroupMenuTarget | null>(null); // タイルや行の右クリック・長押しのメニュー
  const [confirmRemove, setConfirmRemove] = useState<Track | null>(null); // ライブラリから外す前の、確認の窓に出す曲
  const [relink, setRelink] = useState<{ track: Track; result: RelinkCandidates } | null>(null); // 移動先の候補
  const [notice, showNotice] = useState<Notice | null>(null); // 操作の結果（少しすると消える）
  const setNotice = useCallback((text: string | null, playlistId?: string, undo?: () => void, failed?: boolean) => showNotice(text === null ? null : { text, playlistId, undo, failed }), []);
  const edits = useLibraryEdits(setNotice);
  const { busy } = edits;
  const downloads = useLibraryDownloads({ active, preview, baseUrl, setNotice });
  const { supportsDownloads, localPaths, downloadedIds, unsentIds, offlineMeta, setConfirmDropOffline } = downloads;
  const [flashId, setFlashId] = useState<string | null>(null); // 場所を見せた曲（少しのあいだ光らせる）
  const pendingReveal = useRef<string | null>(null); // 一覧を切り替えてから見せる曲
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false); // 曲の行をドラッグしているか
  const [picker, setPicker] = useState<PickerTarget | null>(null); // 曲を足すプレイリストの選択肢
  const [newPlaylistFor, setNewPlaylistFor] = useState<NewPlaylistTracks | "empty" | null>(null); // 新しく作るプレイリストの窓（入れる曲か、空のまま作るか）
  const [toolSlot, setToolSlot] = useState<HTMLElement | null>(null); // スマホの画面の右上で、「選択」の左に置く、プレイリストの操作
  const [addingTo, setAddingTo] = useState<string | null>(null); // 「曲を追加」の画面を開いているプレイリストの ID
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
  const [seasonTracks, setSeasonTracks] = useState<Track[] | null>(null); // 「季節の曲に追加…」で見ている曲
  // 別の一覧に移ったら、途中の確認を取り消す
  useEffect(() => setConfirmDeleteMany(null), [source, listeningScope]);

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
  const trackById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);
  const genreEdit = useGenreEdit(tracks, edits);
  const tracksOf = useCallback((trackIds: string[]) => trackIds.flatMap((id) => {
    const track = trackById.get(id);
    return track ? [track] : [];
  }), [trackById]);
  const recentIds = useMemo(
    () => [...new Set(recent.map((id) => byId.get(id)?.track.id ?? id))],
    [recent, byId],
  );
  useNoticeTimeout(notice, setNotice, notice?.failed, notice?.playlistId || notice?.undo ? LINK_NOTICE_MS : NOTICE_MS);

  // 表示する曲：プレイリストを選んでいれば、その並び順。それ以外は読み込んだ曲
  const playlistId = source.startsWith("pl:") ? source.slice(3) : null;
  const playlist = playlists.find((p) => p.id === playlistId) ?? null;
  const seasonPage = source === "season"; // 季節の曲のページ
  const discoveryAvailable = source === "home" || seasonPage;
  // おすすめ・季節の曲・まぜて再生の候補。自動で選ぶ場面なので、イマイチの曲は入れない
  const playableForDiscovery = useMemo(() => discoveryAvailable ? tracks.filter((track) => playable(track) && !marks.dislike.has(track.id)) : [],
    [discoveryAvailable, tracks, playable, marks.dislike]);
  const season = useSeason({ shown: source === "home" || seasonPage, candidates: playableForDiscovery, notify: setNotice });
  const { seasonal } = season;

  const scopeAvailable = !IS_PWA && !!baseUrl && (source === "songs" || source === "artists" || source === "albums" || source === "genres");
  const deviceOnly = scopeAvailable && libraryScope === "device";
  // 曲が絞り込まれている範囲を離れたら、その一覧に対する確認を閉じる。
  useEffect(() => {
    setConfirmDropOffline(null);
  }, [active, baseUrl, source, albumKey, artistKey, genreKey, deviceOnly, search]);

  // 検索する前の、この一覧の曲（絞り込みは済ませたもの）
  const ranged: Track[] = useMemo(() => {
    const order = pendingReorder && pendingReorder.playlistId === playlist?.id ? pendingReorder.ids : playlist?.track_ids;
    const list = order ? playlistTracks(tracks, order) : seasonPage ? seasonal?.tracks ?? [] : source.startsWith("pl:") ? [] : tracks;
    return list.filter((track) => (!deviceOnly || localPaths.has(track.id)) && onlyMarks.every((mark) => marks[mark].has(track.id)) && (!onlyStars || (onlyStars.exact ? stars.get(track.id) === onlyStars.count : (stars.get(track.id) ?? 0) >= onlyStars.count)));
  }, [tracks, playlist, pendingReorder, source, seasonPage, seasonal, deviceOnly, localPaths, onlyMarks, marks, onlyStars, stars]);
  const readings = useReadings(search);
  const visible = useMemo(() => matchTracks(ranged, search), [ranged, search, readings]); // eslint-disable-line react-hooks/exhaustive-deps
  const albums = useMemo(() => groupAlbums(visible), [visible]);
  // 表示する曲が０件になっても、開いているアルバムの名前とジャケットは残す。
  const album = useMemo(() => albumKey === null ? null
    : groupAlbums(tracks.filter((track) => albumKeyOf(track) === albumKey))[0] ?? null, [albumKey, tracks]);
  // 表に出す曲：アルバムを開いていれば、そのアルバムの曲だけ
  const pageKey = JSON.stringify([source, albumKey, artistKey, genreKey]); // 今のページ（一覧の種類と、開いているアルバムなど）
  // 並べ替えは、アルバムのほか（アルバムは収録順が自然なため）。プレイリストは、「標準」に戻すと自分で並べた順になる
  const sortable = source === "songs" || playlist !== null || seasonPage || (albumKey === null && (artistKey !== null || (source === "genres" && genreKey !== null)));
  const sort = sortable ? sorts[pageKey] ?? null : null;
  const setSort = (next: SetStateAction<Sort>) => setPageSort(pageKey, next);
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
  const composedFrom = album === null && !sort ? artistPage?.composedFrom ?? null : null; // 並べ替えたら、歌った曲と作曲した曲を分けない
  const shown: Track[] = useMemo(() => {
    if (searchPage && !search) return [];
    if (album !== null) return visible.filter((t) => `${t.albumArtist}\u0000${t.album}` === album.key);
    const list = artistPage ? artistPage.tracks : source === "genres" && genreKey !== null ? visible.filter((t) => inGenre(t.genre, genreKey)) : visible;
    if (sort) return sortTracks(list, sort, playsOf, (track) => stars.get(track.id) ?? 0);
    // ライブラリ全体の検索では、曲名の一致が強い順。プレイリストなどの中では、元の順のまま
    return source === "songs" && search ? byNameRank(list, (track) => track.title, search) : list;
  }, [searchPage, search, visible, album, artistPage, source, genreKey, sort, playsOf, stars]);
  // アーティストとジャンルのページで、曲の上に並べるアーティストとアルバム
  const sections = useMemo(() => {
    if (artistPage && artistKey !== null) return artistSections(artistPage.tracks, ranged, artistKey, !!detail.artistAlbumOnly);
    return source === "genres" && genreKey !== null ? genreSections(visible.filter((track) => inGenre(track.genre, genreKey)), ranged) : null;
  }, [artistPage, artistKey, detail.artistAlbumOnly, source, genreKey, visible, ranged]);
  const shownIds = useMemo(() => shown.map((t) => t.id), [shown]);
  // 検索の結果の上に出す、アーティストとアルバム
  const hits = useMemo(() => {
    if (source !== "songs" || !search) return null;
    const found = findHits(visible, ranged, search);
    return found.artists.length + found.albums.length > 0 ? found : null;
  }, [source, search, visible, ranged]);
  const [recents, rememberRecents] = useRecentSearches(searchPage ? search : "", shown.length > 0);
  // 今いるタブをもう一度押したら、検索語を消す（検索ページでは、そのまま入力を続けられるように、検索欄を選ぶ）
  useEffect(() => {
    if (!searchReset) return;
    setSearch(searchKey, "", true);
    setPlaylistQuery("");
    if (searchPage && searchInHead) searchRef.current?.focus();
  }, [searchReset]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (searchAsk) searchRef.current?.focus(); }, [searchAsk]);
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
  const noServerAndNothing = !!serverError && !(playlistIndex ? playlistSearch : search)
    && !deviceOnly && (showGrid ? gridCount === 0 : shown.length === 0);
  const covers = useCovers({ baseUrl, coverSeed, trackById, tracksOf });
  const { artOf, playlistCover } = covers;
  // 絞り込みも検索もしていない「曲」の一覧。まるごと流すと「全曲」の再生になる
  const allSongs = source === "songs" && !searchPage && !search.trim() && !deviceOnly && !filtering;
  const playback = useLibraryPlayback({
    baseUrl, artOf, playable, localPaths, season: seasonPage ? seasonal?.season.id : undefined, allSongs: allSongs ? shown : null, notify: setNotice,
  });
  const { toItems, toQueue, toPageQueue, playFrom, playInOrder, playCollection, queueTracks } = playback;

  // ゲームで出題に使う曲（ゲームを開いているときだけ作る。再生できる曲だけ）
  const gameTracks = useMemo<GameTrack[]>(() => source !== "game" ? [] : toQueue(tracks).map((q) => ({
    id: q.id, title: q.title, artist: q.artist, artists: artistNames(q.artist), album: q.album, genre: q.listening?.track.genre ?? "",
    durationSec: q.durationSec, art: q.art, src: q.src,
    heardAt: q.listening ? lastHeard.get(trackKey(q.listening.track)) : undefined, // アーティスト検定の「最近聴いた順」に使う
  })), [source, toQueue, tracks, lastHeard, byId]);
  // ゲームの曲の範囲に選べる、プレイリスト・アルバム・ジャンル（並びは、ライブラリの一覧と同じ）
  const gameGroups = useMemo<RangeGroup[]>(() => {
    if (source !== "game") return [];
    const arts = (ids: string[]) => ids.slice(0, 3).flatMap((id) => artOf(id, true) ?? []);
    return [
      ...playlists.map((p) => ({ kind: "playlist" as const, id: p.id, name: p.name, trackIds: p.track_ids, arts: arts(distinctCovers(tracksOf(p.track_ids))) })),
      ...groupAlbums(tracks).map((a) => ({ kind: "album" as const, id: a.key, name: a.title, artist: formatArtists(a.artist), trackIds: a.trackIds, arts: arts(a.coverTrackIds) })),
      ...groupGenres(tracks).map((g) => ({ kind: "genre" as const, id: g.genre, name: genreName(g.genre), trackIds: g.trackIds, arts: arts(g.coverTrackIds) })),
    ];
  }, [source, playlists, tracks, tracksOf, artOf]);
  const gameSearch = useMemo<GameSearch>(() => ({
    of: (list) => searches[`game:${list}`]?.input ?? "",
    set: (list, query) => setSearch(`game:${list}`, query, true),
  }), [searches, setSearch]);

  useResumeQueue({ preview, tracks, playable, supportsDownloads, toItems, coverOf: covers.coverOf });

  const trackForMemory = (memory: TrackMemory) => trackById.get(resolveMemory(memory) ?? "");
  const canReplay = (memory: TrackMemory) => {
    const track = trackForMemory(memory);
    return !!track && playable(track);
  };

  const openPastLists = () => setSource("reflection", { detail: { reflectionTab: "past" } });
  const currentList = playlists.find(({ id }) => id === MARK_LISTS.like);
  const currentTracks = useMemo(() => playlistTracks(tracks, currentList?.track_ids ?? []), [tracks, currentList]);
  const discovery = useMemo(() => source === "home" && listening.ready ? homeDiscovery(playableForDiscovery, listening.listens) : null,
    [source, playableForDiscovery, listening.ready, listening.listens]);
  const mixable = useMemo(() => listening.ready && currentTracks.some(playable) && outsidePlaylist(playableForDiscovery, currentTracks).length > 0,
    [listening.ready, currentTracks, playable, playableForDiscovery]);

  function playMixed() {
    const base = currentTracks.filter(playable);
    const candidates = discoveryTracks(currentTracks, playableForDiscovery, listening.listens,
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

  const { rows, setTable, showRow } = useRowWindow(pageKey,
    JSON.stringify([search, sort, deviceOnly, onlyMarks, onlyStars, baseUrl, !!detail.artistAlbumOnly]), rowWindows, shown.length);

  useImperativeHandle(playRef, () => (id, action, notify) => {
    const target = playlists.find((p) => p.id === id);
    if (target) playCollection(action, tracksOf(target.track_ids), notify);
  });

  // プレーヤーの曲名が押されたら、その曲を見せる。今の一覧に無ければ、検索を消して「曲」の一覧で探す
  useEffect(() => {
    if (!reveal) return;
    if (reveal.detail) {
      pendingReveal.current = null;
      detailTitle.current?.focus({ preventScroll: true });
      // 検索や端末フィルターで再生中の曲が隠れているときだけ絞り込みを解除する。
      if (!shown.some((t) => t.id === reveal.id)) {
        setSearch(searchKey, "", true);
        setLibraryScope("all");
      }
      return;
    }
    pendingReveal.current = reveal.id;
    if (!isShell && shown.some((t) => t.id === reveal.id) && !showGrid) return;
    setSearch(searchKeyOf("songs"), "", true);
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
  }, [reveal, shown, showGrid, rows.start, rows.end, source]);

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
    setRenameOnOpen(false);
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

  // 表とタイルが使う並びでグループをたどり、各グループ内の曲順も保つ。
  const groups = gridKind === "albums" ? sortedAlbums : gridKind === "artists" ? sortedArtists
    : gridKind === "genres" ? sortedGenres : null;
  const collectionTracks = useMemo(() => groups ? tracksOf([...new Set(groups.flatMap(({ trackIds }) => trackIds))]) : shown,
    [groups, shown, tracksOf]);
  const playableCount = useMemo(() => collectionTracks.filter(playable).length, [collectionTracks, playable]);
  // 全曲シャッフルだけはイマイチの曲を外す。検索やイマイチの絞り込み、アルバムの再生は明示した範囲を尊重する。
  const shuffleCount = allSongs ? collectionTracks.filter((track) => playable(track) && !marks.dislike.has(track.id)).length : playableCount;

  // まだキューが無ければ、下のプレーヤーからも今の一覧を再生できる。
  useEffect(() => {
    if (!preview) player.setIdleQueue(isShell || source === "playlists" ? [] : toPageQueue(collectionTracks), allSongs);
  }, [preview, player.setIdleQueue, source, toPageQueue, collectionTracks, allSongs]);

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
  const selectAll = () => (groupKind !== null ? selection.selectTiles(tileTracks.keys()) : selection.selectAll());
  useEffect(() => onSelecting?.(active && selecting), [active, selecting, onSelecting]);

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

  const deletablePlaylists = () => playlists.filter((p) => selectedTiles.has(p.id) && p.scope !== "personal");
  // ===== プレイリスト =====

  // 並べ替えられるのは、プレイリストを本来の順で見ているときだけ（検索中や並べ替え中は、入れる場所が分からなくなるため）
  const orderable = !!playlist?.writable && !search && !sort;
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
    edits.removeFrom(playlist, selectedIds);
    clearSelection();
  }

  // 選んだものを外す・削除する操作（選択中の帯の「…」）。最初からあるプレイリスト（いいね・お気に入り）は消せないので、数えない
  function selectionRemovals(): MenuEntry[] {
    if (playlist?.writable) return [{ kind: "item", label: t("lib.removeFromPlaylist"), danger: true, dopa: "remove", disabled: busy, onSelect: removeSelectedFromPlaylist }];
    const deletable = groupKind === "playlists" ? deletablePlaylists() : [];
    return deletable.length === 0 ? [] : [{ kind: "item", label: t("lib.deletePlaylistsMenu", { count: deletable.length }), danger: true, dopa: "remove", disabled: busy,
      onSelect: () => setConfirmDeleteMany(deletable) }];
  }

  const canEdit = active && !nowOpen && !busy;
  useLibraryKeys({
    enabled: active && !isShell,
    searchRef,
    onSelectAll: () => { if (!showGrid) selection.selectAll(); },
    onDeletePlaylists: canEdit && groupKind === "playlists" && deletablePlaylists().length > 0 ? () => setConfirmDeleteMany(deletablePlaylists()) : null,
    onRemoveSongs: canEdit && playlist?.writable && !loading && selectedIds.length > 0 && !dragging ? removeSelectedFromPlaylist : null,
  });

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
      run: (at) => setPicker({ ...at, ids: list.map((track) => track.id) }),
    }],
  });

  function queueSelected(next: boolean) {
    if (queueTracks(shown.filter((t) => selected.has(t.id)), next)) clearSelection();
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

  // 曲の一覧から、その曲のアルバムやアーティストのページへ
  const openAlbumOf = (track: Track) => onView("albums", { detail: { album: albumKeyOf(track) } });
  const openArtist = (artist: string) => onView("artists", { detail: { artist } });

  // 「…」ボタンや右クリックで、その曲のメニューを開く
  function openMenu(e: MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();
    // 「…」ボタンなら、ボタンの左下に開く。右クリックなら、押した位置に開く
    const button = (e.target as HTMLElement).closest("button");
    const many = selectedIds.length > 1 && selected.has(id); // 選んでいる曲の上なら、選んだ曲すべてのメニュー
    if (button) {
      const r = button.getBoundingClientRect();
      setMenu((cur) => (cur?.opener === button ? null : { id, x: r.right - 220, y: r.bottom + 4, opener: button, many }));
    } else {
      setMenu({ id, x: e.clientX, y: e.clientY, many });
    }
  }

  const menuTrack = menu ? (tracks.find((t) => t.id === menu.id) ?? null) : null;
  const shownSec = shown.reduce((sum, t) => sum + t.durationSec, 0);

  // フックは、下の早い return より前で呼ぶ（画面を移ったときに呼ぶ数が変わると、画面が落ちる）
  const artistFace = useMemo(() => {
    if (artistKey === null) return undefined;
    // 並べ替えや検索で絵が変わらないように、そのアーティストの全曲から選ぶ。歌った曲を優先する
    const { tracks: all, composedFrom: sung } = artistPageTracks(tracks, artistKey, !!detail.artistAlbumOnly);
    return artistCover(all.slice(0, sung ?? all.length), artistKey) ?? artistCover(all, artistKey);
  }, [tracks, artistKey, detail.artistAlbumOnly]);

  if (source === "game") {
    return (
      <>
        <Game preview={preview} tracks={gameTracks} groups={gameGroups} search={gameSearch} scope={listeningScope} headSlot={visiblePage ? headSlot : null} loading={loading} offline={!!serverError}
          page={detail.game ?? GAME_HOME} onPage={(page, up) => onView("game", { detail: { game: page }, up })} notify={setNotice} />
        {/* 「表示」は付けない（移ると、結果の画面が閉じるため） */}
        {active && overlaySlot && notice && createPortal(<NoticeToast notice={{ ...notice, playlistId: undefined }} openId={null} onOpen={openPlaylist} onClose={() => setNotice(null)} />, overlaySlot)}
      </>
    );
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
        {active && overlaySlot && notice && createPortal(<NoticeToast notice={{ ...notice, playlistId: undefined }} openId={null} onOpen={openPlaylist} onClose={() => setNotice(null)} />, overlaySlot)}
      </>
    );
  }

  const collectionPlayback = (
    <CollectionPlayback key={JSON.stringify([source, albumKey, artistKey, genreKey, gridKind === "artists" ? albumArtistsOnly : detail.artistAlbumOnly])}
      canPlay={playableCount > 0} canShuffle={allSongs ? shuffleCount > 0 : shuffleCount > 1} onAction={(action) => playCollection(action, collectionTracks)} />
  );
  const noAlbumArtistMatches = gridKind === "artists" && albumArtistsOnly && visible.length > 0 && artists.length === 0;
  const emptyPlaylist = !!playlist && playlist.track_ids.length === 0 && !search;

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
  // 探す範囲を、検索欄に書く
  const searchHint = playlistIndex ? "lib.searchPlaylists" : source === "songs" || source === "home" ? "lib.searchPlaceholder"
    : inDetail || playlist || seasonPage ? "lib.searchHere" : source === "albums" ? "lib.searchAlbums" : source === "genres" ? "lib.searchGenres" : "game.searchArtist";
  const searchTools = (
    <div className="lib-topbar-tools">
      {scopeControl}
      <form className="lib-search" role="search" onSubmit={(event) => {
        event.preventDefault();
        const term = searchInput.trim();
        if (!term || playlistIndex) return;
        setSearch(searchKey, searchInput, true);
      }}>
        <button type="submit" className="lib-search-submit" aria-label={t("lib.search")} title={t("lib.search")} disabled={!searchInput.trim()}>
          <SearchIcon />
        </button>
        <input
          ref={searchRef}
          type="search"
          placeholder={t(shortSearchHint && !playlistIndex ? "lib.search" : searchHint)}
          aria-label={t(searchHint)}
          value={searchInput}
          onChange={(e) => {
            if (playlistIndex) return setPlaylistQuery(e.target.value);
            // ホームには絞り込む一覧が無いので、入力を始めたら「曲」に移って探す
            if (source === "home") setSource("songs");
            setSearch(source === "home" ? searchKeyOf("songs") : searchKey, e.target.value);
          }}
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
  const albumStack = album ? covers.albumHeadStack(album) : [];
  const artistArt = artistFace ? artOf(artistFace.id, true) : null;
  const seasonCover = seasonPage && seasonal ? playlistCover(seasonal.season.id, seasonal.tracks.map((track) => track.id)) : null; // 季節の曲のページの見出しの絵
  // 曲の行に出す評価。押すとこの一覧から曲が消えるものは出さない（押し間違いで、確認も無く外れるため。外すのは「…」のメニューから）
  const listedMarks = playlist ? MARK_CHOICES.filter((mark) => MARK_LISTS[mark] === playlist.id) : onlyMarks;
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
    : sortable ? songSortModel(sort, setSort) : null;
  const sortControl = sortModel && <SortControl key={`sort ${pageKey}`} model={sortModel} />;
  const albumArtistsChip = (
    <button type="button" className={albumArtistsOnly ? "lib-filter-chip on" : "lib-filter-chip"} aria-pressed={albumArtistsOnly} onClick={toggleAlbumArtists}>
      {t("lib.albumArtistsOnly")}
    </button>
  );
  const clearFilter = () => {
    setMarkFilter([]);
    setStarFilter(null);
  };
  const filterControl = filterable && (
    <FilterControl key={`filter ${pageKey}`} marks={markFilter} stars={starFilter} count={shown.length} onMarks={setMarkFilter} onStars={setStarFilter} onClear={clearFilter} />
  );

  // タイルの右クリックのメニュー（再生のしかたと、端末への保存）
  function openCardMenu(event: MouseEvent, trackIds: string[], label: string, playlistId?: string) {
    event.preventDefault();
    setCardMenu({ x: event.clientX, y: event.clientY, trackIds, label, playlistId });
  }
  // 指の端末：タイルや行を長押しすると、右クリックと同じメニューを開く。選んでいるあいだは、押したときと同じく追加・解除
  function holdGroup(at: HoldPoint, key: string, trackIds: string[], label: string) {
    if (selecting) toggleTile(key);
    else setCardMenu({ ...at, key, trackIds, label, playlistId: groupKind === "playlists" ? key : undefined });
  }
  function holdCard(event: ReactPointerEvent<HTMLElement>, key: string, trackIds: string[], label: string) {
    longPress.start(event, (at) => holdGroup(at, key, trackIds, label), ".lib-card-actions");
  }
  const tileActions: TileActions = {
    selected: selectedTiles, mark: tileMark, onClick: selectTile, onMenu: (e, trackIds, label, key) => openCardMenu(e, trackIds, label, groupKind === "playlists" ? key : undefined), onHold: holdCard, onPlay: (ids) => playInOrder(tracksOf(ids)), downloads,
  };
  // 曲の一覧の上に出すタイルの操作。まとめて選ぶ対象にはしない（選ぶのは、下の曲）
  const shelfActions: TileActions = {
    ...tileActions, selected: new Set(), mark: () => null, onClick: () => {},
    onHold: (e, _key, trackIds, label) => longPress.start(e, (at) => setCardMenu({ ...at, trackIds, label }), ".lib-card-actions"),
  };
  // プレイリストの名前の変更・複製・削除。名前は、開いたページの見出しで変える
  function cardEditEntries(): MenuEntry[] {
    const target = playlists.find((p) => p.id === cardMenu?.playlistId);
    return target ? playlistEditEntries(target, busy || loading, {
      onRename: () => { setRenameOnOpen(true); openPlaylist(target.id); },
      onDuplicate: () => void edits.duplicate(target),
      onDelete: () => setConfirmDeleteMany([target]),
    }) : [];
  }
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
      {visiblePage && selectSlot && createPortal(
        <>
          {searchInHead && playlist && <div className="page-tools" ref={setToolSlot} hidden={selecting} />}
          {TOUCH && !isShell && !(searchPage && !search) && (groupKind !== null ? gridCount > 0 : !showGrid && shown.length > 0) && (
            <>
              {selecting && <button type="button" className="select-start" onClick={selectAll}>{t("lib.selectAll")}</button>}
              <button type="button" className="select-start" onClick={selecting ? clearSelection : selection.start}>{t(selecting ? "lib.clearSelection" : "lib.select")}</button>
            </>
          )}
        </>,
        selectSlot,
      )}

      {/* 一覧の見出しと、表の列見出しの置き場所。スクロールする本文の外（上部のバーのすぐ下）に描く */}
      {visiblePage && browseTitle && headSlot && createPortal(
        <>
          <header className={gridKind && gridKind !== "home" ? "lib-browse-head over-grid" : "lib-browse-head"}>
            <div className={gridKind === "artists" && !searchInHead ? "lib-browse-title lib-artist-browse-title" : "lib-browse-title"}>
              <h1 className="page-title">{browseTitle}</h1>
              {gridKind === "artists" && !searchInHead ? (
                <div className="lib-artist-tools">
                  {sortControl}
                  {albumArtistsChip}
                </div>
              ) : playlistIndex ? searchInHead && madePlaylists.length > 0 && sortControl : !(searchPage && !search) && <>{filterControl}{sortControl}</>}
            </div>
            {!playlistIndex && !(searchPage && !search) && collectionPlayback}
            {gridKind === "artists" && searchInHead && <div>{albumArtistsChip}</div>}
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
          <span>{t(IS_PWA ? "srv.unreachable" : "lib.serverUnreachable")}</span>
          <button type="button" className="link" disabled={loading} onClick={reload}>{t("lib.reload")}</button>
          <button type="button" className="link" onClick={onOpenSettings}>{t("lib.connectionSettings")}</button>
        </div>
      )}
      {playlistsFailed && !serverError && (
        <div className="banner" role="status">
          <span>{t("lib.playlistsFailed")}</span>
          <button type="button" className="link" disabled={loading} onClick={reload}>{t("lib.reload")}</button>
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
        // key：別のプレイリストに移ったら、途中の名前の変更や確認を取り消す
        <PlaylistHead key={`${listeningScope} ${playlist.id}`} playlist={playlist} renaming={renameOnOpen} cover={playlistCover(playlist.id, playlist.track_ids)} trackIds={shownIds} length={listLength}
          empty={emptyPlaylist} playback={<>{collectionPlayback}{sortControl}</>} downloads={downloads} edits={edits} toolSlot={toolSlot}
          onAddSongs={() => setAddingTo(playlist.id)} onPast={openPastLists}
          // 消したプレイリストのページが、戻る先に残らないよう置き換える
          onDeleted={() => setSource("playlists", { replace: true })} />
      )}

      {seasonPage && seasonal && (
        <DetailHead artClass={seasonCover?.stacked ? "pl stack" : "pl"} art={seasonCover?.node ?? <NoteIcon />} trackIds={shownIds} dragLabel={seasonHeading(seasonal)}
          title={<h2 className="lib-head-title"><MarqueeLabel className="lib-head-label" text={seasonHeading(seasonal)} /></h2>}
          sub={listLength}>
          {collectionPlayback}{sortControl}
        </DetailHead>
      )}

      {album && (
        <DetailHead artClass={albumStack.length > 1 ? "stack" : ""}
          art={albumStack.length > 1 ? <CoverStack stack={albumStack} seed={coverSeed} salt={album.key} />
            : albumArt ? <img src={albumArt} alt="" /> : <NoteIcon />}
          trackIds={shownIds} dragLabel={album.title} kind={t("sort.album")} title={detailHeading(album.title)}
          sub={`${formatArtists(album.artist)} ・ ${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}
        </DetailHead>
      )}

      {source === "artists" && artistKey !== null && (
        <DetailHead artClass="round" art={artistArt ? <img src={artistArt} alt="" /> : <span className="lib-initial">{[...artistKey][0]}</span>}
          trackIds={shownIds} dragLabel={artistKey}
          kind={t(detail.artistAlbumOnly ? "lib.albumArtistKind" : composedFrom === 0 ? "lib.composerKind" : "sort.artist")} title={detailHeading(artistKey)}
          sub={`${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}{sortControl}
        </DetailHead>
      )}

      {source === "genres" && genreKey !== null && (
        <DetailHead artClass={genreHue(genreKey) === null ? "genre none" : "genre"}
          artStyle={genreHue(genreKey) === null ? undefined : ({ "--genre-hue": genreHue(genreKey) } as CSSProperties)}
          art={<NoteIcon />} trackIds={shownIds} dragLabel={genreName(genreKey)}
          kind={t("sort.genre")} title={<div className="lib-detail-title"><h2 className="lib-head-title">{genreName(genreKey)}</h2></div>}
          sub={`${songCount} ・ ${formatTotal(shownSec)}`}>
          {collectionPlayback}{sortControl}
        </DetailHead>
      )}

      {/* ===== 移動先の候補（「移動先を探す」を選んだとき） ===== */}
      {relink && <RelinkPanel key={relink.track.id} title={relink.track.title} result={relink.result} busy={busy}
        onPick={(path) => void edits.relinkTo(relink.track.id, path).then((ok) => { if (ok) setRelink(null); })} onClose={() => setRelink(null)} />}

      {/* ===== ホーム ===== */}
      {gridKind === "home" && (
        <LibraryHome albums={albums} tracks={visible} recentIds={recentIds} lastHeard={lastHeard} playingId={playingId} seasonal={seasonal}
          likes={currentTracks} discovery={discovery} playback={playback} artOf={artOf} playable={playable} coverSeed={coverSeed}
          onMix={mixable ? playMixed : null} onView={onView}
          onMenu={openCardMenu} onHold={(e, trackIds, label) => longPress.start(e, (at) => setCardMenu({ ...at, trackIds, label }), ".lib-album-play")} />
      )}

      {/* ===== 一覧：プレイリストの上の段（いいね・お気に入り）と、作ったプレイリストの見出し。タイルでも表でも同じ ===== */}
      {playlistIndex && pinnedPlaylists.length > 0 && <div className="lib-mark-cards">{playlistTiles(pinnedPlaylists)}</div>}
      {playlistIndex && (madePlaylists.length > 0 || !playlistSearch) && (
        // 並び順が効くのは、この下だけなので、ページ名の横ではなく、ここに置く
        <div className="lib-pl-made-head">
          <h2 className="lib-pl-made-title">{madePlaylistsLabel()}</h2>
          {!searchInHead && madePlaylists.length > 0 && sortControl}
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
            onMenu={(e, row) => openCardMenu(e, row.trackIds, row.title, kind === "playlists" ? row.key : undefined)}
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

      {hits && !showGrid && (
        <SearchHits {...hits} artOf={artOf} onArtist={openArtist} onAlbum={(key) => onView("albums", { detail: { album: key } })}
          onMenu={openCardMenu} onHold={(e, trackIds, label) => longPress.start(e, (at) => setCardMenu({ ...at, trackIds, label }))} />
      )}

      {sections && (
        <CollectionSections key={pageKey} sections={sections} page={pageKey} shelves={browse.shelves} artOf={artOf} coverSeed={coverSeed} actions={shelfActions}
          onArtist={openArtist} onAlbum={(key) => onView("albums", { detail: { album: key } })} />
      )}

      {/* ===== 一覧：ジャケットの並び、または曲の表 ===== */}
      {playlistIndex || gridKind === "home" || gridKind === "artists" || gridKind === "genres" || (gridKind === "albums" && !groupTiles) ? null : showGrid ? (
        <div className="lib-albums" style={tileStyle}>
          {sortedAlbums.map((a) => <AlbumTile key={a.key} album={a} artOf={artOf} coverSeed={coverSeed} actions={tileActions} onOpen={setAlbumKey} />)}
        </div>
      ) : (
        shown.length > 0 && (
          <TrackTable key={source} tracks={shown} drawn={rows} onTable={setTable}
            frameRef={setTableFrame} width={tableWidth} thumbSize={source === "songs" ? thumbSize.songs : undefined}
            inAlbum={album !== null} composedFrom={composedFrom} headInto={browseTitle && !hits ? colHead : null} sort={sortable ? { value: sort, set: setSort } : undefined}
            listedMarks={listedMarks} flashId={flashId} menuId={menu?.id ?? null}
            artOf={artOf} playable={playable} onPlay={(i) => playFrom(shown, i)} onMenu={openMenu} onAlbum={openAlbumOf} onArtist={openArtist} swipeActions={swipeActions} notify={setNotice}
            selected={selected} selectedIds={selectedIds} selecting={selecting} onRowClick={selection.clickRow} onShowRow={showRow} onToggle={selection.toggle}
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
        <SearchStart recents={recents} onRecents={rememberRecents} onPick={(term) => setSearch(searchKey, term, true)}
          genres={startGenres} artOf={artOf} onOpenGenre={(genre) => onView("genres", { detail: { genre } })} />
      )}
      {!searchStart && !loading && (!error || (playlistIndex && !noServerAndNothing) || (deviceOnly && !deviceError)) && (showGrid ? gridCount === 0 : shown.length === 0) && (
        <LibraryEmpty source={source} playlist={playlist} search={search} playlistSearch={playlistSearch} filtering={filtering} noAlbumArtists={noAlbumArtistMatches}
          deviceOnly={deviceOnly} hasServer={!!baseUrl} busy={busy} onClearFilter={clearFilter} onAllArtists={toggleAlbumArtists} onShowAll={() => setLibraryScope("all")}
          onAddSongs={() => playlist && setAddingTo(playlist.id)} onPlaylists={() => setSource("playlists", { replace: true })}
          onOpenQiDrive={onOpenQiDrive} onOpenDeviceSync={onOpenDeviceSync} />
      )}
      {loading && !serverError && tracks.length === 0 && <div className="lib-loading">{t("lib.loading")}</div>}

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
          onAddSeason={() => setSeasonTracks(tracksOf(selectedIds))} genreEntries={genreEdit.entries(tracksOf(selectedIds))}
          onPick={(at) => setPicker((cur) => (cur ? null : { ...at, ids: selectedIds }))} />
      )}
      {picker && (
        <PlaylistPicker at={picker} currentId={playlist?.id ?? null} unsentIds={unsentIds} busy={busy || loading} onClose={() => setPicker(null)}
          onNew={() => setNewPlaylistFor({ ids: picker.ids, label: t("common.songCount", { count: picker.ids.length }) })}
          onAdd={(p) => {
            const { x, y, ids } = picker;
            void edits.addTo(p, ids).then((count) => {
              // D.P.G.K.モード：入ったプレイリストの行へ、曲が飛んでいく。スマホは行が見えていないので、ライブラリのタブへ
              const row = document.querySelector('.tabbar [data-tab="library"]') ?? document.querySelector(`.side [data-playlist-id="${CSS.escape(p.id)}"]`);
              if (count) burstDopaGlitter({ kind: "add", x, y, row, label: tracksLabel(tracksOf(ids)), count });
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

      <LibraryDownloads active={active} baseUrl={baseUrl} downloads={downloads} heardAt={heardAt} />

      {menu?.many && (
        <SelectionMenu at={menu} onAddSeason={() => setSeasonTracks(tracksOf(selectedIds))} genreEntries={genreEdit.entries(tracksOf(selectedIds))} ids={selectedIds} busy={busy} downloads={downloads} notify={setNotice} onClear={clearSelection} onQueue={queueSelected}
          removals={selectionRemovals()} onPick={() => setPicker({ x: menu.x, y: menu.y, ids: selectedIds })} onClose={closeMenu} />
      )}
      {menu && !menu.many && menuTrack && (
        <SongMenu at={menu} track={menuTrack} playlist={playlist} byGrip={gripShown || !!sort} playable={playable(menuTrack)} toQueue={toQueue} downloads={downloads} edits={edits} notify={setNotice}
          onSelect={() => selection.startWith(menuTrack.id)} onPick={() => setPicker({ x: menu.x, y: menu.y, ids: [menuTrack.id] })}
          onInfo={() => setInfo(menuTrack)} onEditLyrics={onEditLyrics && (() => onEditLyrics(menuTrack.id))} onAddSeason={() => setSeasonTracks([menuTrack])} onLeaveSeason={seasonPage ? () => season.remove(menuTrack) : null}
          onAlbum={album ? null : () => openAlbumOf(menuTrack)} onArtist={openArtist}
          onRelink={() => findCandidates(menuTrack)} onUnregister={() => setConfirmRemove(menuTrack)} onClose={closeMenu} />
      )}
      {cardMenu && (
        <GroupMenu at={cardMenu} edit={cardMenu.playlistId === undefined ? genreEdit.entries(tracksOf(cardMenu.trackIds)) : cardEditEntries()} tracks={tracksOf(cardMenu.trackIds)} downloads={downloads} onPlay={playCollection} onSelect={selection.startWithTile} onClose={() => setCardMenu(null)} />
      )}

      {/* 本文の折りたたみで、画面全体に出す窓や通知が切れないようにする。 */}
      {active && overlaySlot && createPortal(
        <>
          {/* 操作の結果（少しすると消える） */}
          {notice && (
            <NoticeToast notice={notice} onClose={() => setNotice(null)} openId={playlist?.id ?? null} onOpen={(id) => {
              setNotice(null);
              openPlaylist(id);
            }} />
          )}
          {/* 棚から外したあとの通知。押すと元に戻す */}
          {season.undo && !notice && (
            <div className="toast" role="status">
              {season.undo.text}
              <button type="button" className="link" onClick={season.undo.run}>{t("season.undo")}</button>
            </div>
          )}
          {seasonTracks && (
            <SeasonPicker tracks={seasonTracks} pins={seasonPins} onClose={() => setSeasonTracks(null)}
              onApply={(choices) => { season.apply(seasonTracks, choices); setSeasonTracks(null); }} />
          )}

          {genreEdit.dialog}

          {playlist && addingTo === playlist.id && (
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
          {info && (
            <TrackInfo
              track={info}
              where={demo ? "demo" : byId.get(info.id)?.server ? "server" : "device"}
              offline={localPaths.has(info.id)}
              // サーバーの曲で、つながっているときだけ、ファイルから情報を更新できる（ふだんは、ファイルの変更を自動で見つけて更新する）
              onRefresh={!demo && byId.get(info.id)?.server && online ? () => { const id = info.id; setInfo(null); void edits.rescan(id); } : undefined}
              onEditGenre={(() => {
                const open = genreEdit.opener([info]);
                return open && (() => { setInfo(null); open(); });
              })()}
              refreshing={busy}
              savedQuality={(() => {
                const meta = (downloadedIds.get(info.id) ?? []).map((id) => offlineMeta.get(id)).find(Boolean);
                return meta ? `${QUALITY_LABELS[meta.quality]}${meta.origin === "smart" ? t("lib.autoSavedSuffix") : ""}` : undefined;
              })()}
              onClose={() => setInfo(null)}
            />
          )}
        </>,
        overlaySlot,
      )}
    </div>
  );
}
