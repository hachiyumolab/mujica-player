import { test } from "node:test";
import assert from "node:assert/strict";
import { groupOf, rangeEntries, tracksIn, type RangeGroup } from "./gameRange";
import { recordKey } from "./gameRecords";

const compare = (a: string, b: string) => a.localeCompare(b, "ja");
const tracks = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, heardAt: id === "f" ? undefined : i * 100 }));
const group = (kind: RangeGroup["kind"], name: string, ids: string, artist?: string): RangeGroup => ({ kind, id: `id:${name}`, name, artist, trackIds: [...ids], arts: [] });
const groups = [group("album", "Moss", "abcde", "観測所"), group("album", "Tram", "fab", "Harbor"), group("album", "Gone", "xyz"), group("album", "Bloom", "abcdef")];
const list = (sort: "count" | "name" | "recent" | null, query = "", min = 5) => rangeEntries(groups, tracks, sort, query, compare, min, (songs) => songs.length);

test("範囲の一覧：使える曲が足りないものは出さない。検索したときは、選べない行として出す", () => {
  assert.deepEqual(list(null).map((e) => [e.name, e.count]), [["Moss", 5], ["Bloom", 6]]);
  assert.deepEqual(list(null, "harbor").map((e) => [e.name, e.count, e.playable]), [["Tram", 3, false]]); // アルバムのアーティストでも探せる
  assert.deepEqual(list(null, "gone"), []); // 使える曲が 1 曲も無いものは、検索しても出さない
});

test("範囲の一覧：並べ替え。指定が無ければ、渡した順のまま", () => {
  assert.deepEqual(list(null, "", 1).map((e) => e.name), ["Moss", "Tram", "Bloom"]);
  assert.deepEqual(list("count", "", 1).map((e) => e.name), ["Bloom", "Moss", "Tram"]);
  assert.deepEqual(list("name", "", 1).map((e) => e.name), ["Bloom", "Moss", "Tram"]);
  assert.deepEqual(list("recent", "", 1).map((e) => [e.name, e.heardAt]), [["Bloom", 400], ["Moss", 400], ["Tram", 100]]);
});

test("選んだ範囲：消えたものと、まだ選んでいないときは、すべての曲", () => {
  assert.equal(groupOf(groups, { kind: "album", id: "id:Tram" })?.name, "Tram");
  assert.equal(groupOf(groups, { kind: "genre", id: "id:Tram" }), null); // 種類まで比べる
  assert.equal(groupOf(groups, null), null);
  assert.equal(groupOf(groups, undefined), null);
  assert.deepEqual(tracksIn(tracks, groups[1]).map(({ id }) => id), ["a", "b", "f"]);
  assert.equal(tracksIn(tracks, null), tracks);
});

test("記録の置き場所：範囲ごとに分ける。すべての曲の記録は、これまでの場所のまま", () => {
  const key = (artist: string | null, range?: Parameters<typeof recordKey>[4]) => recordKey("s", "intro", "easy", artist, range);
  assert.equal(key(null, null), key(null));
  const keys = [key(null), key("Moss"), key(null, { kind: "playlist", id: "Moss" }), key(null, { kind: "album", id: "Moss" }), key(null, { kind: "album", id: "A\u0000Moss" })];
  assert.equal(new Set(keys).size, keys.length);
  // サーバーは 512 バイトまでしか受け取らず、1 件でも外れると同期がすべて失敗する
  const long = recordKey("", "guess", "extreme", null, { kind: "playlist", id: "𠮷".repeat(300) }).slice(1);
  assert.ok(new TextEncoder().encode(long).length <= 512);
  assert.equal(long.isWellFormed(), true); // 文字の途中で切らない
});
