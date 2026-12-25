// 開いたプレイリストの見出し。再生・ダウンロード・曲の追加のボタンと、「…」のメニュー（名前の変更・削除）
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { MoreIcon, NoteIcon, PlusIcon } from "../icons";
import { isComposingKey } from "../keyboard";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary } from "../library/LibraryContext";
import { MarqueeLabel } from "../MarqueeLabel";
import { ConfirmDialog } from "./ConfirmDialog";
import { DetailHead } from "./DetailHead";
import { PlaylistDownloadButton } from "./DownloadCells";
import { playlistEditEntries } from "./LibraryMenus";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import type { useLibraryEdits } from "./useLibraryEdits";
import type { LibraryDownloads } from "./useLibraryDownloads";

export function PlaylistHead({ playlist, renaming, cover, trackIds, length, empty, playback, downloads, edits, toolSlot, onAddSongs, onPast, onDeleted }: {
  playlist: LibraryPlaylist;
  renaming: boolean; // 開いたときから、名前の変更を始めるか
  cover: { stacked: boolean; node: ReactNode } | null;
  trackIds: string[]; // 表に出している曲（絵をドラッグして運ぶ）
  length: string; // 曲数と合計時間
  empty: boolean; // 曲が無いか（押せないボタンを並べない。曲の追加は、下の空の画面に出す）
  playback: ReactNode; // 再生・シャッフル・キューのボタン
  downloads: LibraryDownloads;
  edits: ReturnType<typeof useLibraryEdits>;
  toolSlot: HTMLElement | null; // スマホの、画面の右上。無ければ、見出しのボタンの最後に並べる
  onAddSongs: () => void;
  onPast: () => void; // 前の選曲を、振り返りで見る
  onDeleted: () => void;
}) {
  const { loading, listening } = useLibrary();
  const { busy } = edits;
  const [name, setName] = useState<string | null>(renaming ? playlist.name : null); // 変更中の名前（変更していないときは null）
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);

  const entries: MenuEntry[] = [];
  // 前の「新しいリストに切り替える」で残した過去の選曲は、振り返りで見られる
  if (playlist.id === "personal-current" && listening.profile.past.length) entries.push({ kind: "item", label: t("lib.viewPast"), onSelect: onPast });
  const failedName = useRef<string | null>(null); // 保存できなかった名前
  async function save(next: string) {
    if (await edits.rename(playlist, next)) setName(null);
    else failedName.current = next;
  }
  const edit = playlistEditEntries(playlist, busy || loading, {
    onRename: () => setName(playlist.name), onDuplicate: () => void edits.duplicate(playlist), onDelete: () => setConfirmDelete(true),
  });
  if (entries.length && edit.length) entries.push({ kind: "divider" });
  entries.push(...edit);

  // プレイリストを編集する操作。再生のボタンとは分けて置く
  const tools = (
    <>
      {/* いいね・お気に入りは、曲に付けた印の一覧なので、ここから曲を入れるボタンは出さない */}
      {!empty && playlist.writable && playlist.scope !== "personal" && (
        <button type="button" className="btn lib-head-more" disabled={busy || loading} aria-label={t("pladd.add")} title={t("pladd.add")} onClick={onAddSongs}><PlusIcon /></button>
      )}
      {entries.length > 0 && (
        <button type="button" className="btn lib-head-more" aria-haspopup="menu" aria-expanded={!!menu} aria-label={t("lib.playlistActions")} title={t("lib.playlistActions")}
          onClick={(e) => {
            const opener = e.currentTarget;
            const r = opener.getBoundingClientRect();
            setMenu((cur) => (cur ? null : { x: r.right - 220, y: r.bottom + 4, opener }));
          }}><MoreIcon /></button>
      )}
    </>
  );

  return (
    <>
      <DetailHead className={playlist.scope === "personal" ? "personal-list-head" : undefined}
        artClass={cover?.stacked ? "pl stack" : "pl"} art={cover?.node ?? <NoteIcon />} trackIds={trackIds} dragLabel={playlist.name}
        kind={t("nav.playlists")}
        title={name === null ? <h2 className="lib-head-title"><MarqueeLabel className="lib-head-label" text={playlist.name} /></h2> : (
          <form
            className="lib-rename"
            onSubmit={(e) => {
              e.preventDefault();
              void save(name);
            }}
            onMouseDown={(e) => { if (e.target instanceof HTMLButtonElement) e.preventDefault(); }} // 「キャンセル」を押したときに、下の onBlur で先に保存しない
          >
            <input
              autoFocus
              aria-label={t("sidebar.renameField")}
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || isComposingKey(e.nativeEvent)) return;
                e.preventDefault(); // 名前の変更だけをやめる（選択などは外さない）
                setName(null);
              }}
              // ほかを押したら確定（空なら取り消し）。保存できなかった名前は、直すか「保存」を押すまで送らない
              onBlur={() => { if (!name.trim()) setName(null); else if (failedName.current !== name) void save(name); }}
            />
            <button type="submit" className="btn primary" disabled={busy || !name.trim()}>{t("lib.save")}</button>
            <button type="button" className="btn" onClick={() => setName(null)}>{t("lib.stop")}</button>
          </form>
        )}
        sub={<>{length}{playlist.pending && t("lib.pendingSend")}</>}>
        {!empty && playback}
        {!empty && downloads.showColumn && <PlaylistDownloadButton ids={playlist.track_ids} downloads={downloads} />}
        {toolSlot ? createPortal(tools, toolSlot) : <div className="lib-head-tools">{tools}</div>}
      </DetailHead>
      {menu && <TrackMenu {...menu} anchor entries={entries} onClose={() => setMenu(null)} />}
      {confirmDelete && (
        <ConfirmDialog
          title={t("sidebar.deleteConfirm", { name: playlist.name })}
          message={t("sidebar.deleteConfirmMessage")}
          confirmLabel={t("common.delete")}
          dopa="remove"
          onConfirm={() => {
            setConfirmDelete(false);
            void edits.deleteOpen(playlist).then((ok) => { if (ok) onDeleted(); });
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}
