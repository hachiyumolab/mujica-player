// アーティストとジャンルのページで、曲の上に並べるもの（アーティスト・アルバム・参加作品）を選ぶ
import {
  albumKeyOf, artistNames, groupAlbums, groupArtists, isUnsetLabel, type Album, type ArtistGroup, type Track,
} from "./libraryData";

export type PageSections = { artists: ArtistGroup[]; albums: Album[]; guest: Album[] };

// shown の曲が入っているアルバム。発売年の新しい順。曲数や再生の対象は、アルバムの曲すべてにする
function albumsWith(shown: Track[], all: Track[]): Album[] {
  const keys = new Set(shown.map(albumKeyOf));
  return groupAlbums(all.filter((track) => keys.has(albumKeyOf(track))))
    .filter((album) => !isUnsetLabel(album.title))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

// アーティストのページ。本人の名義のアルバムと、ほかの人の名義のアルバム（参加作品）に分ける。
// shown はページに出す曲、all はライブラリの曲
export function artistSections(shown: Track[], all: Track[], name: string, albumOnly: boolean): PageSections {
  const albums = albumsWith(shown, all);
  const own = (album: Album) => albumOnly || artistNames(album.artist).includes(name);
  return { artists: [], albums: albums.filter(own), guest: albums.filter((album) => !own(album)) };
}

// ジャンルのページ。アーティストは、このジャンルの曲が多い順
export function genreSections(shown: Track[], all: Track[]): PageSections {
  const full = new Map(groupArtists(all).map((artist) => [artist.name, artist]));
  const artists = groupArtists(shown).filter((artist) => !isUnsetLabel(artist.name))
    .sort((a, b) => b.trackIds.length - a.trackIds.length)
    .map((artist) => full.get(artist.name) ?? artist);
  return { artists, albums: albumsWith(shown, all), guest: [] };
}
