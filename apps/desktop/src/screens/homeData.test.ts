import assert from "node:assert/strict";
import test from "node:test";
import type { Album, Track } from "./libraryData";
import { albumKeyOf, albumOfTheDay, bulkDays, freshAlbums, pushRecent, recentAlbums, rediscoverAlbums, todayKey } from "./homeData";

// テスト用の曲（必要な項目だけ変えて使う）
function track(id: string, over: Partial<Track> = {}): Track {
  return {
    id,
    title: id,
    artist: "A",
    albumArtist: "A",
    album: "X",
    genre: "",
    durationSec: 100,
    missing: false,
    hasCover: true,
    sourcePath: `${id}.mp3`,
    format: "Mp3",
    addedAt: "",
    ...over,
  };
}
function album(key: string, trackIds: string[], coverTrackId: string | null = trackIds[0]): Album {
  return { key, title: key, artist: "A", trackIds, coverTrackId };
}

test("最近聴いた曲：新しい曲を先頭に足し、同じ曲は先頭へ移す", () => {
  assert.deepEqual(pushRecent(["b", "a"], "c"), ["c", "b", "a"]);
  assert.deepEqual(pushRecent(["b", "a"], "a"), ["a", "b"]);
});

test("最近聴いた曲：先頭の曲をもう一度足しても、並びは変わらない", () => {
  const ids = ["b", "a"];
  assert.equal(pushRecent(ids, "b"), ids);
});

test("最近聴いた曲：多すぎるときは古いものから捨てる", () => {
  assert.deepEqual(pushRecent(["c", "b", "a"], "d", 3), ["d", "c", "b"]);
});

test("最近聴いたアルバム：聴いた順で、同じアルバムは 1 つにまとめる", () => {
  const tracks = [track("1", { album: "P" }), track("2", { album: "P" }), track("3", { album: "Q" })];
  const albums = [album(albumKeyOf(tracks[0]), ["1", "2"]), album(albumKeyOf(tracks[2]), ["3"])];
  const out = recentAlbums(albums, tracks, ["3", "2", "1"], 10);
  assert.deepEqual(out.map((a) => a.trackIds), [["3"], ["1", "2"]]);
});

test("最近聴いたアルバム：ライブラリに無い曲は飛ばし、数の上限を守る", () => {
  const tracks = [track("1", { album: "P" }), track("2", { album: "Q" })];
  const albums = [album(albumKeyOf(tracks[0]), ["1"]), album(albumKeyOf(tracks[1]), ["2"])];
  assert.equal(recentAlbums(albums, tracks, ["x", "1", "2"], 10).length, 2);
  assert.equal(recentAlbums(albums, tracks, ["1", "2"], 1).length, 1);
});

const NOW = Date.parse("2026-12-14T12:00:00Z");
const day = (n: number) => new Date(NOW - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " "); // n 日前の登録日時

// 一括の取り込みの日を作る（200 曲を同じ日に入れた、大きなライブラリ）
const bulkLibrary = (): Track[] => Array.from({ length: 200 }, (_, i) => track(`b${i}`, { album: `B${i}`, addedAt: "2026-12-07 03:00:00" }));

test("新着：追加から 30 日以内のものだけを、新しい順に並べる", () => {
  const tracks = [track("1", { addedAt: day(40) }), track("2", { addedAt: day(5) }), track("3", { addedAt: day(1) }), track("4", { addedAt: "" })];
  const albums = [album("old", ["1"]), album("mid", ["2"]), album("new", ["3"]), album("none", ["4"])];
  assert.deepEqual(freshAlbums(albums, tracks, new Map(), NOW, 10).map((a) => a.key), ["new", "mid"]);
});

test("新着：アルバムの中でいちばん新しい曲の日で比べる（あとから 1 曲足したアルバムも新着）", () => {
  const tracks = [track("1", { addedAt: day(90) }), track("2", { addedAt: day(2) }), track("3", { addedAt: day(10) })];
  const albums = [album("a", ["1", "2"]), album("b", ["3"])];
  assert.deepEqual(freshAlbums(albums, tracks, new Map(), NOW, 10).map((a) => a.key), ["a", "b"]);
});

test("新着：一括で取り込まれた日の曲は、30 日以内でも新着にしない", () => {
  const tracks = [...bulkLibrary(), track("new", { album: "N", addedAt: day(2) })];
  const albums = [...tracks.map((t) => album(`k-${t.id}`, [t.id]))];
  assert.deepEqual(freshAlbums(albums, tracks, new Map(), NOW, 10).map((a) => a.key), ["k-new"]);
  assert.equal(bulkDays(tracks).has("2026-12-07"), true);
  assert.equal(bulkDays(tracks).size, 1);
});

