// 曲のジャンルの編集。編集できる曲を選り分け、窓を出し、変えた結果を保存する
import { useMemo, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { PencilIcon } from "../icons";
import { useLibrary } from "../library/LibraryContext";
import { GenrePicker } from "./GenrePicker";
import { genresByUse, withGenres } from "./genreStyle";
import type { Track } from "./libraryData";
import type { MenuEntry } from "./TrackMenu";
import type { useLibraryEdits } from "./useLibraryEdits";

export function useGenreEdit(tracks: Track[], { busy, editGenres }: ReturnType<typeof useLibraryEdits>): {
  opener: (targets: Track[]) => (() => void) | undefined; // 窓を開く処理。編集できる曲が無ければ undefined
  entries: (targets: Track[]) => MenuEntry[]; // メニューの項目。編集できる曲が無ければ空
  dialog: ReactNode;
} {
  const { byId, demo, online } = useLibrary();
  const [editing, setEditing] = useState<Track[] | null>(null);
  const library = useMemo(() => genresByUse(tracks), [tracks]);

  function opener(targets: Track[]) {
    // タグを書けるのは、サーバーにファイルがある曲だけ
    const editable = demo ? targets : online ? targets.filter((track) => byId.get(track.id)?.server && !track.missing) : [];
    return editable.length ? () => setEditing(editable) : undefined;
  }

  function entries(targets: Track[]): MenuEntry[] {
    const open = opener(targets);
    return open ? [{ kind: "item", label: t("genreEdit.menu"), icon: <PencilIcon />, disabled: busy, onSelect: open }] : [];
  }

  const dialog = editing && (
    <GenrePicker tracks={editing} library={library} onClose={() => setEditing(null)}
      onApply={(choices) => {
        setEditing(null);
        const changes = editing.map(({ id, genre }) => ({ id, from: genre, to: withGenres(genre, choices) })).filter(({ from, to }) => from !== to);
        if (changes.length) void editGenres(changes);
      }} />
  );
  return { opener, entries, dialog };
}
