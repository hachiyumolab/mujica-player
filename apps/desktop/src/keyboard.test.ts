import { test } from "node:test";
import assert from "node:assert/strict";
import { commandKey, isComposingKey, playerLetterOf } from "./keyboard";

test("曲送りの表示は Windows では Ctrl、Mac では ⌘ を使う", () => {
  assert.equal(commandKey("→", false), "Ctrl+→");
  assert.equal(commandKey("←", true), "⌘←");
});

test("文字キーは修飾キーや変換中の入力、押しっぱなしでは発動しない", () => {
  const key = {
    key: "S", defaultPrevented: false, repeat: false, isComposing: false,
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  };
  assert.equal(playerLetterOf(key), "s");
  for (const flag of ["defaultPrevented", "repeat", "isComposing", "ctrlKey", "metaKey", "altKey", "shiftKey"] as const) {
    assert.equal(playerLetterOf({ ...key, [flag]: true }), undefined, flag);
  }
  assert.equal(playerLetterOf({ ...key, key: "ArrowRight" }), undefined);
});

test("変換に使ったキーは、変換が終わったあとに届いても見分ける", () => {
  assert.equal(isComposingKey({ isComposing: true, keyCode: 27 }), true);
  assert.equal(isComposingKey({ isComposing: false, keyCode: 229 }), true);
  assert.equal(isComposingKey({ isComposing: false, keyCode: 27 }), false);
});
