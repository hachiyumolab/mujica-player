// 押したもののメニュー。1 曲のメニュー（行の「…」・右クリック・長押し）と、アルバムなどのまとまりのメニュー（右クリック・長押し）
import { t } from "../i18n";
import { TOUCH } from "../device";
import {
  AlbumIcon, ArtistIcon, CalendarIcon, CloseIcon, DownloadedIcon, InfoIcon, LyricsIcon, PencilIcon, PlayIcon, PlaylistIcon, QueueAddIcon, QueueIcon,
  SavedOnDeviceIcon, SearchIcon, SelectIcon, ShuffleIcon, SortIcon, TrashIcon, UploadIcon,
} from "../icons";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary } from "../library/LibraryContext";
import type { Notify } from "../NoticeToast";
import { usePlayer } from "../player/PlayerContext";
import { StarRating } from "../player/StarRating";
import { TrackMarks } from "../player/TrackMarks";
import type { CollectionAction } from "./CollectionPlayback";
import { artistNames, isUnsetLabel, type Track } from "./libraryData";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import type { useLibraryEdits } from "./useLibraryEdits";
import type { LibraryDownloads } from "./useLibraryDownloads";
import type { LibraryPlayback } from "./useLibraryPlayback";

type At = { x: number; y: number; pressed?: HTMLElement }; // 開く位置と、長押しで開いたときの、押したもの
// opener：「…」のボタンから開いたとき、そのボタン（重ねずに、上か下に開く）。many：選んでいる曲すべてのメニュー
export type SongMenuTarget = At & { id: string; opener?: HTMLElement; many?: boolean };
// key は長押しのとき。「選択」で選ぶもの。playlistId：プレイリストのとき（名前の変更などを足す）
export type GroupMenuTarget = At & { trackIds: string[]; label: string; key?: string; playlistId?: string };

// まとまりを再生する項目。サイドバー・タイル・表で共通
export function playEntries(count: number, onPlay: (action: CollectionAction) => void): MenuEntry[] {
  return [
    { kind: "item", label: t("player.play"), icon: <PlayIcon />, dopa: "play", disabled: count === 0, onSelect: () => onPlay("play") },
    { kind: "item", label: t("lib.shufflePlay"), icon: <ShuffleIcon />, dopa: "shuffle", disabled: count < 2, onSelect: () => onPlay("shuffle") },
    { kind: "item", label: t("queueChoice.next"), icon: <QueueIcon />, disabled: count === 0, onSelect: () => onPlay("next") },
    { kind: "item", label: t("lib.queueAppend"), icon: <QueueAddIcon />, disabled: count === 0, onSelect: () => onPlay("append") },
  ];
}

// プレイリストそのものを変える項目。サイドバー・一覧・開いたページで共通。いいね・お気に入りには出さない
export function playlistEditEntries(playlist: LibraryPlaylist, busy: boolean, { onRename, onDuplicate, onDelete }: {
  onRename: () => void; onDuplicate: () => void; onDelete: () => void;
}): MenuEntry[] {
  if (playlist.scope === "personal") return [];
  return [
    { kind: "item", label: t("sidebar.rename"), icon: <PencilIcon />, disabled: busy || !playlist.connected, onSelect: onRename },
    { kind: "item", label: t("sidebar.duplicate"), icon: <PlaylistIcon />, disabled: busy, onSelect: onDuplicate },
    { kind: "divider" },
    // 「…」は、押すと確認の窓が出る合図（macOS の決まり）
    { kind: "item", label: t("sidebar.deleteMenu"), icon: <TrashIcon />, danger: true, dopa: "remove", disabled: busy || !playlist.connected, onSelect: onDelete },
  ];
}

