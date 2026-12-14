// リセットの確認の段数と、最後の入力の比べ方を確かめる
import assert from "node:assert/strict";
import test from "node:test";
import { sameWord } from "./confirmWord";
import { stagesOf } from "./resetStages";

test("項目ごとのリセットは 3 段。最後の段だけ、言葉の入力が要る", () => {
  for (const id of ["history", "lists", "past", "game", "settings"] as const) {
    const stages = stagesOf(id);
    assert.equal(stages.length, 3, id);
    assert.deepEqual(stages.map((s) => s.typeWord !== undefined), [false, false, true], id);
    for (const stage of stages) assert.ok(stage.title && stage.message && stage.confirmLabel, id);
  }
});

test("すべてを初期化は 4 段。最後の段だけ、言葉の入力が要る。入力する言葉は、項目ごとのものと違う", () => {
  const stages = stagesOf("all");
  assert.equal(stages.length, 4);
  assert.deepEqual(stages.map((s) => s.typeWord !== undefined), [false, false, false, true]);
  assert.notEqual(stages[3].typeWord, stagesOf("history")[2].typeWord);
});

test("文言に、直し忘れの {name}・{word} が残らない", () => {
  for (const id of ["history", "lists", "past", "game", "settings", "all"] as const) {
    for (const stage of stagesOf(id)) assert.ok(!/\{(name|word)\}/.test(stage.title + stage.message), `${id}: ${stage.message}`);
  }
});

test("入力の比べ方：全角・半角、大文字・小文字、空白、ひらがな・カタカナの違いは同じとみなす", () => {
  assert.ok(sameWord("リセット", "リセット"));
  assert.ok(sameWord("りせっと", "リセット"));
  assert.ok(sameWord("  リセット ", "リセット"));
  assert.ok(sameWord("ﾘｾｯﾄ", "リセット"), "半角カナ");
  assert.ok(sameWord("reset", "RESET"));
  assert.ok(sameWord("ＲＥＳＥＴ　ＡＬＬ", "RESET ALL"), "全角");
  assert.ok(sameWord("resetall", "RESET ALL"), "空白の有無");
  assert.ok(!sameWord("", "リセット"));
  assert.ok(!sameWord("リセ", "リセット"));
  assert.ok(!sameWord("リセット！", "リセット"));
  assert.ok(!sameWord("RESET", "RESET ALL"), "途中まででは押せない");
  assert.ok(!sameWord("anything", ""), "言葉が空なら、一致にしない");
});
