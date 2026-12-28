import assert from "node:assert/strict";
import test from "node:test";
import { formatGenres, genreHue, genreNames, genresByUse, inGenre, sharesGenre, withGenres } from "./genreStyle";
import { searchGenres } from "./libraryData";

test("ジャンルの色：決めてあるジャンルは、いつも同じ色", () => {
  assert.equal(genreHue("JPop"), genreHue("JPop"));
  assert.equal(typeof genreHue("Rock"), "number");
});

test("ジャンルの色：大文字小文字・全角半角・記号・空白の違いは同じジャンルとして扱う", () => {
  assert.equal(genreHue("Alt. Rock"), genreHue("alt rock"));
  assert.equal(genreHue("ＪＰＯＰ"), genreHue("jpop"));
  assert.equal(genreHue("Hip-Hop"), genreHue("HIPHOP"));
});

test("ジャンルの色：Pop と Pops（表記の違い）は同じ色", () => {
  assert.equal(genreHue("Pop"), genreHue("Pops"));
});

test("ジャンルの色：知らないジャンルも、名前から決まった色になり、0〜359 に収まる", () => {
  const hue = genreHue("Shoegaze") as number;
  assert.equal(hue, genreHue("Shoegaze"));
  assert.ok(hue >= 0 && hue < 360);
  assert.notEqual(genreHue("Shoegaze"), genreHue("Folk"));
});

test("ジャンルの色：ジャンルが無い（空・記号だけ）ときは色を付けない", () => {
  assert.equal(genreHue(""), null);
  assert.equal(genreHue("  "), null);
  assert.equal(genreHue("---"), null);
});

test("ジャンルの色：数の多い主なジャンルは、色相が 20 度以上離れている", () => {
  const main = ["JPop", "Anime", "Soundtrack", "Pop", "Rock", "Electronic", "VOCALOID"].map((g) => genreHue(g) as number);
  for (let i = 0; i < main.length; i++) {
    for (let j = i + 1; j < main.length; j++) {
      const d = Math.abs(main[i] - main[j]);
      assert.ok(Math.min(d, 360 - d) >= 20, `${i} と ${j} が近すぎる`);
    }
  }
});

test("ジャンルの分け方：「; 」で区切り、空と重複は除く", () => {
  assert.deepEqual(genreNames("Pop; Jazz"), ["Pop", "Jazz"]);
  assert.deepEqual(genreNames("Pop; Jazz;  Pop; Jazz"), ["Pop", "Jazz"]);
  assert.deepEqual(genreNames("Pop;Jazz"), ["Pop;Jazz"]);
  assert.deepEqual(genreNames("R&amp;B"), ["R&amp;B"]);
  assert.deepEqual(genreNames(""), []);
  assert.deepEqual(genreNames("  "), []);
  assert.equal(formatGenres("Pop; Jazz"), "Pop、Jazz");
});

test("ジャンルの判定：複数のジャンルのどれかに入っていればよい。空のジャンルは「ジャンルの無い曲」", () => {
  assert.equal(inGenre("Pop; Jazz", "Jazz"), true);
  assert.equal(inGenre("Pop; Jazz", "Rock"), false);
  assert.equal(inGenre("Pop; Jazz", ""), false);
  assert.equal(inGenre("", ""), true);
  assert.equal(sharesGenre("Pop; Jazz", "Rock; Jazz"), true);
  assert.equal(sharesGenre("Pop", "Rock"), false);
  assert.equal(sharesGenre("", ""), false);
});

test("ジャンルの編集：今の順番を残して外し、足すものは後ろに並べる。変わらなければ、元の文字のまま", () => {
  const edit = (value: string, ...choices: [string, boolean][]) => withGenres(value, new Map(choices));
  assert.equal(edit("Pop; Jazz", ["Rock", true], ["Pop", false]), "Jazz; Rock");
  assert.equal(edit("", ["Rock", true]), "Rock");
  assert.equal(edit("Pop", ["Pop", false]), "");
  assert.equal(edit("Pop;  Jazz", ["Pop", true], ["Rock", false]), "Pop;  Jazz");
  assert.deepEqual(genresByUse([{ genre: "Pop" }, { genre: "Jazz; Rock" }, { genre: "Jazz" }, { genre: "" }]), ["Jazz", "Pop", "Rock"]);
});

test("ジャンルの検索：ぴったり → 先頭から → 途中の順。大文字小文字・記号・空白の違いは無視する", () => {
  const names = ["Electronic", "Alt. Rock", "JPop", "Rock", "♪"];
  assert.deepEqual(searchGenres(names, "ro"), ["Rock", "Electronic", "Alt. Rock"]);
  assert.deepEqual(searchGenres(names, "J-POP"), ["JPop"]);
  assert.deepEqual(searchGenres(names, "alt rock"), ["Alt. Rock"]);
  assert.deepEqual(searchGenres(names, "♪"), ["♪"]);
  assert.deepEqual(searchGenres(names, "夜"), []);
  assert.equal(searchGenres(names, " "), names);
});
