// 再生の順番（シャッフル・リピート）のテスト。実行: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { allSongsShuffleOrder, reconcileAllSongsOrder, dropUpcoming, dropUpcomingItem, hasHandPicked, moveBlock, insertAfter, nextRepeat, playedBefore, previousPosition, previousTrackPosition, shuffledOrder, stepOrder, straightOrder, survivingQueue, withoutFromOrder } from "./queue.ts";

// 決まった数を順に返す「乱数」（テストの結果を毎回同じにするため）
function fixedRandom(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

const songs = (n: number) => Array.from({ length: n }, () => ({}));

test("順番：シャッフルなしは 0 から順に並ぶ", () => {
  assert.deepEqual(straightOrder(4), [0, 1, 2, 3]);
  assert.deepEqual(straightOrder(0), []);
});

test("シャッフル：選んだ曲が先頭で、全部の曲が 1 回ずつ入る", () => {
  const order = shuffledOrder(songs(6), 3, fixedRandom([0.1, 0.9, 0.5, 0.3, 0.7]));
  assert.equal(order[0], 3);
  assert.equal(order.length, 6);
  assert.deepEqual([...order].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
});

test("シャッフル：乱数が変わると、2 曲目以降の並びが変わる", () => {
  const a = shuffledOrder(songs(8), 0, fixedRandom([0.0]));
  const b = shuffledOrder(songs(8), 0, fixedRandom([0.99]));
  assert.notDeepEqual(a, b);
});

test("シャッフル：空のキューは空、範囲外の先頭は付けない", () => {
  assert.deepEqual(shuffledOrder(songs(0), 0), []);
  assert.equal(shuffledOrder(songs(3), -1, fixedRandom([0.5])).length, 3);
});

// 種を決めた乱数。並びの偏りを、毎回同じ結果で数える
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const repeats = (order: number[], keys: (string | null)[]) => order.filter((x, i) => i > 0 && keys[x] !== null && keys[x] === keys[order[i - 1]]).length;

test("シャッフル：4 組 3 曲ずつなら、同じアーティストがほとんど続かない", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ artist: `歌手${i % 4}` }));
  const random = seeded(1);
  let broken = 0;
  for (let n = 0; n < 2000; n += 1) {
    const order = shuffledOrder(items, n % 12, random);
    assert.equal(order[0], n % 12);
    assert.equal(new Set(order).size, 12);
    if (repeats(order, items.map((t) => t.artist)) > 0) broken += 1;
  }
  assert.ok(broken < 40, `2000 回のうち ${broken} 回続いた（完全なランダムなら約 1780 回）`);
});

test("シャッフル：半分が同じアーティストでも離し、1 組だけならアルバムを離す", () => {
  const random = seeded(2);
  const half = Array.from({ length: 20 }, (_, i) => ({ artist: i % 2 ? "多い歌手" : `歌手${i}` }));
  const one = Array.from({ length: 20 }, (_, i) => ({ artist: "同じ歌手", album: `アルバム${i % 4}` }));
  for (let n = 0; n < 200; n += 1) {
    assert.equal(repeats(shuffledOrder(half, 1, random), half.map((t) => t.artist)), 0);
    assert.ok(repeats(shuffledOrder(one, 0, random), one.map((t) => t.album)) <= 1);
  }
});

test("シャッフル：離しようがないときや情報が無いときも、どの曲も同じくらい先に来る", () => {
  for (const items of [songs(6), Array.from({ length: 6 }, () => ({ artist: "同じ歌手", album: "同じアルバム" }))]) {
    const random = seeded(3);
    const second = [0, 0, 0, 0, 0, 0];
    for (let n = 0; n < 5000; n += 1) second[shuffledOrder(items, 0, random)[1]] += 1;
    assert.ok(second.slice(1).every((c) => c > 850 && c < 1150), second.join(" "));
  }
});

test("曲送り：リピートなしは端で止まる（null）", () => {
  assert.equal(stepOrder(1, 3, 1, false), 2);
  assert.equal(stepOrder(2, 3, 1, false), null);
  assert.equal(stepOrder(0, 3, -1, false), null);
});

test("曲送り：すべてリピートは端から反対の端へ回る", () => {
  assert.equal(stepOrder(2, 3, 1, true), 0);
  assert.equal(stepOrder(0, 3, -1, true), 2);
  assert.equal(stepOrder(0, 0, 1, true), null);
});

test("右スワイプ：前の位置に戻り、すべてリピートのときだけ先頭から末尾へ回る", () => {
  assert.equal(previousTrackPosition(2, 4, "one"), 1);
  assert.equal(previousTrackPosition(0, 4, "off"), null);
  assert.equal(previousTrackPosition(0, 4, "one"), null);
  assert.equal(previousTrackPosition(0, 4, "all"), 3);
  assert.equal(previousTrackPosition(0, 1, "all"), null);
  assert.equal(previousTrackPosition(-1, 4, "all"), null);
});

