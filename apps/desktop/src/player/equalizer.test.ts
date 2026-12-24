import { test } from "node:test";
import assert from "node:assert/strict";
import { addEqPreset, chooseEqPreset, DEFAULT_EQ, EQ_PRESETS, eqHeadroom, readEqualizer, removeEqPreset, savedEqKey } from "./equalizer.ts";

test("プリセットで 10 バンドとプリアンプを一度に切り替える", () => {
  const eq = chooseEqPreset({ ...DEFAULT_EQ, enabled: true, preamp: -6 }, "bass");
  assert.deepEqual(eq.gains, EQ_PRESETS.bass);
  assert.equal(eq.preamp, 0);
  assert.equal(eq.enabled, true);
});

test("名前付きプリセットを保存し、別の設定から呼び出せる", () => {
  const curve = { gains: EQ_PRESETS.vocal, preamp: -4 };
  const saved = addEqPreset({ ...DEFAULT_EQ, ...curve }, "  試聴  ");
  assert.ok(saved);
  const stored = readEqualizer(JSON.parse(JSON.stringify(saved)));
  const picked = chooseEqPreset(chooseEqPreset(stored, "flat"), savedEqKey("試聴"));
  assert.deepEqual(picked.gains, curve.gains);
  assert.equal(picked.preamp, curve.preamp);
  const removed = removeEqPreset(picked, picked.selected);
  assert.equal(removed.selected, "custom");
  assert.deepEqual(removed.gains, curve.gains);
  assert.equal(removed.saved.length, 0);
});

test("名前が大文字・小文字だけ違うときは、上書きせず重複として扱う", () => {
  const first = addEqPreset(DEFAULT_EQ, "Headphones");
  assert.ok(first);
  assert.equal(addEqPreset(first, " headphones "), null);
});

test("保存値を範囲内に収め、無効な数値や不足を 0 dB にする", () => {
  assert.deepEqual(readEqualizer({ enabled: true, gains: [50, -30, null, "6"], preamp: 8 }), {
    enabled: true, gains: [12, -12, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, selected: "custom", saved: [],
  });
  assert.deepEqual(readEqualizer(undefined), DEFAULT_EQ);
});

test("自動ヘッドルームは、合成応答のピークに 1 dB の余裕を足す", () => {
  assert.equal(eqHeadroom(0), 0);
  assert.equal(eqHeadroom(7.4), 9);
});
