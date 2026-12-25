// 選んだ曲やタイルをまとめて操作する帯。並びは「左：× と件数」「右：操作」。
// 操作は、キュー・プレイリスト・ダウンロード・評価 だけを見せる（スマホでは同じ幅で 1 列に並べる）。
// 消す系の操作（プレイリストから外す・ダウンロードを削除）は「…」にしまう（足す操作と並べると押し間違えるため）
import { useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { CloseIcon, DownloadedIcon, MoreIcon, PlaylistIcon, QueueIcon, ThumbsUpIcon } from "../icons";
import { useLibrary } from "../library/LibraryContext";
import { undoWith, type Notify } from "../NoticeToast";
import { MARK_CHOICES, MARK_LABELS } from "../player/TrackMarks";
import { describeError } from "../qiDrive/errors";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import type { LibraryDownloads } from "./useLibraryDownloads";

export function SelectionBar({ ids, label, tabSlot, busy, downloads, onClear, onQueue, onPick, removals, notify }: {
  ids: string[]; // 選んだ曲（タイルを選んだときは、その中の曲）
  label: string; // 選んだ数の表示
  tabSlot: HTMLElement | null; // スマホの下のタブ。あれば、タブの場所に、タブより高いパネルを出す（一覧は隠さない）
  busy: boolean;
  downloads: LibraryDownloads;
  onClear: () => void;
  onQueue: (next: boolean) => void;
  onPick: (at: { x: number; y: number; opener: HTMLElement }) => void; // 足すプレイリストの選択肢を開く・閉じる
  removals: MenuEntry[]; // 「…」に足す、外す・削除の操作
  notify: Notify;
}) {
  const { byId, canMark, setMark } = useLibrary();
  const [menu, setMenu] = useState<{ kind: "queue" | "rate" | "more"; x: number; y: number; opener: HTMLElement } | null>(null);
  const toDownload = ids.filter((id) => downloads.downloadSources.has(id)).length;

  const downloaded = ids.filter((id) => downloads.downloadedIds.get(id)?.length).length;
  const more: MenuEntry[] = [];
  if (downloads.showColumn && downloaded > 0) {
    more.push({ kind: "item", label: t("lib.deleteDownloadsMenu", { count: downloaded }), dopa: "remove", disabled: !!downloads.offlineWork,
      onSelect: () => { onClear(); void downloads.dropOffline(ids); } });
  }
  if (downloads.supportsDownloads) {
    const unsent = ids.filter((id) => downloads.unsentIds.has(id));
    const onDevice = ids.filter((id) => byId.get(id)?.device);
    if (unsent.length > 0) {
      more.push({ kind: "item", label: t("lib.uploadN", { count: unsent.length }), disabled: unsent.every((id) => downloads.uploading.has(id)),
        onSelect: () => { onClear(); void downloads.uploadTracks(unsent); } });
    }
    if (onDevice.length > 0) {
      more.push({ kind: "item", label: t("lib.removeLocalN", { count: onDevice.length }), danger: true, dopa: "remove",
        onSelect: () => { onClear(); downloads.askRemoveFromDevice(onDevice); } });
    }
  }
  more.push(...removals);

  // ボタンの上にメニューを開く（帯は画面の下にあるため）
  const above = (e: MouseEvent<HTMLButtonElement>) => {
    const opener = e.currentTarget;
    const r = opener.getBoundingClientRect();
    return { x: r.left, y: r.top - 6, opener };
  };
  const toggleMenu = (kind: "queue" | "rate" | "more") => (e: MouseEvent<HTMLButtonElement>) => {
    const at = above(e);
    setMenu((cur) => (cur?.kind === kind ? null : { kind, ...at }));
  };
  const entries = (kind: "queue" | "rate" | "more"): MenuEntry[] => {
    if (kind === "more") return more;
    if (kind === "queue") return [
      { kind: "item", label: t("queueChoice.next"), onSelect: () => onQueue(true) },
      { kind: "item", label: t("lib.queueAppend"), onSelect: () => onQueue(false) },
    ];
    return MARK_CHOICES.map((mark) => ({
      kind: "item", label: t(MARK_LABELS[mark].off), dopa: mark,
      onSelect: () => void setMark(mark, ids).then((result) => notify(result.message, result.playlistId, undoWith(result.undo, notify)),
        (error) => notify(t("lib.changeFailed", { error: describeError(String(error)) }))),
    }));
  };

  const bar = (
    <div className="selbar" role="toolbar" aria-label={t("lib.selectionToolbar")}>
      <button type="button" className="selbar-clear" onClick={onClear} aria-label={t("lib.clearSelection")} title={t("lib.clearSelectionHint")}>
        {tabSlot ? t("lib.clearSelection") : <CloseIcon />}
      </button>
      <span className="selbar-count" title={t("common.songCount", { count: ids.length })}>{label}</span>
      <div className="selbar-actions">
        <button type="button" className="selbar-btn" aria-haspopup="menu" aria-expanded={menu?.kind === "queue"} disabled={!ids.length} onClick={toggleMenu("queue")}>
          <QueueIcon /><span>{t("lib.queueShort")}</span>
        </button>
        <button type="button" className="selbar-btn" disabled={busy || !ids.length} title={t("now.addToPlaylist")} onClick={(e) => onPick(above(e))}>
          <PlaylistIcon /><span>{t("nav.playlists")}</span>
        </button>
        {downloads.showColumn && (
          <button type="button" className="selbar-btn" disabled={downloads.savingNow(ids) || toDownload === 0}
            title={toDownload === 0 ? t("lib.allOnDevice") : t("lib.downloadRemaining", { count: toDownload })}
            onClick={() => { onClear(); void downloads.saveOffline(ids); }}>
            <DownloadedIcon /><span>{t("lib.download")}</span>
          </button>
        )}
        {canMark && (
          <button type="button" className="selbar-btn" aria-haspopup="menu" aria-expanded={menu?.kind === "rate"} disabled={busy || !ids.length} onClick={toggleMenu("rate")}>
            <ThumbsUpIcon /><span>{t("mark.rate")}</span>
          </button>
        )}
      </div>
      {more.length > 0 && (
        <button type="button" className="selbar-btn selbar-more" aria-haspopup="menu" aria-expanded={menu?.kind === "more"}
          aria-label={t("lib.moreActions")} title={t("lib.moreActions")} onClick={toggleMenu("more")}>
          <MoreIcon />
        </button>
      )}
      {menu && <TrackMenu x={menu.x} y={menu.y} opener={menu.opener} above anchor onClose={() => setMenu(null)} entries={entries(menu.kind)} />}
    </div>
  );
  return tabSlot ? createPortal(bar, tabSlot) : bar;
}
