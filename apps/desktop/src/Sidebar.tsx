// サイドバー。音楽アプリとして「聴くもの」だけを並べる。
//   ホーム：開いてすぐ聴き始められる入口
//   ライブラリ：曲・アルバム・アーティスト・ジャンル
//   プレイリスト：一覧と「＋」。曲・アルバム・アーティストのジャケットを落とすと追加できる。
//     プレイリスト自身は、つかんで動かして並べ替える（サーバーのものだけ）。右クリックか「…」で、名前の変更・複製・削除
//   下：取り込み中の進み具合（あるときだけ）と設定
// 接続先・取り込み状況・音楽フォルダなどの管理は、すべて設定の中に置く。
import type { Screen } from "./place";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { useEscape } from "./useEscape";
import { createPortal } from "react-dom";
import { useLibrary, readTrackDrag, PLAYLIST_MIME, TRACKS_MIME, type View } from "./library/LibraryContext";
import type { LibraryPlaylist } from "./library/catalog";
import type { CollectionAction } from "./screens/CollectionPlayback";
import { playEntries, playlistEditEntries } from "./screens/LibraryMenus";
import { CoverStack } from "./screens/AlbumStack";
import { TrackMenu, type MenuEntry } from "./screens/TrackMenu";
import { useLibraryEdits } from "./screens/useLibraryEdits";
import { ConfirmDialog } from "./screens/ConfirmDialog";
import type { ImportJob } from "./qiDrive/client";
import { jobTarget, progressRatio, progressText } from "./screens/jobs";
import { appendTrackIds, coverUrl, moveBefore, moveTrackId, playlistNameError, sortByOrder, uniquePlaylistName } from "./screens/libraryData";
import { MarqueeLabel } from "./MarqueeLabel";
import { TOUCH } from "./device";
import { isComposingKey } from "./keyboard";
import "./player/QueueGrip.css";
import { useGripHold } from "./player/useGripHold";
import { AlbumIcon, ArtistIcon, ChevronRightIcon, GameIcon, GearIcon, GenreIcon, GridIcon, HeartIcon, ThumbsUpIcon, HistoryIcon, HomeIcon, ImportIcon, MoreIcon, NoteIcon, PlaylistIcon, PlusIcon } from "./icons";
import { burstDopaGlitter, snapshotForDopa } from "./dopagakiBus";
import { t, useI18n } from "./i18n";
import { notifyFailure, undoWith, type Notify } from "./NoticeToast";
import type { MessageKey } from "./i18n/messages";
import { describeError } from "./qiDrive/errors";
import { startDragReorder } from "./dragReorder";
import { OverlayScrollbar } from "./OverlayScrollbar";

// ライブラリの項目。「広い（人・まとまり）→ 狭い（1 曲）」の順に並べる。
// アーティスト → アルバムは掘り下げる向き、ジャンルは別の切り口、いちばん細かい「曲」は最後
const LIBRARY: { view: View; label: MessageKey; icon: ReactNode }[] = [
  { view: "artists", label: "nav.artists", icon: <ArtistIcon className="ic" /> },
  { view: "albums", label: "nav.albums", icon: <AlbumIcon className="ic" /> },
  { view: "genres", label: "nav.genres", icon: <GenreIcon className="ic" /> },
  { view: "songs", label: "nav.songs", icon: <NoteIcon className="ic" /> },
];

const RAIL_COVERS = 3; // 重ねるジャケットの枚数。この大きさでは、これより多いと縁が線の束になって読めない
// たたんだ列の上でこの時間とどまったら、名前の読める幅に広げる。端を通り過ぎただけ・アイコンを押しただけでは広げない
const PEEK_OPEN_MS = 300;
const PEEK_CLOSE_MS = 200; // 少しはみ出しただけでは閉じない
// キーボードで移動中の項目。名前の欄は数えない（欄が消えても、フォーカスが外れた知らせが来ないブラウザーがあり、閉じなくなる。入力中かは別に見る）
const KEYBOARD_FOCUS = ":focus-visible:not(input)";

type Props = {
  screen: Screen; // 表示中の画面
  onView: (view: View) => void;
  onSettings: () => void;
  onPlay: (id: string, action: CollectionAction) => void; // プレイリストを再生する・キューに入れる
  onImportJobs: () => void; // 取り込みの進み具合から「取り込み状況を開く」
  serverDown: boolean; // 接続先につながらないか
  importing: ImportJob[]; // 作業中の取り込み
  notify: Notify; // 操作の結果を知らせる
  railCollapsed: boolean; // アイコンの列にたたんでいるか（一時的に広げている間も true）
  onPeek: (open: boolean) => void; // たたんだまま、本文に重ねて一時的に広げる・戻す
  brand: ReactNode; // 上端のロゴと開閉ボタン（App が持つ）
};

