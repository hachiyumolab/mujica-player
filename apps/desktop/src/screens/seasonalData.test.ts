import cases from "./seasonCases.json";
import assert from "node:assert/strict";
import test from "node:test";
import type { SeasonPin } from "../listening/seasonPins";
import type { Track } from "./libraryData";
import { SEASONS, activeSeasons, isInSeason, normalizeText, scoreDetail, scoreText, seasonalPick, seasonState, type Season } from "./seasonalData";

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
  assert.ok(scoreText(season("junebride"), "Wedding Day") >= 2);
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

test("おすすめ：アルバム名は見ない（曲名に言葉がなければ、同じアルバムの曲がまとめて出ない）", () => {
  const xmasAlbum = [track("1", "Track A", "Christmas Collection"), track("2", "Track B", "Christmas Collection"), track("3", "Track C", "Christmas Collection")];
  assert.equal(seasonalPick(xmasAlbum, at(12, 5), "2026-12-05"), null);
});

test("同じ意味の言葉は 1 点：日本語と英語の両方があっても、2 点にならない", () => {
  const xmas = season("christmas");
  assert.equal(scoreText(xmas, "ロンド・ベル BELL"), 1);
  assert.equal(scoreText(season("winter"), "オーロラ aurora"), 1);
});

test("ほかの言葉の一部になっている言葉は、数えない（魔と魔法、星と星空）", () => {
  assert.equal(scoreText(season("halloween"), "魔法の料理"), 1);
  // 「星」は広い言葉（1 点）。「星空」は確かな言葉（2 点）で、その中の「星」は数えない
  assert.equal(scoreText(season("tanabata"), "星の王子"), 1);
  assert.equal(scoreText(season("tanabata"), "星空"), 2);
});

test("季節ではない並びは除く（青春・春奈・リフレイン・トレイン・海月）", () => {
  assert.equal(scoreText(season("spring"), "青春の続き") >= 2, false);
  assert.equal(scoreText(season("spring"), "春奈のうた") >= 2, false);
  assert.equal(scoreText(season("rainy"), "夜のリフレイン") >= 2, false);
  assert.equal(scoreText(season("rainy"), "夜行トレイン") >= 2, false);
  assert.equal(scoreText(season("summer"), "海月のスープ") >= 2, false);
  assert.equal(scoreText(season("rainy"), "雨宮さん") >= 2, false);
});

test("月の名前：数字・英語・昔の呼び名・韓国語で、その月を含む季節に当たる", () => {
  assert.ok(scoreText(season("summer"), "8月、昼の流れ星") >= 2);
  assert.ok(scoreText(season("endsummer"), "８月の終わり") >= 2, "全角の数字も、そろえて比べる");
  assert.ok(scoreText(season("winter"), "December Song") >= 2);
  assert.ok(scoreText(season("christmas"), "December Song") >= 2);
  assert.ok(scoreText(season("sakura"), "弥生のうた") >= 2);
  assert.ok(scoreText(season("autumn"), "October Sky") >= 2);
  assert.ok(scoreText(season("autumn"), "10월의 밤") >= 2);
  assert.ok(scoreText(season("winter"), "師走の街") >= 2);
});

test("月の名前：12 月の中の「2 月」は、2 月として数えない。ほかの月や、英語の March・May は入れない", () => {
  assert.equal(scoreText(season("valentine"), "12月の夜") >= 2, false);
  assert.equal(scoreText(season("winter"), "11月の雨") >= 2, false);
  assert.ok(scoreText(season("autumn"), "11月の雨") >= 2);
  assert.equal(scoreText(season("spring"), "Radetzky March") >= 2, false);
  assert.equal(scoreText(season("spring"), "Maybe Baby") >= 2, false);
  assert.equal(scoreText(season("summer"), "3月のうた") >= 2, false);
});

test("お月見：月夜は、ほかの言葉と重なったときだけ当たる（桜花ニ月夜のような曲を、お月見にしない）", () => {
  assert.equal(scoreText(season("tsukimi"), "桜花ニ月夜ト袖シグレ") >= 2, false);
  assert.ok(scoreText(season("sakura"), "桜花ニ月夜ト袖シグレ") >= 2);
  assert.ok(scoreText(season("tsukimi"), "満月の夜") >= 2);
});

test("ひらがなの言葉：ぱんぷきん・ばれんたいん・はなびなども当たる", () => {
  assert.ok(scoreText(season("halloween"), "Crazy Party Night ～ぱんぷきんの逆襲～") >= 2);
  assert.ok(scoreText(season("valentine"), "ばれんたいんの夜") >= 2);
  assert.ok(scoreText(season("summer"), "はなびの夜") >= 2);
  assert.equal(scoreText(season("summer"), "はなびら") >= 2, false, "花びらは、花火ではない");
});

