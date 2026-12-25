// ライブラリの曲を端末に保存する・消す、端末の曲をサーバーに送る、という操作と、その進み具合。
// 画面の部品（DownloadCells.tsx・LibraryDownloads.tsx）は、ここが返す値と関数を使う。
import { useEffect, useMemo, useRef, useState } from "react";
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
} from "../qiDrive/client";
import { describeError, failureList } from "../qiDrive/errors";
import { t } from "../i18n";
import { IS_PWA } from "../pwa";
import { notifyFailure, type Notify } from "../NoticeToast";
import { useLibrary } from "../library/LibraryContext";
import { isOwnerBusy, ownerKey } from "../library/downloadOwner";
import { getDownloadPreferences } from "../library/smartDownload";
import { enqueueWork, isWorking } from "../library/workQueue";
import { cancelRest, finishItem, newBatch, progressItem, startItem, type DownloadBatch } from "./downloadBatch";

export type LibraryDownloads = ReturnType<typeof useLibraryDownloads>;

export function useLibraryDownloads({ active, preview, baseUrl, setNotice }: {
  active: boolean;
  preview: boolean; // 戻る操作の間だけ、後ろに見せる画面か（保存には触らない）
  baseUrl: string;
  setNotice: Notify;
}) {
  const { tracks: catalog, byId, demo, online, offline, setOffline, reload } = useLibrary();
  const supportsDownloads = !demo && !IS_PWA;
  const [offlineMeta, setOfflineMeta] = useState<Map<string, OfflineEntry>>(new Map()); // 保存の記録（サーバーの曲 ID → 品質・自分で保存したか自動か）
  const [confirmDropOffline, setConfirmDropOffline] = useState<string[] | null>(null); // ダウンロードをまとめて削除する前の確認
  const [confirmRemoveLocal, setConfirmRemoveLocal] = useState<string[] | null>(null); // 端末から削除する前の確認（未アップロードの曲を含むとき）
  const [uploading, setUploading] = useState<Set<string>>(new Set()); // サーバーに送っている曲
  const uploadingIds = useRef(new Set<string>()); // 送っている曲と、送る順番を待っている曲（二重に送らない）
  const bulkOfflineButton = useRef<HTMLButtonElement>(null); // ダウンロードをまとめて削除するボタン（確認をやめたら、ここへ戻る）
  const offlineRead = useRef(0); // 読み直しの番号（古い返事を使わない）
  const offlineLock = useRef(false); // 保存か削除が動いているか（同時に 1 つだけにする）
  const cancelRequested = useRef(false); // 一括保存の「中止」を押したか
  const [batch, setBatch] = useState<DownloadBatch | null>(null); // 一括保存の進み具合（右下のパネル。終わっても、閉じるまで残す）
  const [offlineWork, setOfflineWork] = useState<{ ids: ReadonlySet<string>; completed: number; total: number; downloading: boolean; owner: string } | null>(null);
  // 動いている保存のあとに始める、順番待ちの保存（別の一覧のボタンを押したとき）
  const [offlineQueue, setOfflineQueue] = useState<{ ids: string[]; options: { force?: boolean }; owner: string }[]>([]);
  // その一覧（ids）の保存が、動いている・順番待ちのどちらかか。ボタンを止め、ぐるぐるを出すのに使う
  const savingNow = (ids: readonly string[]) => isOwnerBusy(offlineWork, offlineQueue, ownerKey(ids));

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
  // サーバーに送っていない曲（この端末にだけある）
  const unsentIds = useMemo(
    () => new Set(online && baseUrl ? catalog.filter((entry) => entry.device && !entry.server).map((entry) => entry.track.id) : []),
    [baseUrl, catalog, online],
  );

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
      // 元に戻すときは、同じ曲をもう一度保存する（進み具合は右下のパネル）
      setNotice(targets.length === 1 ? t("lib.dlDeletedOne") : t("lib.dlDeletedMany", { count: targets.length }), undefined,
        online && baseUrl ? () => void saveOffline(targets, { force: true }) : undefined);
    } catch (e) {
      notifyFailure(setNotice, t("lib.deleteFailed", { error: describeError(String(e)) }));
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
      return entry?.device && !entry.server && !uploadingIds.current.has(id) ? [{ id, path: entry.device.path, title: entry.track.title ?? "" }] : [];
    });
    if (!online || !baseUrl || !targets.length) return;
    const url = baseUrl;
    for (const { id } of targets) uploadingIds.current.add(id);
    setUploading(new Set(uploadingIds.current));
    // 送っている途中なら、断らずに列に並べる
    if (isWorking()) setNotice(t("work.queued", { count: targets.length }));
    await enqueueWork(async () => {
      let sent = 0;
      const failed: string[] = [];
      for (const [i, target] of targets.entries()) {
        setNotice(t("qd.uploading", { i: i + 1, n: targets.length }));
        try {
          await uploadFile(url, "", target.path);
          sent += 1;
        } catch (e) {
          failed.push(`${target.title}（${describeError(String(e))}）`);
        }
      }
      setNotice(failed.length === 0 ? t("qd.uploaded", { count: sent }) : t(sent === 0 ? "add.uploadFailed" : "add.uploadedPartial", { count: sent || failed.length, failed: failureList(failed) }));
      for (const { id } of targets) uploadingIds.current.delete(id);
      setUploading(new Set(uploadingIds.current));
      if (sent > 0) reload();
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
        notifyFailure(setNotice, t("lib.deleteFailed", { error: describeError(String(e)) }));
      } finally {
        reload();
      }
    });
  }

  // アップロードしていない曲は、削除するとアプリで聴けなくなるので、確認する
  function askRemoveFromDevice(trackIds: string[]) {
    const ids = trackIds.filter((id) => byId.get(id)?.device);
    if (ids.some((id) => !byId.get(id)?.server)) setConfirmRemoveLocal(ids);
    else void removeFromDevice(ids);
  }

  return {
    supportsDownloads,
    hasServer: !!baseUrl,
    showColumn: supportsDownloads && (!!baseUrl || localPaths.size > 0), // 曲の表に「保存」の列を出すか
    // その曲（まとまり）が、すべて端末にあるか
    isAllSaved: (ids: readonly string[]) => !!baseUrl && ids.length > 0 && ids.every((id) => localPaths.has(id)),
    localPaths, downloadedIds, downloadSources, unsentIds, offlineMeta, uploading, offlineWork, savingNow, isSaving: () => offlineLock.current,
    saveOffline, cancelOffline, dropOffline, keepOffline, uploadTracks, removeFromDevice, askRemoveFromDevice, refreshOffline,
    confirmDropOffline, setConfirmDropOffline, bulkOfflineButton, confirmRemoveLocal, setConfirmRemoveLocal,
    batch, setBatch,
  };
}
