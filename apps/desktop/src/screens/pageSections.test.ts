import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "./libraryData.ts";
import { artistSections, genreSections } from "./pageSections.ts";

const song = (id: string, artist: string, album: string, albumArtist: string, year?: number): Track => ({
  id, title: id, artist, album, albumArtist, taggedAlbumArtist: albumArtist, genre: "", durationSec: 1, missing: false, hasCover: false, sourcePath: id, format: "", addedAt: "", year,
});
const all = [
  song("1", "あお; みどり", "緑の盤", "みどり", 2020),
  song("2", "みどり", "緑の盤", "みどり", 2020),
  song("3", "あお", "古い盤", "あお", 2010),
  song("4", "あお", "新しい盤", "あお", 2024),
  song("5", "あお", "（不明）", "あお"),
];
const names = (list: { title: string; trackIds: string[] }[]) => list.map((a) => [a.title, a.trackIds.length]);

test("アーティストのページ：本人のアルバムは新しい順、ほかの人のアルバムは参加作品に分ける", () => {
  const { albums, guest, artists } = artistSections(all.filter((t) => t.artist.includes("あお")), all, "あお", false);
  assert.deepEqual(names(albums), [["新しい盤", 1], ["古い盤", 1]]);
  assert.deepEqual(names(guest), [["緑の盤", 2]]); // 曲数は、参加した曲だけでなくアルバム全体
  assert.deepEqual(artists, []);
});

test("ジャンルのページ：アーティストは、そのジャンルの曲が多い順。曲数はライブラリ全体", () => {
  const { artists, albums, guest } = genreSections([all[0], all[1]], all);
  assert.deepEqual(artists.map((a) => [a.name, a.trackIds.length]), [["みどり", 2], ["あお", 4]]);
  assert.deepEqual(names(albums), [["緑の盤", 2]]);
  assert.deepEqual(guest, []);
});
