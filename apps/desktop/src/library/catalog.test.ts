import assert from "node:assert/strict";
import { test } from "node:test";
import { makeCatalog, restoreHidden } from "./catalog.ts";
import type { ApiTrack, LocalTrack } from "../qiDrive/client";

const track = (id: string, missing = false, hash = id) =>
  ({ id, source_path: `${id}.mp3`, title: id, duration_ms: 1000, content_hash: hash, source_missing: missing }) as ApiTrack;
const list = (ids: string[]) => ({ id: "p", name: "p", track_ids: ids, created_at: "", updated_at: "" });
const none = { tracks: [], playlists: [] };
const server = { tracks: [track("a"), track("b", true), track("c")], playlists: [list(["a", "b", "c"])] };

test("ファイルが見つからない曲は、一覧にもプレイリストにも出さず、別に渡す", () => {
  const catalog = makeCatalog(server, none, true);
  assert.deepEqual(catalog.tracks.map((e) => e.track.id), ["a", "c"]);
  assert.deepEqual(catalog.playlists[0].track_ids, ["a", "c"]);
  assert.deepEqual(catalog.playlists[0].original.track_ids, ["a", "b", "c"]);
  assert.deepEqual(catalog.missing.map((e) => e.track.id), ["b"]);
});

test("端末に保存した曲・端末にある曲・同じ音源が別の場所にある曲は、隠さない", () => {
  const ids = (c: ReturnType<typeof makeCatalog>) => c.tracks.map((e) => e.track.id);
  assert.deepEqual(ids(makeCatalog(server, none, true, false, ["b"])), ["a", "b", "c"]);
  const device = { tracks: [{ id: "local", content_hash: "b", path: "/b.mp3" } as LocalTrack], playlists: [] };
  assert.deepEqual(ids(makeCatalog(server, device, true)), ["a", "b", "c"]);
  const twin = { tracks: [track("old", true, "same"), track("new", false, "same")], playlists: [] };
  assert.equal(makeCatalog(twin, none, true).missing.length, 0);
});

test("画面の曲だけで保存しても、隠れている曲は元の位置に残る", () => {
  const hidden = new Set(["x", "y"]);
  const before = ["a", "x", "b", "y", "c"];
  assert.deepEqual(restoreHidden(["a", "b", "c", "d"], before, hidden), ["a", "x", "b", "y", "c", "d"]); // 追加
  assert.deepEqual(restoreHidden(["a", "c"], before, hidden), ["a", "x", "y", "c"]); // b を外す
  assert.deepEqual(restoreHidden(["c", "b", "a"], before, hidden), ["c", "b", "y", "a", "x"]); // 並べ替え
  assert.deepEqual(restoreHidden([], before, hidden), ["x", "y"]); // 全部外す
  assert.deepEqual(restoreHidden(["b"], ["x", "y", "b"], hidden), ["x", "y", "b"]); // 先頭に隠れている
});
