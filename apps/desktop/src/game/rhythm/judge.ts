// リズムゲームの判定と得点（docs/rhythm-game-spec.md の 3・4・9 章）。画面や音とは切り離して、時刻（秒）とレーンだけで決める。
export type Kind = "tap" | "hold" | "slide";
/** p は（時刻ミリ秒, レーン）の並び。ロングは始まりと終わり、スライドは途中のノーツも含む */
export type ChartNote = { k: Kind; p: [number, number][] };
export type Judgement = "PERFECT" | "GREAT" | "GOOD" | "MISS";

// PERFECT・GREAT・GOOD になる、時刻のずれ（秒）
export const PRESS = [0.07, 0.12, 0.17];
const RELEASE = [0.13, 0.18, 0.23];
const WEIGHT: Record<Judgement, number> = { PERFECT: 1, GREAT: 0.7, GOOD: 0.4, MISS: 0 };
const COMBO_CAP = 50;
// 指は、レーンの境目にも落ちる。ノーツの左右に、レーン半分までのはみ出しは受け付ける。
// はみ出した分は、時刻のずれに足して比べる（隣のレーンのノーツを、先に取ってしまわないように）
const EDGE = 0.5;
const EDGE_COST = 0.2; // 秒／レーン
// レーンの内側を遅れて叩いた指は、次のノーツより、過ぎたばかりのノーツのものとみなす（速い連打で、1 つずれて外れ続けないように）
const LATE_COST = 0.5;
export const RELAY_REACH = 1.5; // 途中のノーツを通るときの、中心からの幅（レーン）

const overhang = (x: number, lane: number) => Math.max(0, Math.abs(x - (lane + 0.5)) - 0.5);

const grade = (error: number, limits: number[]): Judgement => {
  const e = Math.abs(error);
  return e <= limits[0] ? "PERFECT" : e <= limits[1] ? "GREAT" : e <= limits[2] ? "GOOD" : "MISS";
};

