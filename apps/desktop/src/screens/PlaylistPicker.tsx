// 選んだ曲を足すプレイリストの選択肢（選択中の帯・曲のメニュー・行を払ったときに開く）。
import { t } from "../i18n";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary } from "../library/LibraryContext";
import { isPersonalList } from "../listening/listeningData";
import { TrackMenu, type MenuEntry } from "./TrackMenu";

export type PickerTarget = { x: number; y: number; ids: string[]; anchor: boolean }; // anchor：選択中の帯のボタンから開いたか

export function PlaylistPicker({ at, currentId, unsentIds, busy, onNew, onAdd, onClose }: {
  at: PickerTarget;
  currentId: string | null; // 開いているプレイリスト（選択肢に出さない）
  unsentIds: ReadonlySet<string>;
  busy: boolean;
  onNew: () => void;
  onAdd: (playlist: LibraryPlaylist) => void;
  onClose: () => void;
}) {
  const { playlists } = useLibrary();
  const { ids, anchor } = at;
  const needsUpload = ids.some((id) => unsentIds.has(id));
  return (
    <TrackMenu x={at.x} y={at.y} above={anchor} anchor={anchor} cascade={!anchor} onClose={onClose}
      entries={[
        { kind: "heading", label: t("lib.addSelectedTo", { count: ids.length }) },
        { kind: "item", label: t("now.newPlaylistMenu"), disabled: busy, onSelect: onNew },
        // いいね・お気に入りは、評価のボタンで付け外しするので、ここには出さない
        ...playlists.filter((p) => p.id !== currentId && !isPersonalList(p.id)).map((p): MenuEntry => {
          const already = ids.every((id) => p.track_ids.includes(id));
          return {
            kind: "item",
            label: already ? t("now.alreadyAdded", { name: p.name })
              : p.scope === "server" && needsUpload ? t("now.uploadAndAdd", { name: p.name }) : p.name,
            disabled: busy || !p.writable || already,
            onSelect: () => onAdd(p),
          };
        }),
      ]}
    />
  );
}
