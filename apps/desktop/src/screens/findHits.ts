// 検索の結果の上に出す、アーティストとアルバムを選ぶ
import {
  artistNamesOf, byNameRank, composerNamesOf, groupAlbums, groupArtists, isUnsetLabel, searchAlbums, type Album, type ArtistGroup, type Track,
} from "./libraryData";
import { nameMatches } from "../searchText";

const HITS_MAX = 3; // それぞれに出す数

// 名前が一致したもの（named）を先に、残りは当たった曲が多い順に並べる（「不明」は出さない）
function fill<T extends { trackIds: string[] }>(named: T[], groups: T[], nameOf: (group: T) => string): T[] {
  const rest = groups.filter((group) => !named.includes(group) && !isUnsetLabel(nameOf(group))).sort((a, b) => b.trackIds.length - a.trackIds.length);
  return [...named, ...rest].slice(0, HITS_MAX);
}

// 名前が一致したものに続けて、当たった曲のアーティストとアルバムも出す（曲名で探しても、入っているアルバムを開ける）。
// matched は当たった曲、all は検索する前の曲
export function findHits(matched: Track[], all: Track[], query: string): { artists: ArtistGroup[]; albums: Album[] } {
  // 名前の一致の強さが同じなら、曲の多いアーティストを先に出す
  const artistGroups = groupArtists(matched, false, query).sort((a, b) => b.trackIds.length - a.trackIds.length);
  const albumGroups = groupAlbums(matched);
  const artists = fill(byNameRank(artistGroups.filter((a) => nameMatches(a.name, query)), (a) => a.name, query), artistGroups, (a) => a.name);
  const albums = fill(searchAlbums(albumGroups, query), albumGroups, (a) => a.title);
  // 曲数と、メニューの「再生」などの対象は、当たった曲だけではなく、そのアーティスト・アルバムの曲すべてにする
  const names = new Set(artists.map((a) => a.name));
  const theirs = all.filter((track) => [...artistNamesOf(track, false), ...composerNamesOf(track)].some((name) => names.has(name)));
  const allArtists = new Map(groupArtists(theirs, false, query).map((a) => [a.name, a]));
  const allAlbums = new Map(groupAlbums(all).map((a) => [a.key, a]));
  return { artists: artists.map((a) => allArtists.get(a.name) ?? a), albums: albums.map((a) => allAlbums.get(a.key) ?? a) };
}
