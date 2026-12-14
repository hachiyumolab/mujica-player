import assert from "node:assert/strict";
import test from "node:test";
import type { Track } from "./libraryData";
import { SEASONS, activeSeasons, isInSeason, normalizeText, scoreText, seasonalPick, type Season } from "./seasonalData";

// テスト用の曲（曲名とアルバム名だけを変えて使う。名前は、実在しない架空のもの）
function track(id: string, title: string, album = "アルバム"): Track {
  return {
    id, title, artist: "A", albumArtist: "A", album, genre: "", durationSec: 100, missing: false, hasCover: false,
    sourcePath: `${id}.mp3`, format: "Mp3", addedAt: "",
  };
}
const season = (id: string): Season => SEASONS.find((s) => s.id === id)!;
const at = (month: number, day: number) => new Date(2026, month - 1, day, 12);

test("期間：その日を含み、年をまたぐ期間も扱う", () => {
  assert.equal(isInSeason(season("christmas"), at(12, 1)), true);
  assert.equal(isInSeason(season("christmas"), at(12, 25)), true);
  assert.equal(isInSeason(season("christmas"), at(12, 26)), false);
  assert.equal(isInSeason(season("christmas"), at(11, 30)), false);
  // 年末年始は、12/26 から 1/7（年をまたぐ）
  for (const [m, d] of [[12, 26], [12, 31], [1, 1], [1, 7]] as const) assert.equal(isInSeason(season("newyear"), at(m, d)), true, `${m}/${d}`);
  assert.equal(isInSeason(season("newyear"), at(1, 8)), false);
  // 冬は、12 月から 2 月（年をまたぐ）
  assert.equal(isInSeason(season("winter"), at(1, 15)), true);
  assert.equal(isInSeason(season("winter"), at(3, 1)), false);
});

test("期間：細かい行事が、広い季節より先に並ぶ", () => {
  assert.deepEqual(activeSeasons(at(12, 10)).map((s) => s.id), ["christmas", "winter"]);
  assert.deepEqual(activeSeasons(at(4, 1)).map((s) => s.id).slice(0, 2), ["sakura", "spring"]);
  assert.equal(activeSeasons(at(10, 20))[0].id, "halloween");
});

test("全部の季節・行事に、期間と、確かな言葉が 3 つ以上ある", () => {
  for (const s of SEASONS) {
    assert.ok(s.strong.length >= 3, s.id);
    assert.ok(s.priority > 0, s.id);
    assert.ok(new Set(SEASONS.map((x) => x.id)).size === SEASONS.length);
  }
});

test("正規化：全角・半角、大文字、アクセント記号をそろえる", () => {
  assert.equal(normalizeText("ＳＮＯＷ Ｍａｎ"), "snow man");
  assert.equal(normalizeText("Noël"), "noel");
  assert.equal(normalizeText("Año Nuevo"), "ano nuevo");
});

test("英語：語尾の変化を拾い、別の単語の一部には当たらない", () => {
  const winter = season("winter");
  for (const title of ["Snow", "Snowy Night", "Snowman", "It's snowing", "WINTER", "Winters", "Frozen Lake"]) {
    assert.ok(scoreText(winter, title) >= 2, title);
  }
  for (const title of ["Snowden is a name?".replace("Snowden", "Winterfell").replace("Winterfell", "Wintertide").replace("Wintertide", "Introduction"), "Fall in love"]) {
    assert.equal(scoreText(winter, title) >= 2, false, title);
  }
  // 単語の途中に当たらない：「イブ」を含む「ライブ」、「ring」を含む「string」
  assert.equal(scoreText(season("christmas"), "ライブ") >= 2, false);
  assert.equal(scoreText(season("junebride"), "string theory") >= 2, false);
  assert.equal(scoreText(season("summer"), "Seasons") >= 2, false);
});

test("英語の行事：洋楽に多い言い方に当たる", () => {
  assert.ok(scoreText(season("christmas"), "Merry Xmas Everybody") >= 2);
  assert.ok(scoreText(season("christmas"), "Silent Night") >= 2);
  assert.ok(scoreText(season("christmas"), "Santa Claus Is Coming") >= 2);
  assert.ok(scoreText(season("halloween"), "Haunted House Party") >= 2);
  assert.ok(scoreText(season("halloween"), "Pumpkin Spice") >= 2);
  assert.ok(scoreText(season("valentine"), "My Funny Valentine") >= 2);
  assert.ok(scoreText(season("summer"), "Summertime Sadness") >= 2);
  assert.ok(scoreText(season("summer"), "Surfin' on the Beach") >= 2);
  assert.ok(scoreText(season("autumn"), "Autumn Leaves") >= 2);
  assert.ok(scoreText(season("rainy"), "Rainy Days and Mondays") >= 2);
  assert.ok(scoreText(season("sakura"), "Cherry Blossom Girl") >= 2);
  assert.ok(scoreText(season("newyear"), "Happy New Year") >= 2);
  assert.ok(scoreText(season("junebride"), "Wedding Bells") >= 2);
});

