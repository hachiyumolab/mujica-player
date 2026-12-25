// 「プレイリストに追加」のメニューの項目（新規プレイリスト、線、今あるプレイリスト）。再生画面のボタンと、キューの右クリックで共通。
import { t } from "../i18n";
import { notifyFailure, undoWith, type Notify } from "../NoticeToast";
import { useLibrary } from "../library/LibraryContext";
import { isPersonalList } from "../listening/listeningData";
import { describeError } from "../qiDrive/errors";
import type { MenuEntry } from "../screens/TrackMenu";

export function usePlaylistEntries(notify: Notify) {
  const { addToPlaylist, byId, online, playlists } = useLibrary();

  async function add(playlistId: string, ids: string[]) {
    try {
      const result = await addToPlaylist(playlistId, ids);
      notify(result.message, result.playlistId, undoWith(result.undo, notify));
    } catch (error) {
      notifyFailure(notify, t("now.addFailed", { error: describeError(String(error)) }));
    }
  }

  return (ids: string[], onCreate: () => void): MenuEntry[] => {
    const deviceOnly = ids.some((id) => {
      const entry = byId.get(id);
      return !!entry?.device && !entry.server;
    });
    // いいね・お気に入りは、評価のボタンで付け外しするので、ここには出さない
    const entries: MenuEntry[] = playlists.filter((playlist) => !isPersonalList(playlist.id)).map((playlist) => {
      const alreadyAdded = ids.every((id) => playlist.track_ids.includes(id));
      const needsUpload = playlist.scope === "server" && deviceOnly;
      return {
        kind: "item",
        label: alreadyAdded ? t("now.alreadyAdded", { name: playlist.name })
          : needsUpload && online ? t("now.uploadAndAdd", { name: playlist.name }) : playlist.name,
        disabled: !playlist.writable || alreadyAdded || (needsUpload && !online),
        onSelect: () => void add(playlist.id, ids),
      };
    });
    if (entries.length) entries.unshift({ kind: "divider" });
    return [{ kind: "item", label: t("now.newPlaylistMenu"), onSelect: onCreate }, ...entries];
  };
}
