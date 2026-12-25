// ダウンロードの進み具合のパネル、スマートダウンロード、削除の前の確認の窓。どの一覧を見ていても出す
import { useMemo, useState } from "react";
import { t } from "../i18n";
import { useLibrary } from "../library/LibraryContext";
import { SmartDownloader } from "../library/SmartDownloader";
import { useDownloadPreferences, type SavedEntry } from "../library/smartDownload";
import { useNoticeTimeout } from "../useNoticeTimeout";
import { ConfirmDialog } from "./ConfirmDialog";
import { DownloadPanel } from "./DownloadPanel";
import type { LibraryDownloads as Downloads } from "./useLibraryDownloads";

export function LibraryDownloads({ active, baseUrl, downloads, heardAt }: {
  active: boolean;
  baseUrl: string;
  downloads: Downloads;
  heardAt: (trackId: string) => number | undefined; // 最後に聴いた時刻（ミリ秒）
}) {
  const { byId, online, playlists } = useLibrary();
  const prefs = useDownloadPreferences(); // ダウンロード品質（F25）とスマートダウンロード（F26）の設定
  const [open, setOpen] = useState(false); // パネルの曲の一覧を開いているか
  const { batch, offlineMeta, confirmDropOffline, setConfirmDropOffline, confirmRemoveLocal, setConfirmRemoveLocal } = downloads;
  const entries: SavedEntry[] = useMemo(
    () => [...offlineMeta.values()].map((e) => ({ id: e.id, origin: e.origin, savedAt: e.saved_at, bytes: e.bytes })),
    [offlineMeta],
  );
  // 全部保存できたら、ほかの通知と同じように自動で消す。失敗や中止があったとき、一覧を開いて見ているときは残す
  useNoticeTimeout(batch, downloads.setBatch, !batch?.finished || open || batch.items.some((item) => item.state !== "done"));
  return (
    <>
      {/* スマートダウンロード（F26）。設定でオンのときだけ動く */}
      {downloads.supportsDownloads && baseUrl && (
        <SmartDownloader
          enabled={prefs.smart}
          online={online}
          baseUrl={baseUrl}
          quality={prefs.quality}
          capBytes={prefs.smartCapGb * 1e9}
          entries={entries}
          serverIdOf={(trackId) => byId.get(trackId)?.server?.id ?? null}
          lastListenAt={(serverId) => heardAt(byId.get(serverId)?.track.id ?? "")}
          protectedTrackIds={() => playlists.filter((p) => p.scope === "personal").flatMap((p) => p.track_ids)}
          busy={downloads.isSaving}
          onChanged={downloads.refreshOffline}
        />
      )}
      {/* 一括ダウンロードの進み具合（画面右下。^ / ⌄ で曲の一覧を開閉） */}
      {batch && (
        <DownloadPanel
          batch={batch}
          open={open}
          onToggle={() => setOpen((v) => !v)}
          onCancel={() => void downloads.cancelOffline()}
          onClose={() => downloads.setBatch(null)}
        />
      )}
      {active && confirmRemoveLocal && (
        <ConfirmDialog
          title={t("lib.confirmRemoveLocalTitle", { count: confirmRemoveLocal.length })}
          message={t("lib.confirmRemoveLocalMsg")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => {
            setConfirmRemoveLocal(null);
            void downloads.removeFromDevice(confirmRemoveLocal);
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
            setConfirmDropOffline(null);
            void downloads.dropOffline(confirmDropOffline);
          }}
          onCancel={() => {
            setConfirmDropOffline(null);
            downloads.bulkOfflineButton.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
