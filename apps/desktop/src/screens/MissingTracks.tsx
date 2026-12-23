// 設定の「データ」：ファイルが見つからない曲の一覧。ふだんの画面には出さないので、ここで移動先を直すか、ライブラリから外す。
import { useState } from "react";
import { t } from "../i18n";
import { describeError } from "../qiDrive/errors";
import type { RelinkCandidates } from "../qiDrive/client";
import { useLibrary } from "../library/LibraryContext";
import { undoWith } from "../NoticeToast";
import { usePlayer } from "../player/PlayerContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { RelinkPanel } from "./RelinkPanel";
import { formatArtists, toTrack, type Track } from "./libraryData";

export function MissingTracks() {
  const { missing, online, api } = useLibrary();
  const player = usePlayer();
  const [relink, setRelink] = useState<{ track: Track; result: RelinkCandidates } | null>(null);
  const [confirm, setConfirm] = useState<Track[] | null>(null); // ライブラリから外す前に確かめる曲
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean; undo?: () => void } | null>(null);
  const tracks = missing.map(({ track }) => toTrack(track));
  if (tracks.length === 0 && !message) return null;

  // 操作を 1 つずつ行い、結果を出す
  async function run(work: () => Promise<string | null>, failed: "lib.candidatesFailed" | "lib.relinkFailed" | "lib.unregisterFailed") {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ text });
    } catch (e) {
      setMessage({ text: t(failed, { error: describeError(String(e)) }), failed: true });
    } finally {
      setBusy(false);
    }
  }
  const find = (track: Track) => run(async () => {
    setRelink(null);
    setRelink({ track, result: await api.relinkCandidates(track.id) });
    return null;
  }, "lib.candidatesFailed");
  const relinkTo = (id: string, path: string) => run(async () => {
    await api.relinkTrack(id, path);
    setRelink(null);
    return t("lib.relinked", { path });
  }, "lib.relinkFailed");
  const remove = (list: Track[]) => run(async () => {
    setRelink(null);
    const restore = await api.removeTracks(list.map(({ id }) => id));
    for (const { id } of list) player.forget(id);
    setMessage({ text: t("data.missingRemoved", { count: list.length }), undo: undoWith(restore, (text, _, undo) => setMessage({ text, undo })) });
    return null;
  }, "lib.unregisterFailed");

  return (
    <section className="set-section" aria-labelledby="missing-tracks-heading">
      <div className="set-section-heading">
        <h2 id="missing-tracks-heading">{t("data.missingHeading")}</h2>
        {tracks.length > 1 && (
          <button type="button" className="link" data-dopa="remove" disabled={busy || !online} onClick={() => setConfirm(tracks)}>{t("data.missingRemoveAll")}</button>
        )}
      </div>
      {tracks.length > 0 && (
        <>
          <p className="set-note">{t("data.missingNote")}</p>
          <ul className="set-pref-list missing-tracks">
            {tracks.map((track) => (
              <li key={track.id}>
                <div className="set-pref-row">
                  <span className="set-switch-copy">
                    <span className="set-label">{track.title}</span>
                    <span className="set-switch-description">{formatArtists(track.artist)} ・ {track.album}</span>
                    <span className="set-switch-description set-path">{track.sourcePath}</span>
                  </span>
                  <span className="missing-track-actions">
                    <button type="button" className="btn" disabled={busy || !online} onClick={() => void find(track)}>{t("lib.findNewLocation")}</button>
                    <button type="button" className="btn" data-dopa="remove" disabled={busy || !online} onClick={() => setConfirm([track])}>{t("lib.unregisterMenu")}</button>
                  </span>
                </div>
                {relink?.track.id === track.id && (
                  <RelinkPanel title={track.title} result={relink.result} busy={busy}
                    onPick={(path) => void relinkTo(track.id, path)} onClose={() => setRelink(null)} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {message && <p className={message.failed ? "set-msg ng" : "set-msg"} role="status">
        {message.text}{message.undo && <> <button type="button" className="link" onClick={message.undo}>{t("season.undo")}</button></>}
      </p>}
      {confirm && (
        <ConfirmDialog
          title={confirm.length === 1 ? t("lib.confirmRemoveTitle", { title: confirm[0].title }) : t("data.missingRemoveTitle", { count: confirm.length })}
          message={t("data.missingRemoveMsg")}
          confirmLabel={t("lib.remove")}
          dopa="remove"
          onConfirm={() => { setConfirm(null); void remove(confirm); }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}
