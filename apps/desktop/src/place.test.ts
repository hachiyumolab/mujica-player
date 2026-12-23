import assert from "node:assert/strict";
import test from "node:test";
import { currentOf, newHistory, pushPage, type History } from "./navHistory";
import { atTabRootOf, backOf, goUp, openedFrom, placeOf, samePlace, START, tabOf, withoutGone, type Place, type PlaceDetail, type Screen } from "./place";

const open = (h: History<Place>, screen: Screen, detail?: PlaceDetail, tab: Place["tab"] = "general") =>
  pushPage(h, openedFrom(currentOf(h), placeOf(screen, tab, detail)), samePlace);
const at = (h: History<Place>) => { const { screen, album, artist, genre } = currentOf(h); return [screen, album, artist, genre].filter(Boolean).join("/"); };

test("季節の曲から開いたアルバムは、季節の曲に戻り、そのあとホームに戻る。タブはずっとホーム", () => {
  let h = open(open(newHistory(START), "season"), "albums", { album: "A" });
  assert.deepEqual([at(h), tabOf(currentOf(h))], ["albums/A", "home"]);
  h = goUp(h);
  assert.deepEqual([at(h), tabOf(currentOf(h))], ["season", "home"]);
  h = goUp(h);
  assert.equal(at(h), "home");
  assert.equal(goUp(h), h, "いちばん上では動かない");
});

test("一覧から開いたものは一覧に、検索から開いたものは検索に戻る", () => {
  assert.equal(at(goUp(open(open(newHistory(START), "albums"), "albums", { album: "A" }))), "albums");
  const found = open(open(newHistory(START), "search"), "genres", { genre: "G" });
  assert.deepEqual([tabOf(currentOf(found)), at(goUp(found))], ["search", "search"]);
});

test("アーティストとアルバムを行き来しても、開いた順に 1 つずつ戻る", () => {
  let h = open(newHistory(START), "artists");
  h = open(h, "artists", { artist: "X" });
  h = open(h, "artists", { artist: "X", album: "A" });
  h = open(h, "artists", { artist: "Y" });
  const seen: string[] = [];
  while (backOf(currentOf(h))) { h = goUp(h); seen.push(at(h)); }
  assert.deepEqual(seen, ["artists/A/X", "artists/X", "artists"]);
});

test("設定は、開いたページに戻る。設定の中でタブを切り替えても変わらない", () => {
  let h = open(newHistory(placeOf("playlists", "general")), "settings");
  h = open(open(h, "settings", undefined, "data"), "settings", undefined, "add");
  assert.deepEqual([tabOf(currentOf(h)), at(goUp(h))], ["library", "playlists"]);
});

test("ゲームの中は、来た順でなく、1 つ上の階層に戻る", () => {
  let h = open(newHistory(START), "game", { game: { name: "setup", rule: "intro", artist: null } });
  h = goUp(h);
  assert.equal(currentOf(h).game?.name, "form");
  h = goUp(h);
  assert.equal(currentOf(h).game?.name, "home");
  assert.equal(backOf(currentOf(h)), null);
});

test("別のタブで同じページを見ていても、開いた側のタブに戻る", () => {
  const list = open(newHistory(START), "artists");
  const inLibrary = open(list, "artists", { artist: "X" });
  const fromHome = open(open(newHistory(START), "artists", { artist: "X" }), "albums", { album: "A" });
  // ライブラリの X を見たあと、ホームのタブに切り替えて、覚えておいた A を開いた並び
  const h = goUp(pushPage(inLibrary, currentOf(fromHome), samePlace));
  assert.deepEqual([at(h), tabOf(currentOf(h))], ["artists/X", "home"]);
});

test("一覧などのいちばん上のページは、どこから開いても戻る先を持たない", () => {
  for (const screen of ["home", "reflection", "game", "playlists", "artists", "albums", "genres", "songs", "search"] as const) {
    const h = open(open(newHistory(START), "season"), screen);
    assert.ok(atTabRootOf(currentOf(h)), screen);
    assert.equal(backOf(currentOf(h)), null, screen);
  }
});

test("開いた元のプレイリストを消したら、その手前に戻る", () => {
  const h = open(open(newHistory(START), "pl:1"), "albums", { album: "A" });
  const gone = (p: Place) => p.screen === "pl:1";
  const left = withoutGone(currentOf(h), gone)!;
  assert.deepEqual([left.album, left.from?.screen], ["A", "home"]);
  assert.equal(withoutGone(h.stack[1], gone)?.screen, "home");
  assert.equal(withoutGone(START, gone), START, "関係のないページは、そのまま");
});