// 1 曲のメニュー。項目は、曲がどこにあるかと、プレイリストを見ているかで変わる
export function SongMenu({ at, track, playlist, byGrip, playable, toQueue, downloads, edits, notify, onSelect, onPick, onAlbum, onArtist, onInfo, onEditLyrics, onAddSeason, onLeaveSeason, onRelink, onUnregister, onClose }: {
  at: SongMenuTarget;
  track: Track;
  playlist: LibraryPlaylist | null; // 開いているプレイリスト
  byGrip: boolean; // 行の ≡ で順番を変えられるか（変えられるときは、メニューには出さない）
  playable: boolean;
  toQueue: LibraryPlayback["toQueue"];
  downloads: LibraryDownloads;
  edits: ReturnType<typeof useLibraryEdits>;
  notify: Notify;
  onSelect: () => void; // この曲から選び始める（指の端末）
  onPick: () => void; // 足すプレイリストを選ぶ
  onAlbum: (() => void) | null; // アルバムのページへ（そのアルバムを見ているときは null）
  onArtist: (artist: string) => void; // アーティストのページへ
  onInfo: () => void;
  onEditLyrics?: () => void; // 歌詞の編集を開く（開けない幅では渡さない）
  onAddSeason: () => void;
  onLeaveSeason: (() => void) | null; // 季節の曲のページを見ているとき、そこから外す
  onRelink: () => void; // 移動先を探す
  onUnregister: () => void; // ライブラリから外す（確認の窓を出す）
  onClose: () => void;
}) {
  const player = usePlayer();
  const { byId, demo, online, loading, canMark } = useLibrary();
  const { busy } = edits;
  const entry = byId.get(track.id);
  const server = demo || entry?.server; // サーバーの曲（デモは、サーバーの曲と同じ項目を出す）
  const names = artistNames(track.artist).slice(0, 4);
  const position = playlist?.track_ids.indexOf(track.id) ?? -1; // プレイリストの何番目か

  // まとまりごとに書き、中身のあるものの間に区切り線を入れる
  const groups: MenuEntry[][] = [
    // 評価とスターは、押しても閉じず、付いたことがその場で見える
    canMark ? [{
      kind: "content",
      content: (
        <div className="menu-rating">
          <TrackMarks trackId={track.id} onNotice={notify} />
          <StarRating trackId={track.id} onNotice={notify} />
        </div>
      ),
    }] : [],
    [
      ...(TOUCH ? [{ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect } as const] : []),
      {
        kind: "item", label: t("queueChoice.next"), icon: <QueueIcon />, disabled: !playable,
        onSelect: () => {
          player.playNext(toQueue([track]));
          notify(t("lib.playNextNotice", { title: track.title }));
        },
      },
      {
        kind: "item", label: t("lib.queueAppend"), icon: <QueueAddIcon />, disabled: !playable,
        onSelect: () => {
          player.addToQueue(toQueue([track]));
          notify(t("lib.appendNotice", { title: track.title }));
        },
      },
      { kind: "item", label: t("lib.addToPlaylistMenu"), icon: <PlaylistIcon />, disabled: busy || loading, onSelect: onPick },
    ],
    [
      ...(playlist && !byGrip ? [
        { kind: "item", label: t("lib.moveUp"), icon: <SortIcon />, disabled: busy || !playlist.writable || position <= 0, onSelect: () => edits.moveIn(playlist, track.id, -1) },
        { kind: "item", label: t("lib.moveDown"), icon: <SortIcon />, disabled: busy || !playlist.writable || position < 0 || position >= playlist.track_ids.length - 1, onSelect: () => edits.moveIn(playlist, track.id, 1) },
      ] as const : []),
      ...(playlist ? [{ kind: "item", label: t("lib.removeFromPlaylist"), icon: <CloseIcon />, dopa: "remove", disabled: busy || !playlist.writable, onSelect: () => edits.removeFrom(playlist, [track.id], track.title) } as const] : []),
      ...(onLeaveSeason ? [{ kind: "item", label: t("season.removeShort"), icon: <CloseIcon />, dopa: "remove", disabled: !canMark, onSelect: onLeaveSeason } as const] : []),
    ],
    [
      ...(onAlbum && !isUnsetLabel(track.album) ? [{ kind: "item", label: t("lib.showAlbum"), icon: <AlbumIcon />, onSelect: onAlbum } as const] : []),
      // 何人かいるときは、誰のページかを名前で選べるようにする
      ...(isUnsetLabel(track.artist) ? [] : names.map((name) => ({
        kind: "item", label: names.length === 1 ? t("lib.showArtist") : t("player.openArtist", { name }), icon: <ArtistIcon />, onSelect: () => onArtist(name),
      } as const))),
    ],
    [
      { kind: "item", label: t("lib.trackInfo"), icon: <InfoIcon />, onSelect: onInfo },
      // 歌詞があるかは一覧では分からないので、無い曲でも同じ名前にする
      ...(onEditLyrics && entry?.server && !track.missing ? [{ kind: "item", label: t("lyricsEdit.title"), icon: <LyricsIcon />, disabled: !online, onSelect: onEditLyrics } as const] : []),
      { kind: "item", label: t("season.menuAdd"), icon: <CalendarIcon />, disabled: !canMark, onSelect: onAddSeason },
    ],
    // この端末のライブラリに追加した曲の操作
    downloads.supportsDownloads && entry?.device ? [
      ...(!entry.server && downloads.hasServer ? [{ kind: "item", label: t("lib.upload"), icon: <UploadIcon />, disabled: !online || downloads.uploading.has(track.id), onSelect: () => void downloads.uploadTracks([track.id]) } as const] : []),
      { kind: "item", label: t("lib.removeLocal"), icon: <TrashIcon />, danger: true, dopa: "remove", disabled: downloads.uploading.has(track.id), onSelect: () => downloads.askRemoveFromDevice([track.id]) },
    ] : [],
    // ここから下は、サーバーの曲だけの操作
    server ? [
      ...(downloads.downloadedIds.has(track.id)
        ? [{ kind: "item", label: t("lib.deleteDownload"), icon: <TrashIcon />, dopa: "remove", disabled: !!downloads.offlineWork, onSelect: () => void downloads.dropOffline([track.id]) } as const]
        : downloads.downloadSources.has(track.id)
          ? [{ kind: "item", label: t("lib.saveToDevice"), icon: <DownloadedIcon />, disabled: downloads.savingNow([track.id]), onSelect: () => void downloads.saveOffline([track.id]) } as const] : []),
      ...(track.missing && (demo || online) ? [{ kind: "item", label: t("lib.findNewLocationMissing"), icon: <SearchIcon />, disabled: busy, onSelect: onRelink } as const] : []),
    ] : [],
    // 「…」は、押すと確認の窓が出る合図（macOS の決まり）
    server && (demo || online) ? [{ kind: "item", label: t("lib.unregisterMenu"), icon: <TrashIcon />, danger: true, dopa: "remove", disabled: busy, onSelect: onUnregister }] : [],
  ];
  const entries = groups.filter((group) => group.length > 0).flatMap((group, i): MenuEntry[] => (i === 0 ? group : [{ kind: "divider" }, ...group]));
  return <TrackMenu x={at.x} y={at.y} opener={at.opener} pressed={at.pressed} entries={[{ kind: "heading", label: track.title }, ...entries]} onClose={onClose} />;
}

