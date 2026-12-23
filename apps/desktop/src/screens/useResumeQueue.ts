// アプリを開いたとき、前に聴いていたキューと位置を戻す（保存しているのは PlayerContext）。1 回だけ試す
import { useEffect, useRef } from "react";
import { usePlayer, type QueueItem } from "../player/PlayerContext";
import { survivingQueue } from "../player/queue";
import { useLibrary } from "../library/LibraryContext";
import type { Track } from "./libraryData";
import { SEASONS } from "./seasonalData";

export function useResumeQueue({ preview, tracks, playable, supportsDownloads, toItems, coverOf }: {
  preview: boolean;
  tracks: Track[];
  playable: (track: Track) => boolean;
  supportsDownloads: boolean;
  toItems: (list: Track[], art: (id: string, hasCover: boolean) => string | null) => QueueItem[];
  coverOf: (id: string, hasCover: boolean) => string | null;
}) {
  const player = usePlayer();
  const { loading, serverError, deviceError, listeningScope } = useLibrary();
  const resumeChecked = useRef(false);
  useEffect(() => {
    if (preview || resumeChecked.current || player.current) return;
    let saved: { scope?: unknown; ids?: unknown; index?: unknown; position?: unknown; shuffled?: unknown; picked?: unknown; played?: unknown; season?: unknown; allSongs?: unknown };
    try {
      saved = JSON.parse(localStorage.getItem("mujica.resume") ?? "null");
    } catch {
      resumeChecked.current = true;
      return;
    }
    if (!saved || saved.scope !== listeningScope || !Array.isArray(saved.ids) || !saved.ids.length ||
        saved.ids.some((id) => typeof id !== "string") || typeof saved.position !== "number" ||
        !Number.isFinite(saved.position) || saved.position < 0 || typeof saved.index !== "number" ||
        !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= saved.ids.length) return;
    const ids: string[] = saved.ids;
    const byTrackId = new Map(tracks.map((track) => [track.id, track]));
    const queue = survivingQueue(ids, saved.index, saved.position, (id) => byTrackId.has(id));
    if (!queue) return;
    const settled = !loading && !serverError && !deviceError;
    // 端末に残した一覧だけで戻せるなら、サーバーの返事を待たずにプレーヤーを出す（通信が遅いときや、つながらないとき）。
    // 見つからない曲があれば、一覧が古いだけかもしれないので、読み終えてから除く
    if (!settled && queue.rows.length < ids.length) return;
    // 曲を端末に保存できるアプリでは、どちらの音源を使うかが決まるまで待つ
    if (supportsDownloads && (!settled || !playable(byTrackId.get(ids[queue.rows[queue.index]])!))) return;
    resumeChecked.current = true;
    const indices = (value: unknown) => {
      const kept = new Set(Array.isArray(value) ? value : []);
      return queue.rows.flatMap((row, i) => (kept.has(row) ? [i] : []));
    };
    const seasons: unknown[] = Array.isArray(saved.season) ? saved.season : [];
    const items = toItems(queue.rows.map((row) => byTrackId.get(ids[row])!), coverOf)
      .map((item, i) => ({ ...item, season: SEASONS.find(({ id }) => id === seasons[queue.rows[i]])?.id }));
    player.restoreQueue(items, queue.index, queue.position, saved.shuffled === true, indices(saved.picked), indices(saved.played), saved.allSongs === true);
  }, [loading, serverError, deviceError, listeningScope, tracks, playable, supportsDownloads, player.current, player.restoreQueue, toItems, coverOf]);
}
