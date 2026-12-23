import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlay, laneAt, rankOf, type ChartNote } from "./judge.ts";

const taps = (n: number): ChartNote[] => Array.from({ length: n }, (_, i) => ({ k: "tap", p: [[2000 + i * 500, i % 6]] }));
const none = new Map<number, number>();

function playTaps(n: number, offset: (i: number) => number | null) {
  const play = createPlay(taps(n));
  for (let i = 0; i < n; i += 1) {
    const at = 2 + i * 0.5, d = offset(i);
    if (d !== null) play.press(at + d, (i % 6) + 0.5, 1);
    play.tick(at + 0.2, none);
  }
  return play.result();
}

test("すべて PERFECT なら、ちょうど 100 万点", () => {
  const r = playTaps(200, () => 0.04);
  assert.equal(r.score, 1_000_000);
  assert.ok(r.allPerfect && r.fullCombo);
});

test("MISS 1 回の減点は、最初と最後の 50 個を除いて、場所によらない", () => {
  const miss = (at: number) => playTaps(200, (i) => (i === at ? null : 0)).score;
  assert.equal(miss(70), miss(130));
  assert.ok(miss(0) > miss(100));
});

test("判定の幅：±70 は PERFECT、±120 は GREAT、±170 は GOOD", () => {
  const r = playTaps(3, (i) => [-0.069, 0.119, -0.169][i]);
  assert.deepEqual(r.counts, { PERFECT: 1, GREAT: 1, GOOD: 1, MISS: 0 });
});

test("違うレーンや、早すぎる押下は使わない", () => {
  const play = createPlay(taps(1));
  assert.equal(play.press(2, 3.5, 1).length, 0);
  assert.equal(play.press(1.8, 0.5, 1).length, 0);
  assert.equal(play.tick(2.2, none)[0].judge, "MISS");
});

test("レーンの境目にはみ出した指も受け付け、隣のレーンの真ん中（キー）では反応しない", () => {
  const at = (x: number) => createPlay([{ k: "tap", p: [[2000, 2]] }]).press(2, x, 1).length;
  assert.deepEqual([1.6, 2.5, 3.4].map(at), [1, 1, 1]);
  assert.deepEqual([1.5, 3.5].map(at), [0, 0]);
});

test("隣り合うレーンに近い時刻のノーツがあれば、指を置いた側を取る", () => {
  const play = createPlay([{ k: "tap", p: [[2000, 2]] }, { k: "tap", p: [[2100, 3]] }]);
  assert.equal(play.press(2.05, 3.1, 1)[0].lane, 3);
  assert.equal(play.press(2.06, 2.9, 2)[0].lane, 2);
});

test("速い連打で遅れても、次のノーツを先に取らない", () => {
  const play = createPlay([{ k: "tap", p: [[2000, 2]] }, { k: "tap", p: [[2160, 2]] }]);
  assert.deepEqual([2.085, 2.245].map((t) => play.press(t, 2.5, 1)[0].judge), ["GREAT", "GREAT"]);
  assert.equal(play.result().counts.MISS, 0);
});

test("ロング：終わりで離すと成功、早く離すと MISS", () => {
  const long: ChartNote[] = [{ k: "hold", p: [[2000, 1], [3000, 1]] }];
  const good = createPlay(long);
  good.press(2, 1.5, 1);
  good.tick(2.5, new Map([[1, 4.5]])); // 押している間は、指がレーンの外に出てもよい
  assert.equal(good.release(3.05, 4.5, 1)[0].judge, "PERFECT");
  const early = createPlay(long);
  early.press(2, 1.5, 1);
  assert.equal(early.release(2.4, 1.5, 1)[0].judge, "MISS");
  assert.equal(early.tick(4, none).length, 0, "同じ点を二度数えない");
});

