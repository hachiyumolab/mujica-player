import assert from "node:assert/strict";
import test from "node:test";
import { mergeEdit, recordEdit, saveMerged } from "./pendingEdits";
import type { Playlist } from "../qiDrive/client";

test("合流：サーバーが変わっていなければ、変更後の並びをそのまま使う（順番の変更も通る）", () => {
  assert.deepEqual(mergeEdit({ base: ["a", "b", "c"], desired: ["c", "a", "b"] }, ["a", "b", "c"]), ["c", "a", "b"]);
  assert.deepEqual(mergeEdit({ base: ["a"], desired: ["a", "x", "y"] }, ["a"]), ["a", "x", "y"]);
});

test("合流：サーバーが変わっていたら、足した曲を最後に足し、外した曲を除く（ほかの端末の変更を消さない）", () => {
  // 手元で x を足し、b を外した。そのあいだに、サーバーでは d が足されていた
  const edit = { base: ["a", "b", "c"], desired: ["a", "c", "x"] };
  assert.deepEqual(mergeEdit(edit, ["a", "b", "c", "d"]), ["a", "c", "d", "x"]);
});

test("合流：サーバーが変わっていたら、順番の変更は諦めて、サーバーの並びを残す", () => {
  const edit = { base: ["a", "b", "c"], desired: ["c", "b", "a"] };
  assert.deepEqual(mergeEdit(edit, ["a", "b", "c", "d"]), ["a", "b", "c", "d"]);
});

test("合流：足した曲が、すでにサーバーにあっても、重ならない", () => {
  const edit = { base: ["a"], desired: ["a", "x"] };
  assert.deepEqual(mergeEdit(edit, ["a", "x", "b"]), ["a", "x", "b"]);
});

test("合流：サーバーで外された曲を、手元で外していても、問題なく通る", () => {
  const edit = { base: ["a", "b"], desired: ["a"] };
  assert.deepEqual(mergeEdit(edit, ["a"]), ["a"]);
});

test("記録：最初の base を保ち、いまの並びだけ新しくする", () => {
  let map = recordEdit({}, "p1", ["a", "b"], ["a", "b", "x"]);
  map = recordEdit(map, "p1", ["a", "b"], ["a", "b", "x", "y"]);
  assert.deepEqual(map.p1, { base: ["a", "b"], desired: ["a", "b", "x", "y"] });
});

test("記録：元の並びに戻したら、記録を消す。元の記録は書き換えない", () => {
  const first = recordEdit({}, "p1", ["a"], ["a", "x"]);
  const back = recordEdit(first, "p1", ["a"], ["a"]);
  assert.deepEqual(back, {});
  assert.deepEqual(first.p1, { base: ["a"], desired: ["a", "x"] });
});

test("記録：別のプレイリストは別々に持つ", () => {
  let map = recordEdit({}, "p1", ["a"], ["a", "x"]);
  map = recordEdit(map, "p2", ["b"], ["b", "y"]);
  assert.deepEqual(Object.keys(map).sort(), ["p1", "p2"]);
});

// 今の並びを持ち、base が違えば断る、サーバーの代わり
function fakeServer(tracks: string[]) {
  const list = (): Playlist => ({ id: "p1", name: "p1", created_at: "", updated_at: "", track_ids: tracks });
  let sent = 0;
  return {
    get tracks() { return tracks; },
    get sent() { return sent; },
    listPlaylists: async () => [list()],
    setPlaylistTracks: async (_id: string, ids: string[], base?: string[]) => {
      sent += 1;
      if (JSON.stringify(base) !== JSON.stringify(tracks)) throw new Error("変更されました（playlist_changed）");
      tracks = ids;
      return list();
    },
  };
}

test("保存：ほかの端末の変更とぶつかったら、両方の変更を残して送り直す。手元の順番も残る", async () => {
  // a・b・c から始めて、手元では並べ替えて x を足した。そのあいだに、サーバーでは b が外され、d が足されていた
  const server = fakeServer(["a", "c", "d"]);
  await saveMerged(server, "p1", ["a", "b", "c"], ["c", "b", "a", "x"]);
  assert.deepEqual(server.tracks, ["c", "a", "x", "d"]);
  assert.equal(server.sent, 2);
});

test("保存：ぶつかっていなければ 1 回で送る。ほかの失敗では送り直さない", async () => {
  const server = fakeServer(["a"]);
  await saveMerged(server, "p1", ["a"], ["a", "x"]);
  assert.deepEqual([server.tracks, server.sent], [["a", "x"], 1]);
  let tries = 0;
  const broken = { ...server, listPlaylists: server.listPlaylists, setPlaylistTracks: async () => { tries += 1; throw new Error("サーバーが見つかりません"); } };
  await assert.rejects(saveMerged(broken, "p1", ["a"], ["a"]));
  assert.equal(tries, 1);
});
