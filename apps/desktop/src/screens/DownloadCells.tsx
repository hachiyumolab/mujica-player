// 曲の表の「保存」列と、プレイリストの見出しにある、ダウンロード・アップロードのボタン。
// 何をどこに保存しているかは useLibraryDownloads.ts が持ち、ここは見た目と、押したときに何をするかだけを決める。
import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { t } from "../i18n";
import { TOUCH } from "../device";
import { DownloadedIcon, SavedOnDeviceIcon, StorageIcon, TrashIcon, UploadIcon } from "../icons";
import { useLibrary } from "../library/LibraryContext";
import type { Track } from "./libraryData";
import type { LibraryDownloads } from "./useLibraryDownloads";

// 保存・アップロードの途中を表す、回る印
export const DownloadSpinner = () => <span className="lib-download-spinner" aria-hidden="true" />;

// 端末にある印。ポインターを乗せると、ごみ箱に変わる（押すと削除）
const SavedOrTrash = () => (
  <>
    <SavedOnDeviceIcon className="lib-download-check" />
    <TrashIcon className="lib-download-trash" />
  </>
);

// 行の中のボタンなので、キー・ダブルクリック・ドラッグを行に渡さない（渡すと、再生や並べ替えが始まる）
const INSIDE_ROW = {
  onKeyDown: (event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); },
  onDoubleClick: (event: MouseEvent) => event.stopPropagation(),
  onDragStart: (event: DragEvent) => { event.preventDefault(); event.stopPropagation(); },
};

// 列見出し：一覧の曲をまとめてアップロード・ダウンロードする。
// ダウンロード済みで絞っているとき、または一覧の曲がすべて端末にあるときは、ダウンロードの削除になる。
// 削除するのは、その一覧にあるダウンロードだけ
export function DownloadAllCell({ ids, deviceOnly, downloads }: { ids: string[]; deviceOnly: boolean; downloads: LibraryDownloads }) {
  const { supportsDownloads, localPaths, downloadedIds, downloadSources, unsentIds, uploading, offlineWork, savingNow } = downloads;
  const count = ids.filter((id) => downloadSources.has(id)).length;
  if (savingNow(ids)) return <span className="lib-track-storage" role="img" aria-label={t("lib.savingShort")} title={t("lib.savingShort")}><DownloadSpinner /></span>;
  // この端末にだけある曲があれば、見出しからまとめてアップロードできる
  const unsent = ids.filter((id) => unsentIds.has(id));
  if (supportsDownloads && unsent.length > 0 && count === 0) {
    const label = t("lib.uploadN", { count: unsent.length });
    return (
      <button type="button" className="lib-track-download" disabled={unsent.every((id) => uploading.has(id))} aria-label={label} title={label}
        onClick={() => void downloads.uploadTracks(unsent)}>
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
        <button ref={downloads.bulkOfflineButton} type="button" className="lib-track-download saved" data-dopa="remove" disabled={!!offlineWork}
          aria-label={label} title={label} aria-haspopup="dialog" onClick={() => downloads.setConfirmDropOffline(downloaded)}>
          <SavedOrTrash />
        </button>
      );
    }
  }
  if (count > 0) {
    const label = t(count === ids.length ? "lib.downloadAll" : "lib.downloadRemaining", { count });
    return (
      <button type="button" className="lib-track-download" aria-label={label} title={label} onClick={() => void downloads.saveOffline(ids)}>
        <DownloadedIcon />
      </button>
    );
  }
  const saved = ids.length > 0 && ids.every((id) => localPaths.has(id));
  return saved ? <span className="lib-track-storage saved" role="img" aria-label={t("lib.allSaved")} title={t("lib.allSaved")}><SavedOnDeviceIcon /></span> : null;
}

type CellProps = {
  track: Track;
  downloads: LibraryDownloads;
  tabIndex: number;
  onMenu: (event: MouseEvent, id: string) => void; // 指の端末で、削除の代わりに曲のメニューを開く（押し間違いで消さないため）
};

