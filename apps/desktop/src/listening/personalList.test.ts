import assert from "node:assert/strict";
import test from "node:test";
import { shownIds, withUnseen, type TrackMemory } from "./listeningData";

const memory = (id: string, contentHash?: string): TrackMemory => ({ id, contentHash, title: id, artist: "A", album: "B" });
// ライブラリにある曲だけ ID が分かる（ここでは a・b。c と d はライブラリから消えた曲）
const library = new Map([["hash:ha", "a"], ["id:b", "b"]]);
const resolve = (track: TrackMemory) => library.get(track.contentHash ? `hash:${track.contentHash}` : `id:${track.id}`);

test("個人リスト：件数は、ライブラリで見つかる曲だけを数える", () => {
  const list = [memory("old-a", "ha"), memory("c", "hc"), memory("b"), memory("d"), memory("a2", "ha")];
  // 同じ音源（ha）は 1 曲。見つからない c・d は数えない
  assert.deepEqual(shownIds(list, resolve), ["a", "b"]);
});

test("個人リスト：並べ替え・削除で、見えない曲は消さずに後ろへ残す", () => {
  const current = [memory("old-a", "ha"), memory("c", "hc"), memory("b"), memory("d")];
  // 画面で b を先にして、a を外した
  const next = withUnseen([memory("b")], current, resolve);
  assert.deepEqual(next.map((t) => t.id), ["b", "c", "d"]);
  // 全部外しても、見えない曲は残る
  assert.deepEqual(withUnseen([], current, resolve).map((t) => t.id), ["c", "d"]);
});