test("名前や別の花に当たらない：秋桜（コスモス）・桜木は、桜ではない。七夕は、星の言葉 1 つで当たる", () => {
  assert.equal(scoreText(season("sakura"), "秋桜") >= 2, false);
  assert.equal(scoreText(season("sakura"), "桜木町") >= 2, false);
  assert.ok(scoreText(season("autumn"), "秋桜") >= 2);
  assert.ok(scoreText(season("tanabata"), "流れ星") >= 2);
  assert.equal(scoreText(season("autumn"), "花鳥風月") >= 2, false);
});

test("冬の言葉を含む別の意味の言葉は、冬にしない（マリンスノー・スノーボード）。スノードロップは春", () => {
  assert.equal(scoreText(season("winter"), "マリンスノーの花束") >= 2, false);
  assert.equal(scoreText(season("winter"), "Marine Snow") >= 2, false);
  assert.equal(scoreText(season("winter"), "スノーボード") >= 2, false);
  assert.equal(scoreText(season("winter"), "Snowdrop") >= 2, false);
  assert.ok(scoreText(season("spring"), "Snowdrop") >= 2);
  assert.ok(scoreText(season("winter"), "白い雪の夜") >= 2);
});

test("マリンスノーは、海の言葉として夏に当たり、冬には当たらない", () => {
  assert.ok(scoreText(season("summer"), "マリンスノーの花束") >= 2);
  assert.ok(scoreText(season("summer"), "Marine Snow") >= 2);
  assert.equal(scoreText(season("winter"), "マリンスノーの花束") >= 2, false);
});

test("複合語を優先する：ほかの季節の確かな言葉の一部は、数えない（季節をまたぐ）", () => {
  // 夏の「マリンスノー」があれば、冬の「スノー」は数えない。手で除く言葉を足さなくても、規則で外れる
  assert.equal(scoreText(season("winter"), "マリンスノー") >= 2, false);
  // 秋の「秋桜」があれば、桜の「桜」は数えない
  assert.equal(scoreText(season("sakura"), "秋桜") >= 2, false);
  assert.equal(scoreText(season("spring"), "秋桜") >= 2, false);
  assert.ok(scoreText(season("autumn"), "秋桜") >= 2);
  // 単独の「スノー」「桜」は、いつもどおり当たる
  assert.ok(scoreText(season("winter"), "スノー") >= 2);
  assert.ok(scoreText(season("sakura"), "桜") >= 2);
});

test("近い季節どうしは、お互いの言葉を消さない：夏の終わりの曲は、夏にも出る", () => {
  assert.ok(scoreText(season("endsummer"), "夏の終わりに") >= 2);
  assert.ok(scoreText(season("summer"), "夏の終わりに") >= 2);
  assert.ok(scoreText(season("winter"), "Silent Night Snow") >= 2);
  assert.ok(scoreText(season("christmas"), "Silent Night Snow") >= 2);
});

test("言葉の段：あいまいな言葉は、別の季節の確かな言葉があれば、数えない", () => {
  // 桜（確かな言葉）と月夜（あいまいな言葉）：桜だけ
  assert.ok(scoreText(season("sakura"), "桜花ニ月夜ト袖シグレ") >= 2);
  assert.equal(scoreText(season("tsukimi"), "桜花ニ月夜ト袖シグレ") >= 2, false);
  // 夏（確かな言葉）と雪（あいまいな言葉）：夏だけ
  assert.ok(scoreText(season("summer"), "真夏の雪") >= 2);
  assert.equal(scoreText(season("winter"), "真夏の雪") >= 2, false);
  // 幽霊（確かな言葉）と海（あいまいな言葉）：ハロウィンだけ
  assert.ok(scoreText(season("halloween"), "海の幽霊") >= 2);
  assert.equal(scoreText(season("summer"), "海の幽霊") >= 2, false);
  // ほかの季節の言葉がなければ、あいまいな言葉 1 つで当たる
  assert.ok(scoreText(season("winter"), "雪の降る街") >= 2);
  assert.ok(scoreText(season("summer"), "海辺のカフェ") >= 2);
  assert.ok(scoreText(season("tsukimi"), "月夜のうた") >= 2);
  // あいまいな言葉どうしは、お互いを消さない
  assert.ok(scoreText(season("summer"), "海と雪") >= 2);
  assert.ok(scoreText(season("winter"), "海と雪") >= 2);
});

test("言葉の段：広い言葉だけで当たる季節は、別の季節のあいまいな言葉があれば、数えない", () => {
  // 咲く＋花（広い言葉 2 種類）で桜に当たるが、雪（冬のあいまいな言葉）があるので、冬だけ
  assert.equal(scoreText(season("sakura"), "雪に咲く花") >= 2, false);
  assert.ok(scoreText(season("winter"), "雪に咲く花") >= 2);
  assert.ok(scoreText(season("sakura"), "咲く花") >= 2);
});

