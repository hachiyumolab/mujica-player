// 押したもののメニュー。1 曲のメニュー（行の「…」・右クリック・長押し）と、アルバムなどのまとまりのメニュー（右クリック・長押し）
import { t } from "../i18n";
import { TOUCH } from "../device";
import {
  CalendarIcon, CloseIcon, DownloadedIcon, InfoIcon, PlayIcon, PlaylistIcon, QueueAddIcon, QueueIcon,
  SavedOnDeviceIcon, SearchIcon, SelectIcon, ShuffleIcon, SortIcon, TrashIcon, UploadIcon,
} from "../icons";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary } from "../library/LibraryContext";
import type { Notify } from "../NoticeToast";
import { usePlayer } from "../player/PlayerContext";
import { StarRating } from "../player/StarRating";
import { TrackMarks } from "../player/TrackMarks";
import type { CollectionAction } from "./CollectionPlayback";
import type { Track } from "./libraryData";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import type { useLibraryEdits } from "./useLibraryEdits";
import type { LibraryDownloads } from "./useLibraryDownloads";
import type { LibraryPlayback } from "./useLibraryPlayback";

type At = { x: number; y: number; pressed?: HTMLElement }; // 開く位置と、長押しで開いたときの、押したもの
export type SongMenuTarget = At & { id: string };
export type GroupMenuTarget = At & { trackIds: string[]; label: string; key?: string }; // key は長押しのとき。「選択」で選ぶもの

// 1 曲のメニュー。項目は、曲がどこにあるかと、プレイリストを見ているかで変わる
export function SongMenu({ at, track, playlist, byGrip, playable, toQueue, downloads, edits, notify, onSelect, onPick, onInfo, onAddSeason, onLeaveSeason, onRelink, onUnregister, onClose }: {
  at: At;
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
  onInfo: () => void;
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
      ...(playlist ? [{ kind: "item", label: t("lib.removeFromPlaylist"), icon: <CloseIcon />, dopa: "remove", disabled: busy || !playlist.writable, onSelect: () => edits.removeFrom(playlist, [track.id]) } as const] : []),
      ...(onLeaveSeason ? [{ kind: "item", label: t("season.removeShort"), icon: <CloseIcon />, dopa: "remove", disabled: !canMark, onSelect: onLeaveSeason } as const] : []),
    ],
    [
      { kind: "item", label: t("lib.trackInfo"), icon: <InfoIcon />, onSelect: onInfo },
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
      ...(demo || online ? [{ kind: "item", label: t(track.missing ? "lib.findNewLocationMissing" : "lib.findNewLocation"), icon: <SearchIcon />, disabled: busy, onSelect: onRelink } as const] : []),
    ] : [],
    // 「…」は、押すと確認の窓が出る合図（macOS の決まり）
    server && (demo || online) ? [{ kind: "item", label: t("lib.unregisterMenu"), icon: <TrashIcon />, danger: true, dopa: "remove", disabled: busy, onSelect: onUnregister }] : [],
  ];
  const entries = groups.filter((group) => group.length > 0).flatMap((group, i): MenuEntry[] => (i === 0 ? group : [{ kind: "divider" }, ...group]));
  return <TrackMenu x={at.x} y={at.y} pressed={at.pressed} entries={[{ kind: "heading", label: track.title }, ...entries]} onClose={onClose} />;
}

// アルバムなどのまとまりのメニュー（再生のしかたと、端末への保存）
export function GroupMenu({ at, tracks, downloads, onPlay, onSelect, onClose }: {
  at: GroupMenuTarget;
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
    { kind: "item", label: t("player.play"), icon: <PlayIcon />, dopa: "play", onSelect: () => onPlay("play", tracks) },
    { kind: "item", label: t("lib.shufflePlay"), icon: <ShuffleIcon />, dopa: "shuffle", disabled: tracks.length < 2, onSelect: () => onPlay("shuffle", tracks) },
    { kind: "item", label: t("queueChoice.next"), icon: <QueueIcon />, onSelect: () => onPlay("next", tracks) },
    { kind: "item", label: t("lib.queueAppend"), icon: <QueueAddIcon />, onSelect: () => onPlay("append", tracks) },
  ];
  if (downloads.showColumn && (count > 0 || saved)) {
    entries.push({ kind: "divider" });
    entries.push(count > 0
      ? { kind: "item", label: t("lib.saveToDeviceN", { count }), icon: <DownloadedIcon />, disabled: downloads.savingNow(trackIds), onSelect: () => void downloads.saveOffline(trackIds) }
      : { kind: "item", label: t("lib.allSaved"), icon: <SavedOnDeviceIcon />, disabled: true, onSelect: () => {} });
  }
  return <TrackMenu x={at.x} y={at.y} pressed={at.pressed} entries={entries} onClose={onClose} />;
}
