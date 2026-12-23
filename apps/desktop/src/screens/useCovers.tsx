// ジャケットの選び方。曲の絵の場所、プレイリストの顔、アルバムの見出しの絵を決める
import { useCallback, type ReactNode } from "react";
import { useLibrary } from "../library/LibraryContext";
import { MARK_LISTS } from "../listening/listeningData";
import { usePlayer } from "../player/PlayerContext";
import { MARK_CHOICES, MARK_ICONS } from "../player/TrackMarks";
import { CoverStack } from "./AlbumStack";
import { coverAt, coverUrl, distinctCovers, MAX_STACKED_COVERS, pickCovers, type Album, type Track } from "./libraryData";

export function useCovers({ baseUrl, coverSeed, trackById, tracksOf }: {
  baseUrl: string;
  coverSeed: number;
  trackById: ReadonlyMap<string, Track>;
  tracksOf: (ids: string[]) => Track[];
}) {
  const { byId, online } = useLibrary();
  const player = usePlayer();

  // ジャケットの URL（サーバーの曲で、ジャケットがあるときだけ）
  const coverOf = useCallback((id: string, hasCover: boolean) => {
    const server = byId.get(id)?.server;
    return baseUrl && hasCover && server ? coverUrl(baseUrl, server.id, server.cover_hash ?? undefined) : null;
  }, [baseUrl, byId]);
  const artOf = useCallback((id: string, hasCover: boolean) => (online ? coverOf(id, hasCover) : null), [online, coverOf]);

  // プレイリストの顔。いろいろなアルバムの曲が入るので、アルバムの一覧と同じように、ジャケットが何種類もあれば重ね、
  // 1 種類ならその絵にする。絵が無いときは、いいね・お気に入りは評価の印、ほかは null（呼ぶ側の印を出す）。
  // small は表の行の小さな絵（重ねると見えないので 1 枚にする）
  function playlistCover(id: string, trackIds: string[], small = false): { stacked: boolean; node: ReactNode } | null {
    const single = (src: string) => ({ stacked: false, node: <img src={coverAt(src, small ? 160 : 480)} alt="" loading="lazy" draggable={false} /> });
    const mark = MARK_CHOICES.find((kind) => MARK_LISTS[kind] === id);
    const covers = pickCovers(distinctCovers(tracksOf(trackIds)), coverSeed, mark ?? id).map((trackId) => artOf(trackId, true)).filter((url): url is string => url !== null);
    if (!covers.length) {
      if (mark) {
        const Icon = MARK_ICONS[mark];
        return { stacked: false, node: <span className={`mark-art mark-${mark}`}><Icon filled /></span> };
      }
      // 絵の印が無い曲（端末の曲など）でも、読める絵があれば、最初のものを出す
      for (const trackId of trackIds) {
        const art = artOf(trackId, trackById.get(trackId)?.hasCover === true);
        if (art) return single(art);
      }
      return null;
    }
    if (small || covers.length === 1) return single(covers[0]);
    return { stacked: true, node: <CoverStack stack={covers.map((src) => coverAt(src, 480))} seed={coverSeed} salt={mark ?? id} /> };
  }

  // アルバムの見出しの絵。ジャケットが何種類もあれば、一覧のタイルと同じように重ねる（見出しは大きいので、乗せても散らさない）。
  // 再生中の曲がこのアルバムにあれば、その曲の絵を表にする
  function albumHeadStack({ key, coverTrackIds, trackIds }: Album): string[] {
    if (coverTrackIds.length < 2) return [];
    const playing = player.current ? trackById.get(player.current.id) : undefined;
    const here = playing?.hasCover && trackIds.includes(playing.id) ? playing : null;
    const same = here && coverTrackIds.find((id) => trackById.get(id)?.coverHash === here.coverHash);
    const picked = here
      ? [here.id, ...pickCovers(coverTrackIds.filter((id) => id !== same), coverSeed, key, MAX_STACKED_COVERS - 1)]
      : pickCovers(coverTrackIds, coverSeed, key);
    return picked.map((id) => artOf(id, true)).filter((url): url is string => url !== null);
  }

  return { coverOf, artOf, playlistCover, albumHeadStack };
}
