import assert from "node:assert/strict";
import { test } from "node:test";
import { findHits } from "./findHits.ts";
import { matchTracks, type Track } from "./libraryData.ts";

const song = (id: string, title: string, artist: string, album: string): Track => ({
  id, title, artist, albumArtist: artist, taggedAlbumArtist: artist, album, genre: "", durationSec: 1, hasCover: false,
} as unknown as Track);
const all = [
  song("1", "夜明け", "青い鳥", "旅の歌"),
  song("2", "朝の海", "青い鳥", "旅の歌"),
  song("3", "夕焼け", "青い鳥", "ハナビ"),
  song("4", "夜空", "白い雲", "星"),
  song("5", "夜道", "（不明）", "（不明）"),
];
const search = (query: string) => {
  const matched = matchTracks(all, query);
  const { artists, albums } = findHits(matched, all, query);
  return { songs: matched.map((t) => t.id), artists: artists.map((a) => [a.name, a.trackIds.length]), albums: albums.map((a) => [a.title, a.trackIds.length]) };
};

test("曲名で当たった曲の、アーティストとアルバムも出る。曲数は、当たった曲だけでなく全部を数える", () => {
  assert.deepEqual(search("夜明け"), { songs: ["1"], artists: [["青い鳥", 3]], albums: [["旅の歌", 2]] });
});

test("名前の分からないアーティストとアルバムは出さない", () => {
  assert.deepEqual(search("夜道"), { songs: ["5"], artists: [], albums: [] });
});

test("アーティスト名でアルバムが、アルバム名でアーティストが出る。表記ゆれは区別しない", () => {
  assert.deepEqual(search("青いとり").artists, []); // 漢字の読みまでは見ない
  assert.deepEqual(search("青い鳥").albums, [["旅の歌", 2], ["ハナビ", 1]]);
  assert.deepEqual(search("はなび"), { songs: ["3"], artists: [["青い鳥", 3]], albums: [["ハナビ", 1]] });
});

test("空白で区切った言葉は、別々の項目にあってもよい", () => {
  assert.deepEqual(search("青い鳥　旅の歌").songs, ["1", "2"]);
});