test("ラブソング：バレンタインに、恋・愛・love などの曲が 1 語で当たる。可愛いなどは当たらない", () => {
  const valentine = season("valentine");
  for (const title of ["恋のうた", "愛してる", "Love Me Again", "Lovers", "ラブストーリー", "Kiss Me", "好きだよ", "Sweet Darling", "Be My Valentine"]) {
    assert.ok(scoreText(valentine, title) >= 2, title);
  }
  for (const title of ["可愛いあの子", "愛知の夜", "Glove Box", "Lovely Day".replace("Lovely", "Clover")]) {
    assert.equal(scoreText(valentine, title) >= 2, false, title);
  }
  // 季節の言葉が別にあれば、ラブソングの言葉は数えない（Summer Love は、夏）
  assert.equal(scoreText(valentine, "Summer Love") >= 2, false);
  assert.ok(scoreText(season("summer"), "Summer Love") >= 2);
});

test("ラブソング：本命の曲が 10 曲に足りないときだけ、足りない分を足す。本命が足りていれば、入れない", () => {
  const loves = Array.from({ length: 50 }, (_, i) => track(`l${i}`, `Love Song ${i}`));
  const sweets = (n: number) => Array.from({ length: n }, (_, i) => track(`c${i}`, `Chocolate ${i}`));
  const pick = (n: number, day = "2026-02-10") => seasonalPick([...loves, ...sweets(n)], at(2, 10), day)!;
  // 本命が 3 曲：先頭に 3 曲、残り 7 曲がラブソング（日替わり）
  const few = pick(3);
  assert.equal(few.season.id, "valentine");
  assert.equal(few.tracks.length, 10);
  assert.deepEqual(few.tracks.slice(0, 3).map((t) => t.id).sort(), ["c0", "c1", "c2"]);
  assert.notEqual(few.tracks.slice(3).map((t) => t.id).join(), pick(3, "2026-02-11").tracks.slice(3).map((t) => t.id).join());
  // 本命が 12 曲：ラブソングは入らない
  const many = pick(12);
  assert.equal(many.tracks.length, 12);
  assert.ok(many.tracks.every((t) => t.id.startsWith("c")));
  // 本命が 0 曲でも、ラブソングだけで棚が出る
  const none = seasonalPick(loves, at(2, 10), "2026-02-10")!;
  assert.equal(none.tracks.length, 10);
  assert.equal(scoreDetail(season("valentine"), "Love Song 1").rank, 1);
  assert.equal(scoreDetail(season("valentine"), "Chocolate Rain").rank, 0);
});

test("季語でない連想の言葉は入れない（paradise）。花火は、単数でも複数でも夏。さくらんぼは、桜ではない", () => {
  assert.equal(scoreText(season("summer"), "Another Day in Paradise") >= 2, false);
  assert.ok(scoreText(season("summer"), "Firework") >= 2);
  assert.ok(scoreText(season("summer"), "Fireworks") >= 2);
  assert.equal(scoreText(season("sakura"), "さくらんぼ") >= 2, false);
  assert.equal(scoreText(season("spring"), "さくらんぼ") >= 2, false);
  assert.equal(scoreText(season("summer"), "さくらんぼ") >= 2, false, "広い言葉なので、単独では当たらない");
});

test("月の名前：その月が中心でない季節では、広い言葉（1 点）。10 月だけで、ハロウィン・お月見にならない", () => {
  assert.equal(scoreText(season("halloween"), "October Sky") >= 2, false);
  assert.equal(scoreText(season("tsukimi"), "10月の夜") >= 2, false);
  assert.ok(scoreText(season("halloween"), "10月の魔女") >= 2, "ほかの言葉と重なれば当たる");
  assert.ok(scoreText(season("autumn"), "10月の夜") >= 2);
  assert.equal(scoreText(season("summer"), "9月のうた") >= 2, false);
  assert.ok(scoreText(season("endsummer"), "9月のうた") >= 2);
});

test("rain の活用：rains・rained も当たり、rainbow は当たらない", () => {
  assert.ok(scoreText(season("rainy"), "When It Rains It Pours") >= 2);
  assert.ok(scoreText(season("rainy"), "It Rained All Night") >= 2);
  assert.equal(scoreText(season("rainy"), "Over the Rainbow") >= 2, false);
});

test("連想の言葉：1 つで当たるが、別の季節の確かな言葉があれば、数えない（Tropical・Monster）", () => {
  assert.ok(scoreText(season("summer"), "Tropical Night") >= 2);
  assert.ok(scoreText(season("halloween"), "Monster") >= 2);
  assert.equal(scoreText(season("halloween"), "Winter Monster") >= 2, false);
  assert.ok(scoreText(season("winter"), "Winter Monster") >= 2);
});