test("日本語の行事：確かな言葉は 1 つで当たり、除外する並びは当たらない", () => {
  assert.ok(scoreText(season("summer"), "夏の終わりに") >= 2);
  assert.ok(scoreText(season("summer"), "海辺のカフェ") >= 2);
  assert.equal(scoreText(season("summer"), "海外ドラマ") >= 2, false);
  assert.equal(scoreText(season("summer"), "夏目さんの歌") >= 2, false);
  assert.ok(scoreText(season("sakura"), "桜ソング") >= 2);
  assert.ok(scoreText(season("christmas"), "聖夜に降る") >= 2);
  assert.equal(scoreText(season("spring"), "春日部の夜") >= 2, false);
  assert.ok(scoreText(season("tanabata"), "天の川にて") >= 2);
});

test("ほかの言語：韓国語・中国語・スペイン語・フランス語・ドイツ語の主な言葉に当たる", () => {
  assert.ok(scoreText(season("christmas"), "크리스마스 선물") >= 2);
  assert.ok(scoreText(season("christmas"), "Feliz Navidad") >= 2);
  assert.ok(scoreText(season("christmas"), "Joyeux Noël") >= 2);
  assert.ok(scoreText(season("christmas"), "Weihnachtslied") >= 2);
  assert.ok(scoreText(season("winter"), "겨울 이야기") >= 2);
  assert.ok(scoreText(season("winter"), "Un invierno largo") >= 2);
  assert.ok(scoreText(season("summer"), "여름 바다") >= 2);
  assert.ok(scoreText(season("summer"), "Verano azul") >= 2);
  assert.ok(scoreText(season("sakura"), "벚꽃 엔딩") >= 2);
});

test("広い言葉：1 種類だけでは当たらず、2 種類重なると当たる", () => {
  const bride = season("junebride");
  assert.equal(scoreText(bride, "Ring Ring") >= 2, false); // 同じ言葉は 1 回
  assert.equal(scoreText(bride, "Ring of Fire") >= 2, false);
  assert.ok(scoreText(bride, "Ring and Vows") >= 2);
  const halloween = season("halloween");
  assert.equal(scoreText(halloween, "Dark Side") >= 2, false);
  assert.ok(scoreText(halloween, "Dark Nightmare") >= 2);
});

test("おすすめ：当たった曲が 3 曲に届かなければ出さず、足りれば細かい行事から選ぶ", () => {
  const library = [track("1", "Snow Song"), track("2", "冬の朝"), track("3", "ふつうの曲"), track("4", "もう一つの曲")];
  assert.equal(seasonalPick(library, at(12, 10), "2026-12-10"), null, "冬の曲が 2 曲だけ");
  const more = [...library, track("5", "Winter Rain")];
  const winterOnly = seasonalPick(more, at(1, 20), "2026-01-20");
  assert.equal(winterOnly?.season.id, "winter");
  assert.deepEqual(winterOnly?.tracks.map((t) => t.id).sort(), ["1", "2", "5"]);
  // 12/10 は、クリスマスの曲が足りなければ、冬の棚に下りる
  assert.equal(seasonalPick(more, at(12, 10), "2026-12-10")?.season.id, "winter");
  // クリスマスの曲が 3 曲あれば、クリスマスが先
  const xmas = [...more, track("6", "Christmas Eve"), track("7", "聖夜のうた"), track("8", "Jingle Bells")];
  assert.equal(seasonalPick(xmas, at(12, 10), "2026-12-10")?.season.id, "christmas");
});

test("おすすめ：期間の外では出さない。同じ日は同じ並び、日が変わると並びが変わる", () => {
  const library = Array.from({ length: 30 }, (_, i) => track(`s${i}`, `Summer ${i}`));
  assert.equal(seasonalPick(library, at(1, 20), "2026-01-20"), null);
  const order = (day: string) => seasonalPick(library, at(8, 1), day)!.tracks.map((t) => t.id).join();
  assert.equal(order("2026-08-01"), order("2026-08-01"));
  assert.notEqual(order("2026-08-01"), order("2026-08-02"));
});

test("おすすめ：アルバム名の確かな言葉は、その中の曲に効くが、広い言葉 1 つでは足りない", () => {
  const xmasAlbum = [track("1", "Track A", "Christmas Collection"), track("2", "Track B", "Christmas Collection"), track("3", "Track C", "Christmas Collection")];
  assert.equal(seasonalPick(xmasAlbum, at(12, 5), "2026-12-05")?.season.id, "christmas");
  const weak = [track("1", "Track A", "Angel Album"), track("2", "Track B", "Angel Album"), track("3", "Track C", "Angel Album")];
  assert.equal(seasonalPick(weak, at(12, 5), "2026-12-05"), null);
});