test("スライド：途中は指の位置、終わりはレーンも合わせる", () => {
  const slide: ChartNote[] = [{ k: "slide", p: [[2000, 0], [2500, 2], [3000, 3]] }];
  const play = createPlay(slide);
  play.press(2, 0.5, 7);
  assert.equal(play.tick(2.5, new Map([[7, 2.4]]))[0].judge, "PERFECT");
  assert.equal(play.release(3, 3.5, 7)[0].judge, "PERFECT");
  assert.equal(play.result().score, 1_000_000);
  const off = createPlay(slide);
  off.press(2, 0.5, 7);
  assert.equal(off.tick(2.5, new Map([[7, 5.5]]))[0].judge, "MISS");
  assert.equal(off.release(3, 0.5, 7)[0].judge, "MISS");
});

test("曲線はすべての点を通る", () => {
  const pts: [number, number][] = [[0, 0], [1, 2], [2, 0], [3, 3]];
  for (const [t, lane] of pts) assert.ok(Math.abs(laneAt(pts, t) - lane) < 1e-9);
});

test("ランクの境目", () => {
  assert.deepEqual([950_000, 949_999, 800_000, 700_000, 699_999].map(rankOf), ["S", "A", "B", "C", "D"]);
});

// 帯の途中に別のノーツがあっても、まだ来ていない点の MISS でコンボを切らない。
test("スライドの始まりを外した場合、残りの点は到達した時刻で判定する", () => {
  const play = createPlay([
    { k: "slide", p: [[2000, 0], [3000, 1], [4000, 2]] },
    { k: "tap", p: [[2500, 4]] },
  ]);
  assert.deepEqual(play.tick(2.2, none).map((hit) => hit.judge), ["MISS"]);
  play.press(2.5, 4.5, 1);
  assert.equal(play.state.combo, 1);
  assert.deepEqual(play.tick(3, none).map((hit) => hit.judge), ["MISS"]);
  assert.equal(play.state.combo, 0);
  assert.deepEqual(play.tick(4.3, none).map((hit) => hit.judge), ["MISS"]);
  assert.equal(play.result().counts.MISS, 3);
});

test("スライドの途中は中心から 1.5 レーン以内、最後は左右のはみ出しが半分までの所で離す", () => {
  const play = createPlay([{ k: "slide", p: [[2000, 0], [2500, 2], [3000, 3]] }]);
  play.press(2, 0.5, 1);
  assert.equal(play.tick(2.5, new Map([[1, 4.1]]))[0].judge, "MISS");
  assert.equal(play.release(3, 4.6, 1)[0].judge, "MISS");
});

test("途中の点を外してもスライドが続き、最後の判定を受けられる", () => {
  const play = createPlay([{ k: "slide", p: [[2000, 0], [2500, 2], [3000, 3]] }]);
  play.press(2, 0.5, 1);
  assert.equal(play.tick(2.5, new Map([[1, 5.5]]))[0].judge, "MISS");
  assert.equal(play.release(3, 3.5, 1)[0].judge, "PERFECT");
  assert.equal(play.result().counts.PERFECT, 2);
});

test("スライドは押したキーを移動先のキーに押し替えられる", () => {
  const play = createPlay([{ k: "slide", p: [[2000, 0], [2500, 2], [3000, 3]] }]);
  play.press(2, 0.5, -1);
  play.moveKey(2.45, 2, -3);
  assert.equal(play.release(2.46, 0.5, -1).length, 0);
  assert.equal(play.tick(2.5, new Map([[-3, 2.5]]))[0].judge, "PERFECT");
  play.moveKey(2.95, 3, -4);
  assert.equal(play.release(3, 3.5, -4)[0].judge, "PERFECT");
  assert.equal(play.result().score, 1_000_000);
});

test("指の入力が取り消された場合、正しい時刻でもロングは失敗する", () => {
  const play = createPlay([{ k: "hold", p: [[2000, 0], [3000, 0]] }]);
  play.press(2, 0.5, 1);
  assert.equal(play.cancel(1)[0].judge, "MISS");
  assert.equal(play.tick(4, none).length, 0);
});
