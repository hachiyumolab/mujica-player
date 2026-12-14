import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnerBusy, ownerKey } from "./downloadOwner";

test("同じ曲の集まりなら、順番が違っても同じ一覧とみなす。違う集まりは別の一覧", () => {
  assert.equal(ownerKey(["a", "b", "c"]), ownerKey(["c", "a", "b", "a"]));
  assert.notEqual(ownerKey(["a", "b", "c"]), ownerKey(["a", "b"]));
  assert.notEqual(ownerKey(["a", "b"]), ownerKey(["a", "c"]));
});

test("曲が重なる別の一覧では、進行中にならない（押した一覧だけ）", () => {
  const playlistA = ownerKey(["x", "y", "z"]);
  const starred = ownerKey(["y", "z", "w"]);
  const work = { owner: playlistA, downloading: true };
  assert.equal(isOwnerBusy(work, [], playlistA), true);
  assert.equal(isOwnerBusy(work, [], starred), false);
});

test("順番待ちの一覧も、進行中として扱う。削除中は、保存の進行中にしない", () => {
  const a = ownerKey(["x"]), b = ownerKey(["y"]);
  assert.equal(isOwnerBusy({ owner: a, downloading: true }, [{ owner: b }], b), true);
  assert.equal(isOwnerBusy({ owner: a, downloading: false }, [], a), false);
  assert.equal(isOwnerBusy(null, [], a), false);
});