test("新着：小さなライブラリでの、同じ日の追加は、一括とみなさない", () => {
  const tracks = Array.from({ length: 10 }, (_, i) => track(`s${i}`, { addedAt: day(3) }));
  assert.equal(bulkDays(tracks).size, 0);
  assert.equal(freshAlbums([album("a", tracks.map((t) => t.id))], tracks, new Map(), NOW, 10).length, 1);
});

test("新着：アルバムの曲をすべて聴いたら外れる。1 曲でも残っていれば、残る", () => {
  const tracks = [track("1", { album: "P", addedAt: day(3) }), track("2", { album: "P", addedAt: day(3) })];
  const albums = [album("p", ["1", "2"])];
  const heard = (...ids: string[]) => new Map(ids.map((id) => [`id:${id}`, NOW - 1000] as const));
  assert.equal(freshAlbums(albums, tracks, heard("1"), NOW, 10).length, 1);
  assert.equal(freshAlbums(albums, tracks, heard("1", "2"), NOW, 10).length, 0);
});

test("新着：当てはまるものが無ければ空（古いもので穴埋めしない）", () => {
  const tracks = bulkLibrary();
  const albums = tracks.map((t) => album(`k-${t.id}`, [t.id]));
  assert.deepEqual(freshAlbums(albums, tracks, new Map(), NOW, 10), []);
  assert.deepEqual(freshAlbums([], [], new Map(), NOW, 10), []);
});

test("新着：数の上限を守る", () => {
  const tracks = Array.from({ length: 5 }, (_, i) => track(`n${i}`, { addedAt: day(i + 1) }));
  const albums = tracks.map((t) => album(`k-${t.id}`, [t.id]));
  assert.deepEqual(freshAlbums(albums, tracks, new Map(), NOW, 2).map((a) => a.key), ["k-n0", "k-n1"]);
});

test("しばらく聴いていない：前に聴いたことがあり、60 日以上聴いていないものだけ", () => {
  const tracks = [track("1"), track("2"), track("3"), track("4")];
  const albums = tracks.map((t) => album(`k-${t.id}`, [t.id]));
  const ms = (n: number) => NOW - n * 24 * 60 * 60 * 1000;
  const heard = new Map([["id:1", ms(100)], ["id:2", ms(10)], ["id:3", ms(61)]]); // 4 は、まだ聴いていない
  const keys = rediscoverAlbums(albums, tracks, heard, NOW, "2026-12-14", 10).map((a) => a.key).sort();
  assert.deepEqual(keys, ["k-1", "k-3"]);
});

test("しばらく聴いていない：同じ日は同じ並び、日が変わると並びが変わる。無ければ空", () => {
  const tracks = Array.from({ length: 30 }, (_, i) => track(`r${i}`));
  const albums = tracks.map((t) => album(`k-${t.id}`, [t.id]));
  const heard = new Map(tracks.map((t) => [`id:${t.id}`, NOW - 200 * 24 * 60 * 60 * 1000] as const));
  const pick = (d: string) => rediscoverAlbums(albums, tracks, heard, NOW, d, 8).map((a) => a.key).join();
  assert.equal(pick("2026-12-14"), pick("2026-12-14"));
  assert.notEqual(pick("2026-12-14"), pick("2026-12-15"));
  assert.equal(pick("2026-12-14").split(",").length, 8);
  assert.deepEqual(rediscoverAlbums(albums, tracks, new Map(), NOW, "2026-12-14", 8), []);
});

test("きょうの 1 枚：同じ日は同じアルバム、アルバムが無ければ null", () => {
  const albums = Array.from({ length: 20 }, (_, i) => album(`k${i}`, [`t${i}`]));
  assert.equal(albumOfTheDay(albums, "2026-11-27")?.key, albumOfTheDay(albums, "2026-11-27")?.key);
  assert.equal(albumOfTheDay([], "2026-11-27"), null);
});

test("きょうの 1 枚：日が変わると、たいてい別のアルバムになる", () => {
  const albums = Array.from({ length: 50 }, (_, i) => album(`k${i}`, [`t${i}`]));
  const picks = new Set(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"].map((d) => albumOfTheDay(albums, d)?.key));
  assert.ok(picks.size >= 3);
});

test("きょうの 1 枚：ジャケットのあるアルバムから選ぶ", () => {
  const albums = [album("none1", ["a"], null), album("cover", ["b"], "b"), album("none2", ["c"], null)];
  for (const d of ["2026-01-01", "2026-02-02", "2026-03-03", "2026-04-04"]) {
    assert.equal(albumOfTheDay(albums, d)?.key, "cover");
  }
});

test("今日の日付：年-月-日の形で、月と日は 2 桁にそろえる", () => {
  assert.equal(todayKey(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(todayKey(new Date(2026, 10, 27)), "2026-11-27");
});