test("韓国語の 1 音節の言葉：비（雨）は、비밀・비행기に当たらない。助詞のついた形には当たる", () => {
  assert.equal(scoreText(season("rainy"), "비밀") >= 2, false);
  assert.equal(scoreText(season("rainy"), "비행기") >= 2, false);
  assert.ok(scoreText(season("rainy"), "비가 오는 날") >= 2);
  assert.ok(scoreText(season("rainy"), "장마") >= 2);
});

test("別の意味の並び：傘下・春巻きは、梅雨・春にしない", () => {
  assert.equal(scoreText(season("rainy"), "傘下に入る") >= 2, false);
  assert.equal(scoreText(season("spring"), "春巻きの歌") >= 2, false);
  assert.ok(scoreText(season("rainy"), "傘をさして") >= 2);
});


// 利用者の調整（足した曲・外した曲）
const pinsOf = (...pins: [string, string, "add" | "hide"][]) => {
  const bySeason = new Map<string, Map<string, SeasonPin>>();
  for (const [seasonId, id, mode] of pins) {
    const inner = bySeason.get(seasonId) ?? new Map<string, SeasonPin>();
    inner.set(`id:${id}`, { season: seasonId, mode, track: { id, title: id, artist: "A", album: "" } });
    bySeason.set(seasonId, inner);
  }
  return bySeason;
};

test("おすすめ：外した曲は入れず、足した曲は先頭に並べる", () => {
  const library = [track("1", "Snow Song"), track("2", "冬の朝"), track("3", "ふつうの曲"), track("4", "Winter Rain"), track("5", "Winter Song")];
  const base = seasonalPick(library, at(1, 20), "2026-01-20");
  assert.deepEqual(base?.tracks.map((t) => t.id).sort(), ["1", "2", "4", "5"]);
  // 当たっている曲を外す
  const hidden = seasonalPick(library, at(1, 20), "2026-01-20", pinsOf(["winter", "2", "hide"]));
  assert.deepEqual(hidden?.tracks.map((t) => t.id).sort(), ["1", "4", "5"]);
  assert.equal(hidden?.manual.size, 0);
  // 当たっていない曲を足す。先頭に並び、手で足した曲として分かる
  const added = seasonalPick(library, at(1, 20), "2026-01-20", pinsOf(["winter", "3", "add"]));
  assert.equal(added?.tracks[0].id, "3");
  assert.deepEqual([...(added?.manual ?? [])], ["3"]);
  // 別の季節への調整は、この棚に影響しない
  const other = seasonalPick(library, at(1, 20), "2026-01-20", pinsOf(["summer", "3", "add"], ["summer", "1", "hide"]));
  assert.deepEqual(other?.tracks.map((t) => t.id).sort(), ["1", "2", "4", "5"]);
});

test("おすすめ：足した曲も 3 曲の数に入り、外して足りなくなれば棚を出さない", () => {
  const two = [track("1", "Snow Song"), track("2", "冬の朝"), track("3", "ふつうの曲")];
  assert.equal(seasonalPick(two, at(1, 20), "2026-01-20"), null);
  assert.equal(seasonalPick(two, at(1, 20), "2026-01-20", pinsOf(["winter", "3", "add"]))?.season.id, "winter");
  const three = [...two, track("4", "Winter Rain")];
  assert.equal(seasonalPick(three, at(1, 20), "2026-01-20", pinsOf(["winter", "1", "hide"])), null);
});

// Android 版（SeasonTest.kt）も、同じ例を読んで確かめる
test("Android 版と共通の例で、点数と、日ごとの季節の曲がそろう", () => {
  for (const { title, hits } of cases.score) {
    const actual = Object.fromEntries(SEASONS.map((s) => [s.id, scoreDetail(s, title)] as const)
      .filter(([, r]) => r.points > 0).map(([id, r]) => [id, [r.points, r.rank]]));
    assert.deepEqual(actual, hits, title);
  }
  const tracks = cases.score.map(({ title }, i) => track(`t${i}`, title));
  for (const { day, season, ids } of cases.pick) {
    const got = seasonalPick(tracks, new Date(`${day}T12:00:00`), day);
    assert.deepEqual([got?.season.id, got?.tracks.map((x) => x.id)], [season, ids], day);
  }
});

test("季節の曲に入っているかを、手で足した曲・自動で入る曲・入っていない曲で分ける", () => {
  const song = track("z", "いつもの曲");
  assert.equal(seasonState(new Map(), "christmas", song), "none");
  assert.equal(seasonState(new Map(), "christmas", track("x", "クリスマス・イブ")), "auto");
});