test("曲を外したあとの順番：外した添字を抜き、後ろを 1 つ詰める", () => {
  assert.deepEqual(withoutFromOrder([2, 0, 3, 1], 1), [1, 0, 2]);
  assert.deepEqual(withoutFromOrder([0, 1, 2], 2), [0, 1]);
});

test("リピートの切り替え：オフ → すべて → 1 曲 → オフ", () => {
  assert.equal(nextRepeat("off"), "all");
  assert.equal(nextRepeat("all"), "one");
  assert.equal(nextRepeat("one"), "off");
});

test("次に再生：今の位置のすぐ後ろに差し込む", () => {
  assert.deepEqual(insertAfter([2, 0, 1], 0, [3, 4]), [2, 3, 4, 0, 1]);
  assert.deepEqual(insertAfter([0, 1, 2], 2, [3]), [0, 1, 2, 3]);
});

test("次に再生：何も流れていなければ先頭に置く", () => {
  assert.deepEqual(insertAfter([0, 1], -1, [2]), [2, 0, 1]);
  assert.deepEqual(insertAfter([], -1, [0]), [0]);
});

test("曲を、別の曲の前や後ろへ動かせる", () => {
  const order = [0, 1, 2, 3, 4];
  assert.deepEqual(moveBlock(order, 0, [4], 1, false), { order: [0, 4, 1, 2, 3], pos: 0 });
  assert.deepEqual(moveBlock(order, 0, [1], 3, true), { order: [0, 2, 3, 1, 4], pos: 0 });
});

test("複数の曲は、前後の順を保ったまま、まとめて動く", () => {
  const order = [0, 1, 2, 3, 4, 5];
  // 選んだ順ではなく、今の並びの順で入る
  assert.deepEqual(moveBlock(order, 0, [4, 2], 1, false), { order: [0, 2, 4, 1, 3, 5], pos: 0 });
  assert.deepEqual(moveBlock(order, 0, [1, 3], 5, true), { order: [0, 2, 4, 5, 1, 3], pos: 0 });
});

test("再生済みの曲を次に再生へ、次に再生の曲を再生済みへ動かせる（今の曲の位置も追う）", () => {
  const order = [0, 1, 2, 3, 4]; // 今の曲は 2（位置 2）
  // 再生済みの 0 を、今の曲の後ろへ：今の曲が 1 つ前へ寄る
  assert.deepEqual(moveBlock(order, 2, [0], 2, true), { order: [1, 2, 0, 3, 4], pos: 1 });
  // 次に再生の 4 を、今の曲の前へ：今の曲が 1 つ後ろへ寄る
  assert.deepEqual(moveBlock(order, 2, [4], 2, false), { order: [0, 1, 4, 2, 3], pos: 3 });
  // 再生済みどうしの並べ替えでは、今の曲の位置は変わらない
  assert.deepEqual(moveBlock(order, 2, [0], 1, true), { order: [1, 0, 2, 3, 4], pos: 2 });
});

test("今の曲は動かさず、動かす先が動かす曲自身のときや、順番が変わらないときは何もしない", () => {
  const order = [2, 0, 1, 3];
  assert.equal(moveBlock(order, 1, [0], 3, false).order, order); // 今の曲（0）は動かさない
  assert.equal(moveBlock(order, 1, [3], 3, true).order, order); // 自分自身の隣
  assert.equal(moveBlock(order, 1, [1], 3, false).order, order); // もともとその位置
  assert.equal(moveBlock(order, 1, [9], 3, false).order, order); // 知らない曲
  // 選んだ中に今の曲（0）が混ざっていても、今の曲は残して、ほかの曲（3）だけが動く
  assert.deepEqual(moveBlock(order, 1, [0, 3], 2, false), { order: [3, 2, 0, 1], pos: 2 });
});

test("前の曲：再生済みに見えている曲を、並べ替えたあとの順にさかのぼる", () => {
  const queue = ["a", "b", "c", "d", "e"];
  const played = new Set(["a", "b", "c"]);
  // 再生済みは a, b, c、今の曲は d。c を a の前へ動かすと、b → a → c の順に戻る
  const moved = moveBlock([0, 1, 2, 3, 4], 3, [2], 0, false);
  const back: string[] = [];
  for (let pos: number | null = moved.pos; ;) {
    pos = previousPosition(queue, moved.order, pos, played, false);
    if (pos === null) break;
    back.push(queue[moved.order[pos]]);
  }
  assert.deepEqual(back, ["b", "a", "c"]);
});

test("前の曲：途中の曲へ飛んだときは、飛ばした曲ではなく、直前に聴いた曲へ戻る", () => {
  const queue = ["a", "b", "c", "d"];
  assert.equal(previousPosition(queue, [0, 1, 2, 3], 3, new Set(["a", "d"]), false), 0);
  assert.equal(previousPosition(queue, [0, 1, 2, 3], 2, new Set(["c"]), false), 1); // アルバムの途中から始めた：並びの 1 つ前
  assert.equal(previousPosition(queue, [0, 1, 2, 3], 0, new Set(["a"]), false), null);
  assert.equal(previousPosition(queue, [0, 1, 2, 3], 0, new Set(["a"]), true), 3); // すべてリピート
});

