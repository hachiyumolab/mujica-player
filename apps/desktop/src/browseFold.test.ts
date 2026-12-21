import assert from "node:assert/strict";
import test from "node:test";
import { foldDistance, foldParts, foldStep, foldable, snapTarget, type FoldHeights, type FoldState } from "./browseFold.ts";

const H: FoldHeights = { title: 56, tools: 100 }; // たたむ距離は 156
const RANGE = 1000;
const start: FoldState = { offset: 0, last: 0, dir: 0 };
// スクロール位置を順に送って、最後の状態を返す
const scroll = (positions: number[], from: FoldState = start, range = RANGE, typing = false) =>
  positions.reduce((state, top) => foldStep(state, top, range, H, typing), from);

test("下へ送った分だけ、1 対 1 でたたむ", () => {
  assert.equal(scroll([10]).offset, 10);
  assert.equal(scroll([10, 40, 90]).offset, 90);
  assert.equal(foldDistance(H), 156);
});

test("たたみ切ったあとは、それ以上たたまない", () => {
  assert.equal(scroll([100, 200, 400]).offset, 156);
});

test("上へ戻した分だけ、すぐ出てくる（途中からでも）", () => {
  const folded = scroll([100, 200, 400]);
  assert.equal(scroll([380, 350], folded).offset, 156 - 50);
  assert.equal(scroll([300, 100], folded).offset, 0);
});

test("先頭に戻れば、すっかり出る", () => {
  assert.equal(scroll([300, 200, 100, 0]).offset, 0);
});

test("一番下で弾んで戻っても、行は出てこない", () => {
  // 一番下（range）に着いたあと、ゴムのように伸びて（range を超えて）戻る
  const bottom = scroll([200, 500, 1000]);
  assert.equal(bottom.offset, 156);
  assert.equal(scroll([1030, 1060, 1030, 1000], bottom).offset, 156);
});

test("先頭で引っ張って戻っても、たたまない", () => {
  assert.equal(scroll([-30, -60, -20, 0]).offset, 0);
});

test("短い一覧（スクロールできる長さが足りない）は、たたまない", () => {
  assert.equal(foldable(200, H), false);
  assert.equal(scroll([50, 100, 150], start, 200).offset, 0);
  assert.equal(foldable(156 + 96, H), true);
});

test("たたんだあとに一覧が短くなったら（絞り込みなど）、出す", () => {
  const folded = scroll([200, 400]);
  assert.equal(foldStep(folded, 100, 120, H, false).offset, 0);
});

test("検索欄に文字を入れている間は、たたまない。上へ戻せば出る", () => {
  assert.equal(scroll([40, 80], start, RANGE, true).offset, 0);
  const folded = scroll([200, 400]);
  assert.equal(scroll([450], folded, RANGE, true).offset, 156);
  assert.equal(scroll([380], folded, RANGE, true).offset, 156 - 20);
});

test("たたむ量を、各行の動く量に分ける（ページ名の行が先、次に検索と並べ替え）", () => {
  assert.deepEqual(foldParts(30, H), { title: 30, tools: 0 });
  assert.deepEqual(foldParts(56, H), { title: 56, tools: 0 });
  assert.deepEqual(foldParts(106, H), { title: 56, tools: 50 });
  assert.deepEqual(foldParts(156, H), { title: 56, tools: 100 });
  assert.deepEqual(foldParts(0, { title: 0, tools: 0 }), { title: 0, tools: 0 });
});

test("上へ少し戻して止まったら、出し切る（たたみ直さない）", () => {
  const folded = scroll([100, 200, 400]);
  const back = scroll([380, 340], folded); // 60 戻した：行は 96 たたまれたまま
  assert.equal(back.offset, 96);
  assert.equal(snapTarget(back, H), 0);
});

test("下へ送って止まったら、たたみ切る", () => {
  const folded = scroll([100, 200, 400]);
  const mid = scroll([300, 340], scroll([380, 250], folded)); // 上へ戻したあと、また下へ
  assert.ok(mid.offset > 0 && mid.offset < 156);
  assert.equal(snapTarget(mid, H), 156);
});

test("スクロールした分だけたたまれている間は、寄せない（一覧と行が 1 対 1）", () => {
  const near = scroll([30, 70]);
  assert.equal(near.offset, 70);
  assert.equal(snapTarget(near, H), 70);
  assert.equal(snapTarget(scroll([200, 400]), H), 156);
  assert.equal(snapTarget(start, H), 0);
});

test("たたみ直す先は、スクロールした量を超えない", () => {
  // 160 まで送って 100 戻る（位置は 60、行は 56 たたまれている）。そのあと下へ 3 動かして止まる（位置は 63）
  const state = scroll([63], scroll([160, 60], scroll([160])));
  assert.equal(state.offset, 59);
  assert.equal(snapTarget(state, H), 63); // 156 まではたたまず、位置（63）までにとどめる
});
