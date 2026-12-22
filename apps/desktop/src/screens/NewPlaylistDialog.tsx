// 新しいプレイリストを作る窓。再生画面（今の曲 1 曲）と曲の一覧（選んだ曲）では曲を入れて作り、プレイリストの一覧では空のまま作る。
// 名前を入力している間に一覧や曲が変わっても、はじめに渡された曲を入れる
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import type { Notify } from "../NoticeToast";
import { useLibrary } from "../library/LibraryContext";
import { playlistNameError } from "./libraryData";
import { describeError } from "../qiDrive/errors";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { useEscape } from "../useEscape";
import "./NewPlaylistDialog.css";

export type NewPlaylistTracks = { ids: string[]; label: string }; // label：1 曲なら曲名、複数なら「N 曲」

export function NewPlaylistDialog({ tracks, onClose, onCreated, notify }: {
  tracks?: NewPlaylistTracks; // 無ければ、空のプレイリストを作る
  onClose: () => void;
  onCreated?: (id: string) => void; // 作れたとき（閉じる前）
  notify: Notify;
}) {
  const { api } = useLibrary();
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const dialog = panel.current;
    dialog?.showModal();
    input.current?.focus();
    return () => dialog?.close();
  }, []);

  useEscape(() => {
    if (!saving) onClose();
  });

  async function save() {
    if (saving) return;
    const problem = playlistNameError(name);
    if (problem) {
      setError(problem);
      input.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.createPlaylist(name.trim(), tracks?.ids);
      notify(!tracks ? t("sidebar.created", { name: created.name })
        : tracks.ids.length === 1 ? t("now.createdWithOne", { name: created.name })
        : t("sidebar.createdWith", { name: created.name, count: tracks.ids.length }), created.id);
      onCreated?.(created.id);
      onClose();
    } catch (error) {
      setError(t("now.createFailed", { error: describeError(String(error)) }));
      setSaving(false);
    }
  }

  return createPortal(
    <dialog ref={panel} className="modal now-new-playlist" aria-labelledby={titleId} aria-modal="true"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
>
      <h2 className="modal-title" id={titleId}>{t("now.newPlaylist")}</h2>
      {tracks && <p className="now-new-playlist-track">{t("now.trackToAdd", { title: tracks.label })}</p>}
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="now-new-playlist-name">
          {t("now.playlistName")}
          <input ref={input} value={name} disabled={saving}
            onChange={(event) => { setName(event.currentTarget.value); setError(null); }} />
        </label>
        {error && <p className="now-new-playlist-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="btn primary" disabled={saving || !name.trim()}>
            {t(saving ? "now.creating" : tracks ? "now.createAndAdd" : "common.create")}
          </button>
        </div>
      </form>
      <OverlayScrollbar />
    </dialog>,
    document.body,
  );
}