// アルバムなどのまとまりのメニュー（再生のしかたと、端末への保存）
export function GroupMenu({ at, edit, tracks, downloads, onPlay, onSelect, onClose }: {
  at: GroupMenuTarget;
  edit: MenuEntry[]; // プレイリストの名前の変更など。無ければ空
  tracks: Track[];
  downloads: LibraryDownloads;
  onPlay: (action: CollectionAction, list: Track[]) => void;
  onSelect: (key: string) => void; // 選択に切り替え、これを選んだ状態にする
  onClose: () => void;
}) {
  const { key, trackIds, label } = at;
  const count = trackIds.filter((id) => downloads.downloadSources.has(id)).length;
  const saved = downloads.isAllSaved(trackIds);
  const entries: MenuEntry[] = [
    { kind: "heading", label },
    ...(key === undefined ? [] : [{ kind: "item", label: t("lib.select"), icon: <SelectIcon />, onSelect: () => onSelect(key) } as const]),
    ...playEntries(tracks.length, (action) => onPlay(action, tracks)),
  ];
  if (downloads.showColumn && (count > 0 || saved)) {
    entries.push({ kind: "divider" });
    entries.push(count > 0
      ? { kind: "item", label: t("lib.saveToDeviceN", { count }), icon: <DownloadedIcon />, disabled: downloads.savingNow(trackIds), onSelect: () => void downloads.saveOffline(trackIds) }
      : { kind: "item", label: t("lib.allSaved"), icon: <SavedOnDeviceIcon />, disabled: true, onSelect: () => {} });
  }
  if (edit.length) entries.push({ kind: "divider" }, ...edit);
  return <TrackMenu x={at.x} y={at.y} pressed={at.pressed} entries={entries} onClose={onClose} />;
}
