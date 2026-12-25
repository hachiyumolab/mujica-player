// キューの曲のメニュー（右クリック、スマホでは長押し）。再生キューと再生画面で共通。
import { useCallback, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { TOUCH } from "../device";
import { t } from "../i18n";
import { undoWith, type Notify } from "../NoticeToast";
import { useLibrary } from "../library/LibraryContext";
import { NewPlaylistDialog, type NewPlaylistTracks } from "../screens/NewPlaylistDialog";
import { TrackMenu, type MenuEntry } from "../screens/TrackMenu";
import { useLongPress } from "../screens/useLongPress";
import { usePlayer, type QueueItem } from "./PlayerContext";
import { usePlaylistEntries } from "./usePlaylistEntries";

export function useQueueMenu(notify: Notify) {
  const p = usePlayer();
  const { byId } = useLibrary();
  const playlistEntries = usePlaylistEntries(notify);
  const longPress = useLongPress();
  const [menu, setMenu] = useState<{ x: number; y: number; pressed?: HTMLElement; items: QueueItem[] } | null>(null);
  const [creating, setCreating] = useState<NewPlaylistTracks | null>(null);
  const close = useCallback(() => setMenu(null), []);

  // キューから外して、元に戻せる通知を出す
  function drop(count: number, remove: () => () => void) {
    const undo = remove();
    notify(t("queue.cleared", { count }), undefined, undoWith(async () => undo(), notify));
  }

  function entriesFor(items: QueueItem[]): MenuEntry[] {
    const label = items.length === 1 ? items[0].title : t("common.songCount", { count: items.length });
    const ids = [...new Set(items.flatMap((item) => byId.get(item.id)?.track.id ?? []))];
    const waiting = new Set(p.upcoming().map(({ item }) => item));
    const removable = items.filter((item) => waiting.has(item));
    const entries: MenuEntry[] = [{ kind: "heading", label }];
    if (removable.length) entries.push({ kind: "item", label: t("queue.remove"), dopa: "remove", onSelect: () => drop(removable.length, () => p.removeFromQueue(removable)) });
    if (ids.length) entries.push({ kind: "heading", label: t("now.addToPlaylist") }, ...playlistEntries(ids, () => setCreating({ ids, label })));
    return entries;
  }

  return {
    drop,
    // 行に付ける。items：メニューの対象（選んでいる行の上なら、選んだ曲すべて）。onHold：長押しでメニューを開くとき
    events: (items: () => QueueItem[], onHold?: () => void) => ({
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        if (!TOUCH) setMenu({ x: event.clientX, y: event.clientY, items: items() }); // 指の端末は、長押しで開く
      },
      onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
        longPress.start(event, (at) => {
          onHold?.();
          setMenu({ ...at, items: items() });
        });
      },
    }),
    element: (
      <>
        {menu && <TrackMenu x={menu.x} y={menu.y} pressed={menu.pressed} entries={entriesFor(menu.items)} onClose={close} />}
        {creating && <NewPlaylistDialog tracks={creating} notify={notify} onClose={() => setCreating(null)} />}
      </>
    ),
  };
}
