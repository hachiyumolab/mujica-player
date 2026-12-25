// アルバム・アーティスト・ジャンル・プレイリストの表（GroupTable.tsx）に出す、行と列。
import type { CSSProperties, ReactNode } from "react";
import { t } from "../i18n";
import { NoteIcon, PlaylistIcon } from "../icons";
import type { LibraryPlaylist } from "../library/catalog";
import type { GroupColumn, GroupRow } from "./GroupTable";
import { genreHue, genreName } from "./genreStyle";
import type { GridKind } from "./gridView";
import { formatServerDay } from "./jobs";
import { isUnsetLabel, coverAt, type Album, type ArtistGroup, type GenreGroup, type Track } from "./libraryData";
import { formatTotal } from "./playback";

type Source = {
  albums: Album[];
  artists: ArtistGroup[];
  genres: GenreGroup[];
  playlists: LibraryPlaylist[];
  playlistCover: (id: string, trackIds: string[], small: boolean) => { node: ReactNode } | null;
  artOf: (id: string, hasCover: boolean) => string | null;
  trackById: ReadonlyMap<string, Track>;
  addedOf: (ids: string[]) => string; // いちばん新しく追加された曲の日時
  playsSum: (ids: string[]) => number; // 中の曲の再生回数の合計
};

// まとまりの表に出す行と列
export function groupTableModel(kind: GridKind, { albums, artists, genres, playlists, playlistCover, artOf, trackById, addedOf, playsSum }: Source): { rows: GroupRow[]; titleLabel: string; columns: GroupColumn[]; thumbShape: "square" | "round" } {
  const secOf = (ids: string[]) => ids.reduce((sum, id) => sum + (trackById.get(id)?.durationSec ?? 0), 0);
  // 追加日は日付だけ（「2026年11月26日」）
  const dateOf = (ids: string[]) => formatServerDay(addedOf(ids));
  const common = (ids: string[]) => ({
    count: t("common.songCount", { count: ids.length }),
    time: formatTotal(secOf(ids)),
    added: dateOf(ids),
    plays: playsSum(ids) > 0 ? t("lib.playsCount", { count: playsSum(ids) }) : "—",
  });
  const cols: Record<string, GroupColumn> = {
    artist: { id: "artist", label: t("sort.artist"), className: "c-artist", sortKey: "artist" },
    albums: { id: "albums", label: t("sort.album"), className: "c-small c-albums-count" },
    count: { id: "count", label: t("sort.count"), className: "c-small c-count", sortKey: "count" },
    time: { id: "time", label: t("lib.totalTime"), className: "c-small c-total-time" },
    added: { id: "added", label: t("sort.added"), className: "c-date", sortKey: "added" },
    plays: { id: "plays", label: t("sort.plays"), className: "c-small c-plays", sortKey: "plays" },
  };
  if (kind === "playlists") {
    return {
      titleLabel: t("nav.playlists"),
      thumbShape: "square",
      columns: [cols.count, cols.time, { ...cols.added, label: t("sort.created") }],
      rows: playlists.map((p) => {
        return { key: p.id, title: p.name, trackIds: p.track_ids,
          thumb: playlistCover(p.id, p.track_ids, true)?.node ?? <PlaylistIcon />,
          cells: { ...common(p.track_ids), added: formatServerDay(p.created_at) } };
      }),
    };
  }
  if (kind === "albums") {
    return {
      titleLabel: t("sort.album"),
      thumbShape: "square",
      columns: [cols.artist, cols.count, cols.time, cols.added, cols.plays],
      rows: albums.map((a) => {
        const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
        return { key: a.key, title: a.title, sub: a.artist, trackIds: a.trackIds,
          thumb: art ? <img src={coverAt(art, 160)} alt="" loading="lazy" draggable={false} /> : <NoteIcon />,
          cells: { artist: a.artist, ...common(a.trackIds) } };
      }),
    };
  }
  if (kind === "artists") {
    return {
      titleLabel: t("sort.artist"),
      thumbShape: "round",
      columns: [cols.albums, cols.count, cols.time, cols.added, cols.plays],
      rows: artists.map((a) => {
        const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
        return { key: a.name, title: a.name, trackIds: a.trackIds,
          thumb: art ? <img src={coverAt(art, 160)} alt="" loading="lazy" draggable={false} /> : <span className="group-initial">{isUnsetLabel(a.name) ? "?" : [...a.name][0]}</span>,
          cells: { albums: t("lib.albumCountCell", { count: a.albumCount }), ...common(a.trackIds) } };
      }),
    };
  }
  return {
    titleLabel: t("sort.genre"),
    thumbShape: "square",
    columns: [cols.count, cols.time, cols.added, cols.plays],
    rows: genres.map((g) => {
      const hue = genreHue(g.genre);
      return { key: g.genre, title: genreName(g.genre), trackIds: g.trackIds,
        // ジャンルは、タイルと同じ色の小さな四角
        thumb: <span className={hue === null ? "group-genre none" : "group-genre"}
          style={hue === null ? undefined : ({ "--genre-hue": hue } as CSSProperties)}><NoteIcon /></span>,
        cells: common(g.trackIds) };
    }),
  };
}
