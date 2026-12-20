// お気に入り・スター付きと、過去の選曲を空にする判断を確かめる
import assert from "node:assert/strict";
import test from "node:test";
import { clearedProfile, emptyProfile, type ListeningProfile, type TrackMemory } from "./listeningData";

const song = (id: string): TrackMemory => ({ id, title: `曲${id}`, artist: "テスト", album: "テスト" });
const filled = (): ListeningProfile => ({
  revision: 3,
  currentSince: 100,
  lists: { "personal-current": [song("a"), song("b")], "personal-favorites": [song("c")], "personal-dislikes": [song("d")] },
  past: [{ id: "p1", startedAt: 1, endedAt: 2, tracks: [song("a")] }],
});

test("リセット：お気に入り・スター付きだけを空にする。過去の選曲は残る", () => {
  const next = clearedProfile(filled(), { lists: true });
  assert.deepEqual(next.lists, { "personal-current": [], "personal-favorites": [], "personal-dislikes": [] });
  assert.equal(next.past.length, 1);
  assert.equal(next.revision, 3, "版の番号は、保存する側が上げる");
});

test("リセット：過去の選曲だけを空にする。お気に入り・スター付きは残る", () => {
  const next = clearedProfile(filled(), { past: true });
  assert.deepEqual(next.past, []);
  assert.equal(next.lists["personal-current"].length, 2);
  assert.equal(next.lists["personal-favorites"].length, 1);
});

test("リセット：両方を指定すれば、両方が空になる", () => {
  const next = clearedProfile(filled(), { lists: true, past: true });
  assert.deepEqual(next.lists, emptyProfile().lists);
  assert.deepEqual(next.past, []);
});

test("リセット：消えるものが無ければ、渡したものをそのまま返す（保存しない）", () => {
  const empty = emptyProfile();
  assert.equal(clearedProfile(empty, { lists: true, past: true }), empty);
  const only = filled();
  assert.equal(clearedProfile(only, {}), only);
  const noPast: ListeningProfile = { ...filled(), past: [] };
  assert.equal(clearedProfile(noPast, { past: true }), noPast);
});

test("リセット：もとのデータは書き換えない", () => {
  const before = filled();
  clearedProfile(before, { lists: true, past: true });
  assert.equal(before.lists["personal-current"].length, 2);
  assert.equal(before.past.length, 1);
});
