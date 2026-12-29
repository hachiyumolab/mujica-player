import assert from "node:assert/strict";
import { test } from "node:test";
import { nameMatches, nameRank } from "./searchText.ts";

test("検索は、表記ゆれがあってもどちら向きにも見つかる", () => {
  for (const [a, b] of [
    ["ヒカリ", "ひかり"], ["ビート", "ﾋﾞｰﾄ"], ["ガパ", "カ\u3099ハ\u309a"], ["ABC123", "ａｂｃ１２３"],
    ["サーバー", "サーバ"], ["キヤノン", "キャノン"], ["ラヴ", "ラブ"], ["ヴァイオリン", "バイオリン"], ["レヴュー", "レビュー"],
    ["つづく", "つずく"], ["Café", "cafe"], ["Don’t Stop", "don't stop"], ["The Harbor", "the_harbor"],
    ["青木 ヒカル", "青木　ひかる"], ["ブルー・ハーバー", "ブルーハーバー"], ["2026-12", "2026_12"],
  ]) {
    assert.ok(nameMatches(b, a), `${a} で ${b}`);
    assert.ok(nameMatches(a, b), `${b} で ${a}`);
  }
});

test("検索は、別の言葉までは一致させない", () => {
  for (const [query, name] of [["ハス", "バス"], ["12", "1-2"], ["-", "abc"], ["ー", "アルバム"], ["ab", "a.b"]]) {
    assert.ok(!nameMatches(name, query), `${query} で ${name}`);
  }
});

test("検索は、書いたとおりの言葉なら途中まででも見つかる", () => {
  for (const [query, name] of [["-", "a-b"], ["ー", "サーバー"], ["ラヴ", "ラヴァーズ"]]) assert.ok(nameMatches(name, query), `${query} で ${name}`);
  assert.deepEqual(["ひかり", "ひかりの海", "青いひかり", "海"].map((name) => nameRank(name, "ヒカリ")), [0, 1, 2, 3]);
});
