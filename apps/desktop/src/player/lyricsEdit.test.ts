import { test } from "node:test";
import assert from "node:assert/strict";
import { clearAllTimes, clearTime, disordered, docFrom, interlude, lineAt, nudge, progressOf, retext, savable, stamp, stepBack, targetOf, timeBefore, toLrc, type LyricsDoc } from "./lyricsEdit";
import { parseLrc } from "./lyricsText";

const times = (doc: LyricsDoc) => doc.lines.map((line) => line.time);

test("時刻を付けると、空の行を飛ばして次の行へ進む", () => {
  let doc = docFrom("一\n\n二\n三\n");
  assert.equal(doc.cur, 0);
  doc = stamp(doc, 1.234);
  assert.equal(doc.cur, 2);
  assert.equal(savable(doc.lines), false); // 途中では保存できない
  doc = stamp(stamp(doc, 5), 9);
  assert.deepEqual([times(doc), doc.cur, savable(doc.lines)], [[1.23, null, 5, 9], -1, true]);
  // 書き出しても、段落の区切りが残り、読み直すと同じ形に戻る
  assert.equal(toLrc(doc.lines), "[00:01.23]一\n[00:05.00]\n[00:05.00]二\n[00:09.00]三");
  assert.deepEqual(docFrom(toLrc(doc.lines)), doc);
});

test("時刻のある行を直している間は、上書きせずに続きの行へ付ける", () => {
  const doc = { ...stamp(stamp(docFrom("一\n二\n三\n四"), 1), 2), cur: 0 };
  assert.equal(targetOf(doc), 2);
  const next = stamp(doc, 3);
  assert.deepEqual([times(next), next.cur], [[1, 2, 3, null], 3]);
  // 途中の行だけを付け直したら、続きの、まだ付けていない行へ進む
  const redo = stamp(clearTime({ ...next, cur: 1 }), 2.5);
  assert.deepEqual([times(redo), redo.cur], [[1, 2.5, 3, null], 3]);
  const all = { ...stamp(redo, 4), cur: 1 };
  assert.equal(targetOf(all), -1);
  assert.deepEqual(times(stamp(all, 9)), [1, 2.5, 3, 4]);
});

test("間奏は、次の行まで空の行を表示し、読み直しても残る", () => {
  let doc = stamp(docFrom("一\n二"), 1);
  doc = stamp(interlude(doc, 3), 8);
  assert.deepEqual(doc.lines, [{ text: "一", time: 1 }, { text: "", time: 3 }, { text: "二", time: 8 }]);
  assert.deepEqual(docFrom(toLrc(doc.lines)).lines, doc.lines);
  assert.equal(parseLrc(toLrc(doc.lines))?.[1].text, "");
  // 空の行がもうあれば、増やさずに時刻を付ける。曲の最後にも付けられる
  assert.deepEqual(times(interlude(stamp(docFrom("一\n\n二"), 1), 3)), [1, 3, null]);
  assert.deepEqual(times(interlude(doc, 12)), [1, 3, 8, 12]);
  // 付け終わった歌詞に足すときも、選んでいる行ではなく、歌っている行の後ろに入る
  const later = interlude({ ...docFrom("[00:01.00]一\n[00:05.00]二\n[00:09.00]三"), cur: 2 }, 3);
  assert.deepEqual([times(later), later.cur], [[1, 3, 5, 9], 3]);
  // 続きを聴き始める位置は、間奏の時刻より前にしない（前にすると、次の行が間奏より早くなる）
  assert.deepEqual([timeBefore(doc, 2), timeBefore(doc, 0)], [3, null]);
});

test("1 行戻ると、前の行と間の間奏の時刻を消す", () => {
  const doc = interlude(stamp(stamp(docFrom("一\n二\n三"), 1), 4), 6);
  const back = stepBack(doc);
  assert.deepEqual([times(back), back.cur], [[1, null, null, null], 1]);
  assert.equal(stepBack({ ...back, cur: 0 }).cur, 0); // 先頭では何もしない
});

test("時刻を、この行だけ・ここから後ろすべてでずらす。前の行より早い時刻では保存できない", () => {
  const doc = { ...docFrom("[00:01.00]一\n[00:02.00]二\n[00:03.00]三"), cur: 1 };
  assert.deepEqual(times(nudge(doc, 0.1, false)), [1, 2.1, 3]);
  assert.deepEqual(times(nudge(doc, -0.1, true)), [1, 1.9, 2.9]);
  assert.deepEqual(times(nudge({ ...doc, cur: 0 }, -5, false)), [0, 2, 3]);
  const wrong = nudge(doc, -1.5, false);
  assert.deepEqual([[...disordered(wrong.lines)], savable(wrong.lines)], [[1], false]);
  assert.equal(savable(clearTime(doc).lines), false);
  assert.equal(savable(clearAllTimes(doc).lines), true); // 時刻の無い歌詞に戻すのはよい
  assert.deepEqual([lineAt(doc.lines, 0.5), lineAt(doc.lines, 2), lineAt(doc.lines, 99)], [-1, 1, 2]);
});

test("文字を直しても、時刻は残る", () => {
  const doc = docFrom("[00:01.00]一\n[00:02.00]二\n[00:03.00]三");
  assert.deepEqual(times(retext(doc, "一\n二つ目\n三")), [1, 2, 3]); // 書き直し
  assert.deepEqual(times(retext(retext(doc, "一\n\n三"), "一\n二つ目\n三")), [1, 2, 3]); // 一度空にして打ち直す
  assert.deepEqual(times(retext(doc, "一\n新しい行\n二\n三")), [1, null, 2, 3]); // 行を足す
  assert.deepEqual(times(retext(doc, "一\n三")), [1, 3]); // 行を消す
  assert.deepEqual(times(retext(doc, "一\n二\nつ目\n三")), [1, 2, null, 3]); // 1 行を分ける
  assert.deepEqual(retext(doc, "").lines, []);
  assert.deepEqual(progressOf(retext(doc, "あ\nい\nう\nえ\nお").lines), { done: 0, total: 5 }); // 別の歌詞に入れ替える
  assert.deepEqual(times(retext(doc, "[00:05.50]あ\n[00:07.00]い")), [5.5, 7]); // LRC の貼り付け
});

test("LRC の見出しは除き、同じ行をくり返す書き方と offset を読む", () => {
  const doc = docFrom("[ti:曲名]\n[offset:500]\n[00:01.00][00:05.00]くり返し\n[00:03.00]間");
  assert.deepEqual(doc.lines, [{ text: "くり返し", time: 0.5 }, { text: "間", time: 2.5 }, { text: "くり返し", time: 4.5 }]);
  assert.deepEqual(docFrom("[00:01.00]一\n時刻の無い行").cur, 1);
  assert.deepEqual(docFrom(null), { lines: [], cur: -1 });
  assert.equal(toLrc([{ text: "長い曲", time: 3725.999 }]), "[62:06.00]長い曲");
});