// 端末のライブラリに追加した曲。サーバーに無ければ ↑、あれば ✓（ホバーでごみ箱）
function LocalCell({ track, downloads, tabIndex, onMenu }: CellProps) {
  const { byId, online } = useLibrary();
  const entry = byId.get(track.id);
  if (!downloads.hasServer || !entry?.device) {
    return <span className="lib-track-storage" role="img" aria-label={t("lib.importedHere")} title={t("lib.importedHere")}><StorageIcon /></span>;
  }
  const sent = !!entry.server;
  const working = downloads.uploading.has(track.id);
  const action = t(sent ? "lib.removeLocal" : "lib.upload");
  return (
    <button type="button" className={`lib-track-download${sent ? " saved" : ""}`} data-dopa={sent ? "remove" : undefined}
      aria-label={`「${track.title}」：${action}`}
      title={sent ? t("lib.removeLocalHint") : online ? action : t("lib.uploadOffline")}
      disabled={working || (!sent && !online)}
      tabIndex={tabIndex}
      {...INSIDE_ROW}
      onClick={(event) => {
        event.stopPropagation();
        if (!sent) void downloads.uploadTracks([track.id]);
        else if (event.detail > 0 && TOUCH) onMenu(event, track.id);
        else downloads.askRemoveFromDevice([track.id]);
      }}>
      {working ? <DownloadSpinner /> : sent ? <SavedOrTrash /> : <UploadIcon />}
    </button>
  );
}

// 曲の行の「保存」列
export function DownloadCell(props: CellProps) {
  const { track, downloads, tabIndex, onMenu } = props;
  const { localPaths, downloadedIds, downloadSources, offlineMeta, offlineWork } = downloads;
  const downloaded = downloadedIds.has(track.id);
  const working = offlineWork?.ids.has(track.id);
  if (!downloaded && localPaths.has(track.id)) return <LocalCell {...props} />;
  if (!downloaded && !downloadSources.has(track.id) && !working) return null;
  // 自動で保存した曲（スマートダウンロード）か。押すと消すのではなく、自分で保存した曲にする
  const auto = downloaded && (downloadedIds.get(track.id) ?? []).every((id) => offlineMeta.get(id)?.origin === "smart");
  const action = t(auto ? "lib.pinAction" : downloaded ? "lib.deleteDownload" : "lib.download");
  return (
    <button type="button" className={`lib-track-download${downloaded ? " saved" : ""}${auto ? " auto" : ""}`} data-dopa={downloaded && !auto ? "remove" : undefined}
      aria-label={`「${track.title}」：${action}`}
      title={auto ? t("lib.autoSavedHint") : downloaded ? t("lib.deleteDownloadHint") : action}
      disabled={downloaded ? !!offlineWork : downloads.savingNow([track.id])}
      tabIndex={tabIndex}
      {...INSIDE_ROW}
      onClick={(event) => {
        event.stopPropagation();
        if (!downloaded) void downloads.saveOffline([track.id]);
        else if (auto) void downloads.keepOffline(track.id);
        else if (event.detail > 0 && TOUCH) onMenu(event, track.id);
        else void downloads.dropOffline([track.id]);
      }}>
      {working ? <DownloadSpinner /> : auto ? <SavedOnDeviceIcon className="lib-download-check" /> : downloaded ? <SavedOrTrash /> : <DownloadedIcon />}
    </button>
  );
}

// プレイリストの見出しのボタン。検索結果だけでなく、プレイリスト全体を対象にする
export function PlaylistDownloadButton({ ids, downloads }: { ids: string[]; downloads: LibraryDownloads }) {
  const { online } = useLibrary();
  const count = ids.filter((id) => downloads.downloadSources.has(id)).length;
  const saved = ids.every((id) => downloads.localPaths.has(id));
  const working = downloads.savingNow(ids);
  const label = t(working ? "lib.downloading" : saved ? "lib.savedOnDevice" : "lib.download");
  const description = working || saved ? label
    : count > 0 ? t("lib.downloadUnsaved", { count })
    : t(online ? "lib.nothingToDownload" : "lib.connectToDownload");
  return (
    <button type="button" className="btn" disabled={!count || working} title={description} onClick={() => void downloads.saveOffline(ids)}>
      {working ? <DownloadSpinner /> : saved ? <SavedOnDeviceIcon /> : <DownloadedIcon />}
      {label}
    </button>
  );
}