test("置き換えの確認は、自分で足した・動かした曲が次に残っているときだけ", () => {
  const queue = ["a", "b", "c"];
  const order = [0, 2, 1];
  assert.equal(hasHandPicked(queue, order, 0, new Set()), false); // 一覧を順に流しているだけ
  assert.equal(hasHandPicked(queue, order, 0, new Set(["b"])), true);
  assert.equal(hasHandPicked(queue, order, 2, new Set(["b"])), false); // 流し終えた（今の曲になった）
});

test("次に再生をすべて削除：今の曲までを、元の並びのまま残す", () => {
  // シャッフル中（c → a が流れ、このあと d, b）
  const rest = dropUpcoming(["a", "b", "c", "d"], [2, 0, 3, 1], 1);
  assert.deepEqual(rest.queue, ["a", "c"]);
  assert.deepEqual(rest.order.map((i) => rest.queue[i]), ["c", "a"]);
});

test("再生済み：今の曲より前で、実際に再生した曲だけを、流した順に並べる", () => {
  const queue = ["a", "b", "c", "d", "e"];
  // c から再生して d へ進んだ。飛ばした a・b は出さない
  assert.deepEqual(playedBefore(queue, [0, 1, 2, 3, 4], 3, new Set(["c", "d"])), [{ item: "c", pos: 2, id: 2 }]);
  // シャッフル中は、流した順
  assert.deepEqual(playedBefore(queue, [4, 0, 2, 1, 3], 2, new Set(["e", "a", "c"])).map((row) => row.item), ["e", "a"]);
  assert.deepEqual(playedBefore(queue, [0, 1, 2, 3, 4], -1, new Set(["a"])), [], "何も流れていない");
});

test("次に再生を 1 曲だけ削除：同じ曲とシャッフル順、再生中の位置を保つ", () => {
  const queue = ["a", "b", "a", "c"];
  const order = [3, 1, 2, 0];
  const rest = dropUpcomingItem(queue, order, 1, 0);
  assert.deepEqual(rest, { queue: ["b", "a", "c"], order: [2, 0, 1] });
  assert.equal(dropUpcomingItem(queue, order, 1, 1), null); // 再生中
  assert.equal(dropUpcomingItem(queue, order, 1, 3), null); // 再生済み
  assert.equal(dropUpcomingItem(queue, order, 1, 99), null);
});

// イマイチの評価を全曲シャッフルにだけ使い、明示選択・手動で追加した曲は保つ。
test("全曲シャッフルではイマイチを除外し、曲の元の並びは変えない", () => {
  const queue = ["a", "b", "c", "d"].map((id) => ({ id }));
  const dislikes = new Set(["b", "d"]);
  assert.deepEqual(allSongsShuffleOrder(queue, 0, dislikes, new Set(), () => 0), [0, 2]);
  assert.deepEqual(allSongsShuffleOrder(queue, 1, dislikes, new Set([queue[3]]), () => 0).sort(), [0, 1, 2, 3]);
  assert.deepEqual(straightOrder(queue.length), [0, 1, 2, 3]);
  assert.deepEqual(allSongsShuffleOrder(queue, -1, new Set(["a", "b", "c", "d"])), []);
});

test("全曲シャッフル中の評価変更は残りの順番を保ち、手動追加された曲と再生中の曲を残す", () => {
  const queue = ["a", "b", "c", "d"].map((id) => ({ id }));
  const order = [2, 1, 3, 0];
  assert.deepEqual(reconcileAllSongsOrder(queue, order, 1, new Set(["a", "b", "c", "d"]), new Set([queue[3]])), [1, 3]);
  assert.deepEqual(reconcileAllSongsOrder(queue, [1, 3], 0, new Set(["b", "c"]), new Set([queue[3]])), [1, 3, 0]);
});

test("保存したキューは、ライブラリから消えた曲を除いて戻す", () => {
  const ids = ["a", "b", "c", "d"];
  const without = (...gone: string[]) => (id: string) => !gone.includes(id);
  assert.deepEqual(survivingQueue(ids, 2, 30, without()), { rows: [0, 1, 2, 3], index: 2, position: 30 });
  assert.deepEqual(survivingQueue(ids, 2, 30, without("a", "d")), { rows: [1, 2], index: 1, position: 30 }, "前後の曲が消えても、今の曲と位置は変わらない");
  assert.deepEqual(survivingQueue(ids, 2, 30, without("c")), { rows: [0, 1, 3], index: 2, position: 0 }, "今の曲が消えたら、次の曲の頭から");
  assert.deepEqual(survivingQueue(ids, 3, 30, without("d")), { rows: [0, 1, 2], index: 2, position: 0 }, "次の曲が無ければ、最後の曲");
  assert.equal(survivingQueue(ids, 0, 0, () => false), null);
});