export function Sidebar({ screen, onView, onSettings, onPlay, onImportJobs, serverDown, importing, notify, railCollapsed, onPeek, brand }: Props) {
  useI18n(); // 言語が変わったら描き直す
  const settingsLabel = t(serverDown ? "nav.settingsServerDown" : "nav.settings");
  const { api, playlists, addToPlaylist, loading, byId, baseUrl, online } = useLibrary();
  // プレイリストの顔：ジャケットが何種類もあれば、ほかの場所と同じように重ねる。いつも見えている場所なので、
  // 開くたびに選び直さず、先頭から出てきた順に使う（場所と絵で覚えられるように）
  const covers = useMemo(() => new Map(playlists.flatMap((p) => {
    if (!baseUrl || !online || p.scope === "personal") return [];
    const kinds = new Map<string, string>(); // 絵の見分け → URL
    for (const id of p.track_ids) {
      const server = byId.get(id)?.server;
      const kind = server?.cover_hash ?? id;
      if (server?.has_cover && !kinds.has(kind)) kinds.set(kind, coverUrl(baseUrl, server.id, server.cover_hash ?? undefined, 160));
      if (kinds.size === RAIL_COVERS) break;
    }
    return kinds.size ? [[p.id, [...kinds.values()]] as [string, string[]]] : [];
  })), [playlists, byId, baseUrl, online]);
  // 並べ替えの対象：サーバーのプレイリスト（端末だけのものは、作った順のまま下に並ぶ）
  const sharesOrder = (p: LibraryPlaylist) => p.scope === "server" || p.scope === "demo";
  const [creating, setCreating] = useState(false); // 新しいプレイリストの名前を入力中か
  const [newName, setNewName] = useState("");
  const [newTracks, setNewTracks] = useState<string[]>([]); // 曲を運んで作るとき、新しいプレイリストに入れる曲（名前を決めてから作る）
  const [busy, setBusy] = useState(false);
  const edits = useLibraryEdits(notify);
  const [dropOn, setDropOn] = useState<string | null>(null); // 曲を落とそうとしているプレイリスト
  const stopReorder = useRef<(() => void) | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null); // 指の取っ手でつかんでいるプレイリスト
  const [insertAt, setInsertAt] = useState<{ id: string; after: boolean } | null>(null); // 指で離すと入る位置
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const orderable = (p: LibraryPlaylist) => sharesOrder(p) && p.writable && !loading && !pendingOrder;
  const orderIds = playlists.filter(sharesOrder).map((p) => p.id);
  const displayedPlaylists = pendingOrder
    ? sortByOrder(playlists, [...playlists.filter((p) => p.scope === "personal").map((p) => p.id), ...pendingOrder])
    : playlists;
  const [menu, setMenu] = useState<{ id: string | null; x: number; y: number } | null>(null); // id が null なら一覧末尾の余白のメニュー
  const newPlaylistInput = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState<LibraryPlaylist | null>(null); // 削除の確認の窓に出すプレイリスト
  const [renameId, setRenameId] = useState<string | null>(null); // 名前を書き換え中のプレイリスト
  const [renameText, setRenameText] = useState("");
  const renaming = useRef<string | null>(null); // 書き換え中のプレイリスト（Enter・Esc・フォーカスが外れたときに、保存が二重に走らないための印）
  const [popOpen, setPopOpen] = useState(false); // 取り込みの進み具合の小さな窓
  useEscape(() => setPopOpen(false), { active: popOpen, modal: false });
  const [dragging, setDragging] = useState(false); // 曲（アルバムなども含む）をつかんで運んでいる最中か
  const revealTimer = useRef<number | undefined>(undefined);
  const [dropNew, setDropNew] = useState(false); // 何も無いところ（新しいプレイリストの場所）の上に運んでいるか
  const droppedAt = useRef<{ x: number; y: number } | null>(null); // 曲を落として新しいプレイリストを作るとき、落とした場所（演出に使う）

  // 曲を運び始めたら「ここに落とすと新しいプレイリスト」の場所を出し、終わったら消す
  useEffect(() => {
    const start = (e: globalThis.DragEvent) => {
      if (e.dataTransfer?.types.includes(TRACKS_MIME)) setDragging(true);
    };
    const end = () => {
      cancelReveal();
      setDragging(false);
      setDropNew(false);
      setDropOn(null); // どの落とし先の強調も、ドラッグが終わったら必ず消す
      stopReorder.current?.();
      stopReorder.current = null;
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      stopReorder.current?.();
      cancelReveal();
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);

  // たたんだ列を、マウスを乗せている間・キーボードで中を移動している間・曲を運んでいる間だけ、本文に重ねて広げる。
  const aside = useRef<HTMLElement>(null);
  const [peek, setPeek] = useState(false);
  const [inside, setInside] = useState(false); // マウスかキーボードのフォーカスが中にあるか
  // 名前の入力中やメニューを出している間は、マウスが外れても閉じない
  const held = dragging || creating || renameId !== null || menu !== null || popOpen || confirmDelete !== null;
  useEffect(() => {
    const el = aside.current;
    if (!el || !railCollapsed) return;
    let timer: number | undefined;
    let pressed: Element | null = null; // 広がる前に押した項目。同じ項目の上にいる間は広げず、ほかへ動かしたら、また待ち始める
    const itemOf = (e: Event) => (e.target instanceof Element ? e.target.closest("button") : null);
    const cancel = () => window.clearTimeout(timer);
    const arm = () => {
      cancel();
      pressed = null;
      timer = window.setTimeout(() => setPeek(true), PEEK_OPEN_MS);
    };
    const enter = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      setInside(true);
      if (!e.buttons) arm();
    };
    const press = (e: PointerEvent) => {
      cancel();
      pressed = itemOf(e);
    };
    const over = (e: PointerEvent) => {
      const item = itemOf(e);
      if (pressed && item && item !== pressed && !e.buttons && e.pointerType !== "touch") arm();
    };
    const leave = () => {
      cancel();
      pressed = null;
      setInside(el.querySelector(KEYBOARD_FOCUS) !== null);
    };
    const focus = (e: FocusEvent) => {
      if (!(e.target instanceof Element) || !e.target.matches(KEYBOARD_FOCUS)) return;
      setInside(true);
      setPeek(true);
    };
    const blur = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node | null) && !el.matches(":hover")) setInside(false);
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerover", over);
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", blur);
    return () => {
      cancel();
      setPeek(false);
      setInside(false);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("pointerover", over);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", blur);
    };
  }, [railCollapsed]);
  useEffect(() => {
    if (!peek || inside || held) return;
    const timer = window.setTimeout(() => setPeek(false), PEEK_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [peek, inside, held]);
  useEffect(() => onPeek(peek), [peek, onPeek]);
  useEscape(() => setPeek(false), { active: peek && !held, modal: false });

  function cancelReveal() {
    window.clearTimeout(revealTimer.current);
    revealTimer.current = undefined;
  }

  function revealForTracks(e: DragEvent) {
    if (!railCollapsed || revealTimer.current !== undefined || !e.dataTransfer.types.includes(TRACKS_MIME)) return;
    revealTimer.current = window.setTimeout(() => setPeek(true), 320);
  }

  // 「＋」と余白のメニューで同じ名前欄を使い、入力中の内容があればそこに戻る。
  function startCreate() {
    if (busy || loading) return;
    if (creating) {
      newPlaylistInput.current?.focus();
      return;
    }
    droppedAt.current = null;
    setNewName("");
    setNewTracks([]);
    setCreating(true);
  }

  // 新しいプレイリストを作って、そのプレイリストを開く
  // stay：入力欄の外を押して作ったとき。押した先のページへ移れるように、作ったプレイリストは開かない
  async function create(stay = false) {
    const problem = playlistNameError(newName);
    if (problem || busy || loading) {
      if (problem && newName.trim()) notifyFailure(notify, problem);
      failedName.current = newName;
      return;
    }
    setBusy(true);
    try {
      const ids = newTracks;
      const created = await api.createPlaylist(newName.trim(), ids.length ? ids : undefined);
      setNewName("");
      setNewTracks([]);
      setCreating(false);
      const point = droppedAt.current;
      droppedAt.current = null;
      setBurst({ kind: "create", id: created.id, label: point ? created.name : undefined, count: ids.length, ...(point ?? {}) });
      if (ids.length) {
        // 曲を運んで作ったときは、今のページのまま（作業を中断させないため）
        notify(t("sidebar.createdWith", { name: created.name, count: ids.length }), created.id);
      } else {
        if (!stay) onView(`pl:${created.id}`);
        notify(t("sidebar.created", { name: created.name }), created.id);
      }
    } catch (e) {
      failedName.current = newName;
      notifyFailure(notify, t("sidebar.createFailed", { error: describeError(String(e)) }));
    } finally {
      setBusy(false);
    }
  }

  // D.P.G.K.モード：プレイリストを作った・曲を足した行から、グリッターを噴き上げる。
  // 行は作った・足したあとに並び直すので、描き直してから（effect で）その行の位置を探す
  const [burst, setBurst] = useState<{ kind: "create" | "add"; id: string; label?: string; count: number; x?: number; y?: number } | null>(null);
  useEffect(() => {
    if (!burst) return;
    const { id, ...rest } = burst;
    burstDopaGlitter({ ...rest, row: document.querySelector(`.side [data-playlist-id="${CSS.escape(id)}"]`) });
    setBurst(null);
  }, [burst]);

  // 曲の行をプレイリストの上へ運んでいるとき。入ったときにも「落としてよい」と返す
  // （すばやく落とすと、上を動く出来事が起きないまま離されるため）
  function dragOver(e: DragEvent, id: string) {
    if (!e.dataTransfer.types.includes(TRACKS_MIME)) return;
    e.stopPropagation(); // 無効な落とし先でも、新規作成の領域には伝えない。
    setDropNew(false);
    if (loading || !playlists.find((p) => p.id === id)?.writable) {
      e.dataTransfer.dropEffect = "none";
      setDropOn(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (dropOn !== id) setDropOn(id);
  }

  function reorderPlaylist(row: HTMLDivElement, id: string, event: { clientX: number; clientY: number; dataTransfer: DataTransfer }) {
    const scroller = row.closest<HTMLElement>(".navscroll");
    if (!scroller) return;
    stopReorder.current?.();
    stopReorder.current = startDragReorder(row, scroller, event, new Set([id]), (target, after) => {
      const next = moveBefore(orderIds, id, target, after);
      if (!next) return;
      setPendingOrder(next);
      void saveOrder(next).finally(() => setPendingOrder(null));
    });
  }

  const holdGrip = useGripHold();
  // 指の端末：右端の ≡ を押さえてから動かして並べ替える（ドラッグ＆ドロップは指では使えない）
  function startGrip(id: string) {
    let drop: { id: string; after: boolean } | null = null;
    setDragFrom(id);
    const move = (e: PointerEvent) => {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-playlist-id]");
      const target = playlists.find((p) => p.id === row?.dataset.playlistId);
      if (!row || !target || target.id === id || !orderable(target)) drop = null;
      else {
        const box = row.getBoundingClientRect();
        drop = { id: target.id, after: e.clientY > box.top + box.height / 2 };
      }
      setInsertAt(drop);
    };
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setDragFrom(null);
      setInsertAt(null);
      const next = e.type === "pointerup" && drop ? moveBefore(orderIds, id, drop.id, drop.after) : null;
      if (next) void saveOrder(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  // 並べ替えを保存する。ids は上から順に並べたサーバーのプレイリストの ID
  async function saveOrder(ids: string[]) {
    try {
      await api.reorderPlaylists(ids);
    } catch (err) {
      notifyFailure(notify, t("sidebar.reorderFailed", { error: describeError(String(err)) }));
    }
  }

  // 何も無いところ（プレイリストの欄のあいている場所）に運んでいるとき
  function dragOverNew(e: DragEvent) {
    if (loading || !e.dataTransfer.types.includes(TRACKS_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDropNew(true);
  }

  // 何も無いところに落としたら、新しいプレイリストの名前の欄を出す。落としたものの名前（アルバム名など）を、選んだ状態で入れておく。
  // そのまま Enter で作る・打ち直して Enter で作る・Esc でやめる（何も作らない）。OS の「新規フォルダ」と同じ
  function dropToNew(e: DragEvent) {
    e.preventDefault();
    setDropNew(false);
    setDragging(false);
    const dragged = readTrackDrag(e.dataTransfer);
    if (!dragged || loading) return;
    const ids = appendTrackIds([], dragged.ids) ?? []; // 同じ曲が重なっていたら 1 つにする
    if (ids.length === 0) return;
    droppedAt.current = { x: e.clientX, y: e.clientY };
    setNewName(uniquePlaylistName(dragged.label, playlists.map((p) => p.name)));
    setNewTracks(ids);
    setCreating(true);
    if (railCollapsed) setPeek(true); // 名前の欄は、広げないと出せない
  }

  async function drop(e: DragEvent, id: string) {
    e.preventDefault();
    e.stopPropagation(); // 新しいプレイリストを作る側の落とし先には届けない
    setDropOn(null);
    cancelReveal();
    setDragging(false);
    if (loading || e.dataTransfer.types.includes(PLAYLIST_MIME)) return;
    const dragged = readTrackDrag(e.dataTransfer);
    if (!dragged) return;
    const point = { x: e.clientX, y: e.clientY }; // 待っている間に出来事の中身は変わるので、先に控える
    try {
      const result = await addToPlaylist(id, dragged.ids);
      notify(result.message, result.playlistId, undoWith(result.undo, notify));
      setBurst({ kind: "add", id, label: dragged.label, count: result.added, ...point });
    } catch (err) {
      notifyFailure(notify, t("sidebar.addFailed", { error: describeError(String(err)) }));
    }
  }

  // ===== 「…」メニュー（右クリックでも開く） =====
  function openMenu(e: React.MouseEvent, p: LibraryPlaylist) {
    e.preventDefault();
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const button = target.closest("button.pl-more")?.getBoundingClientRect();
    // 「…」が見えていなければ（位置が取れなければ）、行の位置を使う
    const anchor = button && button.width > 0 ? button : target.closest(".pl-row")?.getBoundingClientRect();
    if (anchor && anchor.width > 0 && target.closest("button.pl-more")) {
      setMenu({ id: p.id, x: anchor.right + 6, y: anchor.top }); // 「…」の右隣に開く
    } else {
      setMenu({ id: p.id, x: e.clientX, y: e.clientY });
    }
  }
  function closeMenu() {
    setMenu(null);
  }

  // 名前をその場で書き換える
  const failedName = useRef<string | null>(null); // 保存できなかった名前。直すか Enter を押すまで、もう一度は送らない（ほかを押すたびに、同じ失敗を知らせないように）
  function startRename(p: LibraryPlaylist) {
    failedName.current = null;
    setRenameText(p.name);
    setRenameId(p.id);
    renaming.current = p.id;
    if (railCollapsed) setPeek(true); // 名前の欄は、広げないと出せない
  }
  function cancelRename() {
    renaming.current = null; // 入力欄が消えるときに出る「フォーカスが外れた」で、保存されないようにする
    setRenameId(null);
  }
  async function commitRename(p: LibraryPlaylist) {
    if (renaming.current !== p.id) return; // もう保存した・やめた
    renaming.current = null;
    const name = renameText.trim();
    setRenameId(null); // 保存の結果を待たずに、入力欄は閉じる
    // 保存できなかったら、入力した名前のまま、もう一度開く（打ち直さずに済むように）
    const reopen = () => {
      if (renaming.current !== null) return; // 別の名前を変えている
      failedName.current = renameText;
      renaming.current = p.id;
      setRenameId(p.id);
    };
    if (!name || name === p.name) return;
    const problem = playlistNameError(name);
    if (problem) {
      notifyFailure(notify, problem);
      reopen();
      return;
    }
    try {
      await api.renamePlaylist(p, name);
      notify(t("sidebar.renamed", { name }));
    } catch (err) {
      notifyFailure(notify, t("sidebar.renameFailed", { error: describeError(String(err)) }));
      reopen();
    }
  }

  async function remove(p: LibraryPlaylist) {
    // D.P.G.K.モード：消える前の行を写し取っておき、消せたら崩して見せる
    const snapshot = snapshotForDopa(document.querySelector(`.side [data-playlist-id="${CSS.escape(p.id)}"]`));
    try {
      const restore = await api.deletePlaylist(p);
      burstDopaGlitter({ kind: "remove", snapshot });
      if (screen === `pl:${p.id}`) onView("playlists"); // 見ていたプレイリストを消したら、プレイリスト一覧へ
      notify(t("sidebar.deleted", { name: p.name }), undefined, undoWith(restore, notify));
    } catch (err) {
      notifyFailure(notify, t("sidebar.deleteFailed", { error: describeError(String(err)) }));
    }
  }

  // 1 つ上か下へ動かす項目。ドラッグの代わり
  function moveEntry(p: LibraryPlaylist, dir: -1 | 1): MenuEntry {
    const next = moveTrackId(orderIds, p.id, dir);
    return { kind: "item", label: t(dir < 0 ? "lib.moveUp" : "lib.moveDown"), icon: <ChevronRightIcon className={dir < 0 ? "sort-ind up" : "sort-ind down"} />, disabled: !next, onSelect: () => { if (next) void saveOrder(next); } };
  }

  function menuEntries(p: LibraryPlaylist): MenuEntry[] {
    return [
      { kind: "heading", label: p.name },
      ...playEntries(p.track_ids.length, (action) => onPlay(p.id, action)),
      { kind: "divider" },
      ...(orderable(p) ? [moveEntry(p, -1), moveEntry(p, 1)] : []),
      ...playlistEditEntries(p, loading || edits.busy, { onRename: () => startRename(p), onDuplicate: () => void edits.duplicate(p), onDelete: () => setConfirmDelete(p) }),
    ];
  }
  const menuPlaylist = menu ? playlists.find((p) => p.id === menu.id) : undefined;
  const entries: MenuEntry[] = menu?.id === null
    ? [{ kind: "item", label: t("sidebar.newPlaylistMenu"), disabled: loading || busy, onSelect: startCreate }]
    : menuPlaylist ? menuEntries(menuPlaylist) : [];

  // 作業中の取り込み全体の進み具合（件数の合計で出す）
  const done = importing.reduce((n, j) => n + j.processed, 0);
  const all = importing.reduce((n, j) => n + j.total, 0);

  return (
    <aside ref={aside} className="side" onDragOverCapture={revealForTracks} onDragLeaveCapture={(e) => {
      if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
      cancelReveal();
    }}>
      {brand}

      <nav className="navscroll" aria-label={t("nav.library")}>
        {/* ホーム：開いてすぐ聴き始められる入口（ライブラリの外、いちばん上） */}
        <button
          type="button"
          className={screen === "home" ? "nav active" : "nav"}
          aria-label={t("nav.home")}
          aria-current={screen === "home" ? "page" : undefined}
          onClick={() => onView("home")}
        >
          <HomeIcon className="ic" />
          <span className="lbl">{t("nav.home")}</span>
        </button>

        <button
          type="button"
          className={screen === "reflection" ? "nav active" : "nav"}
          aria-current={screen === "reflection" ? "page" : undefined}
          aria-label={t("nav.reflection")}
          onClick={() => onView("reflection")}
        >
          <HistoryIcon className="ic" />
          <span className="lbl">{t("nav.reflection")}</span>
        </button>

        <button
          type="button"
          className={screen === "game" ? "nav active" : "nav"}
          aria-current={screen === "game" ? "page" : undefined}
          aria-label={t("nav.game")}
          onClick={() => onView("game")}
        >
          <GameIcon className="ic" />
          <span className="lbl">{t("nav.game")}</span>
        </button>

        <div className="side-head">{t("nav.library")}</div>
        {LIBRARY.map((item) => (
          <button
            type="button"
            key={item.view}
            className={screen === item.view ? "nav active" : "nav"}
            aria-label={t(item.label)}
            aria-current={screen === item.view ? "page" : undefined}
            onClick={() => onView(item.view)}
          >
            {item.icon}
            <span className="lbl">{t(item.label)}</span>
          </button>
        ))}

        {/* プレイリストの欄。プレイリストの上に落とすと追加、あいている場所に落とすと、新しいプレイリストを作って入れる */}
        <div
          className="side-pl"
          onDragEnter={dragOverNew}
          onDragOver={dragOverNew}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropNew(false);
          }}
          onDrop={dropToNew}
        >
          {/* 「ライブラリ」と同じ形の見出し（押せない文字）。その下の項目が、プレイリストの子だとわかるように。
              右の「＋」で新しいプレイリストを作る */}
          <div className="side-head side-head-pl">
            <span className="side-head-text">{t("nav.playlists")}</span>
            <button type="button" className="side-add" disabled={loading || busy} onClick={startCreate} aria-label={t("sidebar.newPlaylist")} title={t("sidebar.newPlaylist")}>
              <PlusIcon />
            </button>
          </div>
          {/* プレイリストの一覧のページ（子の 1 つめ）。アイコンは、プレイリスト 1 つ 1 つ（線と音符）と見分けられる四角の並び */}
          <button
            type="button"
            className={screen === "playlists" ? "nav active" : "nav"}
            aria-label={t("nav.allPlaylists")}
            aria-current={screen === "playlists" ? "page" : undefined}
            onClick={() => onView("playlists")}
          >
            <GridIcon className="ic" />
            <span className="lbl">{t("nav.allPlaylists")}</span>
          </button>
          {displayedPlaylists.map((p, i) => {
            const view: View = `pl:${p.id}`;
            const Icon = p.id === "personal-current" ? ThumbsUpIcon
              : p.id === "personal-favorites" ? HeartIcon : PlaylistIcon;
            if (renameId === p.id) {
              // 名前の書き換え中：その場に入力欄を出す（Enter で保存、Esc でやめる。ほかへ移っても保存する）
              return (
                <form
                  key={p.id}
                  className="side-new"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitRename(p);
                  }}
                >
                  <input
                    autoFocus
                    aria-label={t("sidebar.renameField")}
                    maxLength={200}
                    value={renameText}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && !isComposingKey(e.nativeEvent)) {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    onBlur={() => { if (failedName.current !== renameText) void commitRename(p); }}
                  />
                </form>
              );
            }
            const canOrder = orderable(p);
            const cover = covers.get(p.id);
            // 最初からあるプレイリスト（いいね・お気に入り）のすぐ後ろ、作ったプレイリストの 1 つめの上に、区切りの線を引く
            const firstMade = p.scope !== "personal" && i > 0 && displayedPlaylists[i - 1].scope === "personal";
            const rowClass = [
              firstMade && "first-made",
              "pl-row",
              menu?.id === p.id && "menu-open",
              dropOn === p.id && "drop-target",
              dragFrom === p.id && "dragging",
              insertAt?.id === p.id && (insertAt.after ? "insert-after" : "insert-before"),
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <div
                key={p.id}
                className={rowClass}
                data-playlist-id={p.id}
                data-reorder-id={canOrder ? p.id : undefined}
                // サーバーのプレイリストは、つかんで動かすと並べ替えられる（曲は運ばない）
                draggable={canOrder && !TOUCH}
                onDragStart={(e) => {
                  if (!canOrder) return;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData(PLAYLIST_MIME, p.id);
                  reorderPlaylist(e.currentTarget, p.id, e);
                }}
                onDragEnter={(e) => dragOver(e, p.id)}
                onDragOver={(e) => dragOver(e, p.id)}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setDropOn((cur) => (cur === p.id ? null : cur));
                }}
                onDrop={(e) => void drop(e, p.id)}
                onContextMenu={p.scope === "personal" ? undefined : (e) => openMenu(e, p)}
              >
                <button
                  type="button"
                  className={["nav", "nav-pl", screen === view && "active"].filter(Boolean).join(" ")}
                  aria-current={screen === view ? "page" : undefined}
                  onClick={() => onView(view)}
                  title={t("sidebar.playlistTitle", { name: p.name, count: p.track_ids.length })}
                  data-count={p.track_ids.length}
                >
                  {!cover ? <Icon className="ic" />
                    : cover.length > 1 ? <span className="pl-cover stack"><CoverStack stack={cover} seed={0} salt={p.id} /></span>
                    : <img className="pl-cover" src={cover[0]} alt="" loading="lazy" draggable={false} />}
                  {/* 長くて切れる名前は、乗せたときに横に流して、最後まで読めるようにする */}
                  <MarqueeLabel text={p.name} />
                  {p.pending && <span className="playlist-device" title={t("sidebar.unsentTitle")}>{t("sidebar.unsent")}</span>}
                  {p.scope === "device" && <span className="playlist-device">
                    {t("remote_id" in p.original && p.original.remote_id ? "sidebar.deviceCopy" : "sidebar.deviceOnly")}
                  </span>}
                </button>
                {p.scope !== "personal" && <button
                  type="button"
                  className="pl-more"
                  aria-label={t("sidebar.menuFor", { name: p.name })}
                  title={t("sidebar.menu")}
                  aria-haspopup="menu"
                  onClick={(e) => openMenu(e, p)}
                >
                  <MoreIcon />
                </button>}
                {TOUCH && canOrder && (
                  <button type="button" className="queue-grip pl-grip" data-swipe-ignore=""
                    aria-label={t("queue.reorder", { title: p.name })} onPointerDown={(e) => holdGrip(e, () => startGrip(p.id))}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" /></svg>
                  </button>
                )}
              </div>
            );
          })}
          {creating && (
            <form
              className="side-new"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <input
                ref={newPlaylistInput}
                autoFocus
                placeholder={t("sidebar.playlistName")}
                aria-label={newTracks.length ? t("sidebar.newPlaylistNameWith", { count: newTracks.length }) : t("sidebar.newPlaylistName")}
                title={newTracks.length ? t("sidebar.enterToCreate", { count: newTracks.length }) : undefined}
                maxLength={200}
                value={newName}
                disabled={busy}
                // 入れておいた名前は選んだ状態にする（そのまま打てば置き換わる）
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !isComposingKey(e.nativeEvent)) {
                    e.preventDefault(); // 新しいプレイリストの入力だけをやめる
                    setCreating(false);
                    setNewName("");
                    setNewTracks([]);
                  }
                }}
                onBlur={() => {
                  // ほかを押したら確定（名前が空なら取り消し）。作れなかった名前は、直すか Enter を押すまで送らない
                  if (!newName.trim()) setCreating(false);
                  else if (failedName.current !== newName) void create(true);
                }}
              />
            </form>
          )}
          {/* 曲を運んでいるあいだだけ、プレイリストの並びの最後に出る行。ほかの行と同じ形で、ここ（と、下のあいている場所）に落とすと新規作成 */}
          {dragging && (
            <div className={dropNew ? "nav nav-pl pl-ghost on" : "nav nav-pl pl-ghost"} aria-hidden="true">
              <PlusIcon className="ic" />
              <span className="lbl">{t("sidebar.newPlaylistShort")}</span>
            </div>
          )}
          {/* 行や名前の入力欄と分けて、一覧末尾の余白にだけ新規作成メニューを出す。 */}
          <div
            className="side-pl-space"
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ id: null, x: e.clientX, y: e.clientY });
            }}
          />
        </div>
        <OverlayScrollbar />
      </nav>

      {/* 取り込み中の進み具合（あるときだけ）。押すと小さな窓で詳しく見せる */}
      {importing.length > 0 && (
        <div className="side-import">
          <button
            type="button"
            className="imp-pill"
            aria-label={t("sidebar.importingProgress", { done, all })}
            aria-expanded={popOpen}
            onClick={() => setPopOpen((v) => !v)}
          >
            <ImportIcon className="ic imp-ic" />
            <span className="lbl imp-text">
              <span>{t(importing.some((job) => job.rescan) ? "job.rescanning" : "sidebar.importing")}</span>
              <span className="imp-count">
                {t("sidebar.importCount", { done, all })}
              </span>
            </span>
            <span className="imp-bar lbl" aria-hidden="true">
              <span style={{ width: `${all > 0 ? (done / all) * 100 : 0}%` }} />
            </span>
          </button>
          {popOpen && (
            <div className="imp-pop" role="dialog" aria-label={t("sidebar.importPopup")}>
              {importing.map((j) => (
                <div key={j.id} className="imp-job">
                  <div className="imp-job-name">{jobTarget(j.source_path, j.rescan)}</div>
                  <div className="imp-bar" aria-hidden="true">
                    <span style={{ width: `${progressRatio(j) * 100}%` }} />
                  </div>
                  <div className="imp-job-meta">{j.total > 0 ? progressText(j) : t("sidebar.counting")}</div>
                </div>
              ))}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setPopOpen(false);
                  onImportJobs();
                }}
              >
                {t("sidebar.openJobs")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 設定（接続先・曲の追加・取り込み状況・表示）。つながらないときは赤い点 */}
      <button
        type="button"
        className={screen === "settings" ? "nav nav-settings active" : "nav nav-settings"}
        aria-label={settingsLabel}
        aria-current={screen === "settings" ? "page" : undefined}
        onClick={onSettings}
      >
        <span className="nav-ic-wrap">
          <GearIcon className="ic" />
          {serverDown && <span className="nav-alert" aria-hidden="true" />}
        </span>
        <span className="lbl">{t("nav.settings")}</span>
      </button>
      {/* サイドバーの重なり順と幅に閉じ込めず、再生画面の手前に出す。 */}
      {menu && entries.length > 0 && createPortal(
        <TrackMenu key={menu.id ?? "new"} x={menu.x} y={menu.y} entries={entries} onClose={closeMenu} />,
        document.body,
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={t("sidebar.deleteConfirm", { name: confirmDelete.name })}
          message={t("sidebar.deleteConfirmMessage")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => {
            const target = confirmDelete;
            setConfirmDelete(null);
            void remove(target);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </aside>
  );
}