/** スライドの道筋：途中のノーツをすべて通る、行き過ぎない 3 次の曲線。描くときと判定で同じものを使う */
export function laneAt(pts: [number, number][], t: number): number {
  const n = pts.length - 1;
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[n][0]) return pts[n][1];
  let i = 0;
  while (t >= pts[i + 1][0]) i += 1;
  const slope = (k: number) => (pts[k + 1][1] - pts[k][1]) / (pts[k + 1][0] - pts[k][0]);
  const tangent = (k: number) => {
    if (k === 0 || k === n) return 0;
    const a = slope(k - 1), b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = pts[i + 1][0] - pts[i][0], u = (t - pts[i][0]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * pts[i][1] + (u3 - 2 * u2 + u) * h * tangent(i) + (3 * u2 - 2 * u3) * pts[i + 1][1] + (u3 - u2) * h * tangent(i + 1);
}

export type Note = {
  k: Kind;
  pts: [number, number][]; // （秒, レーン）
  next: number; // 次に判定する点の番号（pts.length なら終わり）
  pointer: number | null; // 押し続けている指
  broken: boolean; // 押し始めを外したか、途中で離した帯
};

export type Hit = { judge: Judgement; lane: number; kind: Kind; relay: boolean };

export function createPlay(chart: ChartNote[]) {
  const notes: Note[] = chart.map((n) => ({ k: n.k, pts: n.p.map(([ms, lane]) => [ms / 1000, lane] as [number, number]), next: 0, pointer: null, broken: false }));
  const total = notes.reduce((sum, n) => sum + n.pts.length, 0);
  const full = comboSum(total);
  const state = { notes, combo: 0, maxCombo: 0, weight: 0, comboPoints: 0, counts: { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 } };
  let out: Hit[] = [];
  // まだ押していないノーツは、この番号より後ろにある
  let first = 0;

  function score(judge: Judgement, note: Note, index: number) {
    state.counts[judge] += 1;
    state.weight += WEIGHT[judge];
    state.combo = judge === "MISS" ? 0 : state.combo + 1;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    state.comboPoints += Math.min(state.combo, COMBO_CAP);
    out.push({ judge, lane: note.pts[index][1], kind: note.k, relay: note.k === "slide" && index > 0 && index < note.pts.length - 1 });
  }

  // 未来の点まで先に採点すると、間にある別のノーツのコンボが変わってしまう。
  function drop(note: Note) {
    note.pointer = null;
    note.broken = true;
    score("MISS", note, note.next++);
  }

  const flush = () => {
    const hits = out;
    out = [];
    return hits;
  };

  return {
    state,
    total,
    /** 指を置いた。x はレーンの単位の横の位置（0〜6）。いちばん近い、まだ押していないノーツに使う */
    press(t: number, x: number, pointer: number): Hit[] {
      let best: Note | null = null;
      let nearest = Infinity;
      for (let i = first; i < notes.length; i += 1) {
        const note = notes[i];
        if (note.pts[0][0] > t + PRESS[2]) break;
        const off = t - note.pts[0][0], over = overhang(x, note.pts[0][1]);
        if (note.next !== 0 || Math.abs(off) > PRESS[2] || over >= EDGE) continue;
        const cost = (off > 0 && over === 0 ? off * LATE_COST : Math.abs(off)) + over * EDGE_COST;
        if (cost >= nearest) continue;
        best = note;
        nearest = cost;
      }
      if (best) {
        score(grade(t - best.pts[0][0], PRESS), best, 0);
        best.next = 1;
        if (best.k !== "tap") best.pointer = pointer;
      }
      return flush();
    },
    /** スライドのキーを押し替える。移動先のキーは、通常のノーツに使っていない場合だけ渡す。 */
    moveKey(t: number, lane: number, pointer: number) {
      const slide = notes.find((note) => note.k === "slide" && note.pointer !== null && note.pointer < 0 &&
        Math.abs(laneAt(note.pts, t) - lane) <= 1);
      if (slide) slide.pointer = pointer;
    },
    /** 指を離した。x はレーンの単位の横の位置（0〜6） */
    release(t: number, x: number, pointer: number): Hit[] {
      for (const note of notes) {
        if (note.pointer !== pointer) continue;
        const last = note.pts.length - 1;
        const end = note.pts[last];
        // 途中のノーツを残して離したら、残りは外れ。終わりは、スライドならレーンも合わせる
        if (note.next < last || (note.k === "slide" && overhang(x, end[1]) >= EDGE)) {
          drop(note);
        } else if (note.next === last) {
          score(grade(t - end[0], RELEASE), note, last);
          note.next += 1;
          note.pointer = null;
        }
      }
      return flush();
    },
    /** 入力が OS に取り消された場合は、離した時刻の判定を成功させない。 */
    cancel(pointer: number) {
      for (const note of notes) {
        if (note.pointer === pointer) drop(note);
      }
      return flush();
    },
    /** 時間を進める。pointers は、指ごとの今の横の位置（レーンの単位） */
    tick(t: number, pointers: Map<number, number>): Hit[] {
      while (first < notes.length && notes[first].next >= notes[first].pts.length) first += 1;
      const pending: { note: Note; index: number; due: number }[] = [];
      for (let i = first; i < notes.length; i += 1) {
        const note = notes[i];
        if (note.pts[0][0] > t) break;
        const last = note.pts.length - 1;
        // 同じフレームで複数の点を通過しても、曲の時刻順に採点する。
        for (let index = note.next; index <= last; index += 1) {
          const due = note.pts[index][0] + (index === 0 ? PRESS[2] : index === last ? RELEASE[2] : 0);
          if (index === 0 || index === last ? t <= due : t < due) break;
          pending.push({ note, index, due });
        }
      }
      pending.sort((a, b) => a.due - b.due);
      for (const { note, index } of pending) {
        if (index === 0 || index === note.pts.length - 1) {
          drop(note);
          continue;
        }
        const x = note.pointer === null ? undefined : pointers.get(note.pointer);
        const on = x !== undefined && Math.abs(x - (laneAt(note.pts, note.pts[index][0]) + 0.5)) <= RELAY_REACH;
        score(on ? "PERFECT" : "MISS", note, index);
        note.next += 1;
      }
      return flush();
    },
    result() {
      const all = state.counts.PERFECT === total;
      return {
        score: total === 0 ? 0 : Math.floor((900_000 * state.weight) / total + (100_000 * state.comboPoints) / full + 1e-6),
        maxCombo: state.maxCombo,
        counts: { ...state.counts },
        allPerfect: total > 0 && all,
        fullCombo: total > 0 && state.counts.MISS === 0 && state.maxCombo === total,
      };
    },
  };
}

/** すべてつないだときの、コンボの点の合計 */
function comboSum(n: number): number {
  const head = Math.min(n, COMBO_CAP);
  return (head * (head + 1)) / 2 + Math.max(0, n - COMBO_CAP) * COMBO_CAP;
}

export const rankOf = (score: number) => (score >= 950_000 ? "S" : score >= 900_000 ? "A" : score >= 800_000 ? "B" : score >= 700_000 ? "C" : "D");
