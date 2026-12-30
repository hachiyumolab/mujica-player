import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setReadings } from "./readings.ts";
import { nameMatches, nameRank } from "./searchText.ts";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const cases = JSON.parse(read("./readingCases.json")) as { match: string[][]; miss: string[][]; rank: { query: string; names: string[]; ranks: number[] } }; // Android の ReadingsTest と共通

test("漢字の読みと、英語のカタカナ読みで見つかる", () => {
  assert.ok(!nameMatches("雨音", "あめおと")); // 表を読み込む前は、書いてある文字だけで比べる
  setReadings({ kanji: read("./readings/kanji.txt"), english: read("./readings/english.txt"), sounds: read("./readings/sounds.txt") });
  for (const [name, query] of cases.match) assert.ok(nameMatches(name, query), `${query} で ${name}`);
  for (const [name, query] of cases.miss) assert.ok(!nameMatches(name, query), `${query} で ${name}`);
});

test("書いてある文字の一致と、読みの一致を、強い順に並べる", () => {
  assert.deepEqual(cases.rank.names.map((name) => nameRank(name, cases.rank.query)), cases.rank.ranks);
});
