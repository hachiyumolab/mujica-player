// 季節・行事に合う曲のおすすめ（ホームの棚）。曲名の言葉と、今日の日付から選ぶ。
// 画面から切り離して、テストできるようにしている。
//
// 辞書の考え方：
//   ・言葉は日本語と英語を厚くし、洋楽・K-POP・ラテンなどによく出る言葉は、主な行事に限って、ほかの言語も入れる。
//   ・「確かな言葉」（strong）は、1 つ見つかれば当たりとする。「広い言葉」（weak）は、2 種類以上重なったときだけ当たりとする
//     （「ring」「sweet」のように、ほかの意味でも広く使われる言葉を、単独では拾わないため）。
//     広い言葉は、同じ意味の言葉を `|` でつないで 1 つのまとまりにする（「ベル|bell*」は、どちらが見つかっても 1 点）。
//   ・`*` で終わる英単語は、語尾の変化も拾う（`snow*` は snowy・snowing・snowman に当たる。`rain*` は rainbow にも当たる）。
//   ・skip は、先に取り除く言葉（「海外」の「海」、「夏目」の「夏」のように、季節の意味ではない並び）。
//   ・見るのは曲名だけ（アルバム名は見ない。同じアルバムの曲が、まとめて当たってしまうため）。当たった曲の数が足りなければ、棚は出さない。
//   ・月の名前（1 月・January・睦月など）は、その月を含む季節・行事の確かな言葉になる（SEASON_MONTHS）。
import { trackKey } from "../listening/listeningData";
import type { SeasonPin } from "../listening/seasonPins";
import type { Track } from "./libraryData";

export type SeasonId =
  | "newyear" | "valentine" | "graduation" | "sakura" | "spring" | "rainy" | "junebride" | "tanabata"
  | "summer" | "endsummer" | "tsukimi" | "autumn" | "halloween" | "christmas" | "winter";

type MonthDay = readonly [month: number, day: number];
export type Season = {
  id: SeasonId;
  from: MonthDay; // この日から（その日を含む）
  to: MonthDay; // この日まで（その日を含む）。from より前なら、年をまたぐ
  priority: number; // 同じ日に複数が当てはまるとき、大きいほうを先に試す（細かい行事を、広い季節より先に）
  strong: readonly string[]; // 確かな言葉：1 つで当たり。別の季節の確かな言葉と並んでも、消えない
  vague?: readonly string[]; // あいまいな言葉：1 つで当たり。ただし、別の季節の確かな言葉が同じ曲名にあれば、数えない（雪・海・月夜など）
  weak: readonly string[]; // 広い言葉：2 種類重なったときだけ当たり
  soft?: readonly string[]; // ラブソングの言葉など：1 つで当たり。棚では、確かな言葉の曲より後ろに並ぶ
  softFill?: number; // soft の言葉だけで当たった曲は、確かな言葉の曲がこの数に足りないときだけ、足りない分を足す（本命の曲を、埋もれさせないため）
  skip?: readonly string[];
};

export const SEASONS: readonly Season[] = [
  {
    id: "christmas", from: [12, 1], to: [12, 25], priority: 10,
    strong: ["くりすます", "さんたくろーす", "クリスマス", "聖夜", "聖なる夜", "サンタ", "トナカイ", "ジングル", "ノエル", "xmas", "x'mas", "christmas", "santa*", "noel", "silent night", "jingle*", "reindeer*", "mistletoe", "ヤドリギ",
      "navidad", "weihnacht*", "natale", "크리스마스", "圣诞", "聖誕"],
    weak: ["雪|snow*", "ベル|bell*", "ホワイト|white", "キャンドル|candle*", "ツリー", "プレゼント|present*|gift*", "merry", "holly", "天使|angel*", "星に願い|wish upon"],
  },
  {
    id: "newyear", from: [12, 26], to: [1, 7], priority: 10,
    strong: ["正月", "初詣", "初日の出", "新年", "年明け", "年越し", "大晦日", "除夜", "年の瀬", "迎春", "お年玉", "初夢", "new year*", "auld", "countdown", "año nuevo", "새해", "新年快乐", "新春"],
    weak: ["一年|今年|来年|year*", "出発|始まり|beginning|kickoff", "resolution", "未来|future", "午前0時|midnight|clock"],
  },
  {
    id: "valentine", from: [2, 1], to: [2, 14], priority: 10,
    strong: ["ばれんたいん", "ちょこれーと", "ちょこれいと", "バレンタイン", "チョコ", "カカオ", "義理", "本命", "valentine*", "chocolate*", "cacao", "love letter", "ラブレター", "발렌타인", "情人节", "san valentín"],
    soft: ["恋", "愛", "love*", "ラブ", "キス", "kiss*", "好き", "ダーリン", "darling", "ビター", "bitter", "告白", "confession", "片思い", "片想い", "両思い", "会いたい", "lover*", "crush", "사랑", "amor", "amour", "liebe", "amore"],
    softFill: 10,
    weak: ["甘い|sweet*", "ハート|heart*", "ロマンス|romance|romantic|ロマンティック"],
    skip: ["可愛", "愛知", "愛媛", "愛称", "愛犬", "愛車", "愛用", "慈愛"],
  },
  {
    id: "graduation", from: [2, 20], to: [3, 31], priority: 9,
    strong: ["卒業", "送別", "卒園", "graduat*", "졸업", "毕业", "畢業", "diploma"],
    weak: ["旅立ち", "制服", "校舎", "さよなら|goodbye|farewell|別れ", "桜の木", "仰げば", "教室|classroom", "学校|school*", "友", "ありがとう|thank you", "最後の日|last day"],
  },
  {
    id: "sakura", from: [3, 15], to: [4, 20], priority: 9,
    strong: ["桜", "さくら", "サクラ", "sakura", "cherry blossom*", "花見", "夜桜", "桜吹雪", "花吹雪", "벚꽃", "樱花", "櫻花", "hanami"],
    weak: ["花びら|はなびら|petal*", "blossom*|bloom*", "春風|春一番", "入学|新生活", "出会い", "舞う", "満開", "咲く|咲いた", "花|flower*"],
    skip: ["桜木", "さくらんぼ"],
  },
  {
    id: "spring", from: [3, 1], to: [5, 31], priority: 5,
    strong: ["春", "spring", "スノードロップ", "snowdrop", "春風", "春一番", "菜の花", "つぼみ", "蕾", "芽吹", "うららか", "봄", "primavera", "printemps", "frühling", "春天", "春日和"],
    weak: ["桜|さくら|サクラ|blossom*", "bloom*|flower*|花", "新緑|若葉|green", "陽だまり", "そよ風|breeze", "ピクニック|picnic", "チューリップ|tulip*", "蝶|butterfly", "新しい", "出会い", "旅立ち", "入学"],
    skip: ["春日", "春樹", "春奈", "春香", "春菜", "青春", "春雨", "桜木", "さくらんぼ", "春巻"],
  },
  {
    id: "rainy", from: [5, 25], to: [7, 20], priority: 7,
    strong: ["あじさい", "梅雨", "紫陽花", "雨", "雨音", "雨上がり", "傘", "rain", "rains", "rained", "rainy", "raining", "raindrop*", "rainfall", "drizzle", "umbrella*", "monsoon", "puddle*", "水たまり", "雫", "しずく",
      "비가", "비를", "비는", "비의", "비도", "비에", "장마", "우산", "雨天", "lluvia", "pluie", "regen", "pioggia", "chuva"],
    weak: ["虹|rainbow", "雲|cloud*", "雷|thunder*|storm*", "濡れ|ぬれ|wet", "水|water", "レイン"],
    skip: ["雨宮", "雨森", "雨瀬", "傘下"],
  },
  {
    id: "junebride", from: [6, 1], to: [6, 30], priority: 6,
    strong: ["ジューンブライド", "june bride", "wedding*", "bride*", "ウェディング", "ウエディング", "花嫁", "結婚式", "プロポーズ", "propose*", "marry*", "married", "결혼", "婚礼", "婚禮", "boda", "mariage", "hochzeit", "matrimonio", "casamento"],
    weak: ["結婚", "指輪|ring", "誓い|vow*", "永遠|forever|eternal", "ブーケ|bouquet", "ホワイト|white", "ドレス|dress", "i do"],
  },
  {
    id: "tanabata", from: [7, 1], to: [7, 7], priority: 10,
    strong: ["七夕", "天の川", "織姫", "彦星", "短冊", "milky way", "七夕さま", "칠석", "七夕节", "altair", "vega", "流れ星", "shooting star*", "星屑", "stardust", "星空", "starry", "銀河", "galaxy", "星座", "constellation*", "星に願い", "wish upon a star"],
    weak: ["夜空|night sky|sky", "願い事|wish*", "星|star*", "宇宙|cosmos|universe"],
  },
  {
    id: "summer", from: [6, 25], to: [9, 5], priority: 5,
    strong: ["はなび", "夏", "真夏", "マリンスノー", "marine snow", "夏休み", "サマー", "ビーチ", "砂浜", "花火", "浴衣", "向日葵", "ひまわり", "入道雲", "かき氷", "麦わら", "水着", "プール", "常夏",
      "summer*", "beach*", "seaside", "seashore", "firework*", "sunflower*", "bikini", "swimsuit", "summertime", "여름", "바다", "夏天", "夏日", "海边", "verano", "playa", "été", "plage", "sommer", "strand", "estate", "spiaggia", "verão", "praia"],
    vague: ["island*", "tropical", "トロピカル", "南国", "海", "sea", "ocean*"],
    weak: ["さくらんぼ|桜桃", "太陽|sun|sunshine|sunny", "祭|festival*", "アイス|ice cream", "ラムネ|soda", "潮|tide", "島", "青空|blue sky", "渚|海岸", "ハワイ|hawaii*", "マリン|marine", "サーフ|surf*", "パラソル", "バカンス|vacation|holiday*", "波|wave*", "暑|heat|hot|熱", "汗|sweat", "蝉|cicada*", "スイカ|watermelon", "ビール|beer", "夕立"],
    skip: ["はなびら", "海外", "夏目", "夏樹", "海賊王", "海月", "海老", "海苔", "海馬", "夏川"],
  },
  {
    id: "endsummer", from: [8, 10], to: [9, 10], priority: 8,
    strong: ["夏の終わり", "終わらない夏", "夏の日", "夏が終わ", "残暑", "お盆", "盆踊り", "帰省", "end of summer", "summer's end", "last summer", "late summer", "bye bye summer", "さよなら夏", "夏の思い出"],
    weak: ["蛍|ほたる|firefl*", "故郷|ふるさと|hometown", "夕暮れ|dusk|sunset*", "線香", "花火|fireworks", "ひぐらし", "蝉|cicada*", "夏|summer*", "最後の|終わり|end*", "思い出|memories"],
  },
  {
    id: "tsukimi", from: [9, 5], to: [10, 10], priority: 9,
    strong: ["月見", "十五夜", "中秋", "満月", "full moon", "harvest moon", "moon viewing", "추석", "中秋节", "中秋節", "luna llena", "pleine lune", "vollmond"],
    vague: ["月夜", "月影", "月下", "月光", "三日月", "moonlight", "moonlit", "crescent moon"],
    weak: ["月の光|月明かり|月が|月と|moon*|luna|달", "兎|うさぎ|bunny|rabbit*", "団子|すすき"],
  },
  {
    id: "autumn", from: [9, 1], to: [11, 30], priority: 5,
    strong: ["秋", "秋桜", "紅葉", "もみじ", "落ち葉", "枯葉", "コスモス", "金木犀", "彼岸花", "銀杏", "木枯らし", "autumn*", "harvest*", "fall foliage", "autumn leaves", "falling leaves", "가을", "단풍", "秋天", "otoño", "automne", "herbst", "autunno", "outono"],
    weak: ["夕焼け|夕暮れ|黄昏|twilight|dusk|sunset*|茜", "読書|食欲", "栗|chestnut*|マロン", "柿", "芋", "leaves|leaf", "寂しさ|lonely", "涼|cool", "セーター|sweater", "コート|coat"],
    skip: ["秋葉", "秋元", "秋田", "秋月", "秋山"],
  },
  {
    id: "halloween", from: [10, 1], to: [10, 31], priority: 10,
    strong: ["ぱんぷきん", "はろうぃん", "はろうぃーん", "おばけ", "ぞんび", "ごーすと", "がいこつ", "ハロウィン", "ハロウィーン", "かぼちゃ", "カボチャ", "パンプキン", "お化け", "ゴースト", "魔女", "ゾンビ", "ヴァンパイア", "ドラキュラ", "仮装", "幽霊", "骸骨", "妖怪", "ホラー",
      "halloween", "pumpkin*", "ghost*", "ghoul*", "witch*", "zombie*", "vampire*", "dracula", "trick or treat", "spooky", "werewolf", "할로윈", "万圣节", "萬聖節", "calabaza", "fantasma", "citrouille", "kürbis", "zucca", "abóbora"],
    vague: ["monster*", "skull*", "skeleton*", "coffin", "graveyard", "haunt*"],
    weak: ["悪魔|devil*|demon*", "魔法|magic*|spell*", "呪|curse*", "悪夢|nightmare*", "闇|dark*", "影|shadow*", "ファントム|phantom*", "ホラー|horror|恐怖|fear*|scary", "creep*", "蝙蝠|bat", "血|blood*", "墓|grave*", "wicked|evil*", "仮面|マスク|mask*"],
  },
  {
    id: "winter", from: [12, 1], to: [2, 28], priority: 4,
    strong: ["冬", "吹雪", "こたつ", "北風", "ウィンター", "雪景色", "winter*", "frozen", "frost*", "blizzard", "icicle*", "snowflake*", "snowfall", "겨울", "눈꽃", "冬天", "雪花", "invierno", "nieve", "hiver", "neige", "schnee", "inverno", "neve", "зима", "снег"],
    vague: ["雪", "白銀", "霜", "スノー", "氷", "snow*"],
    weak: ["寒|冷|cold", "白い|white", "息|breath", "マフラー|scarf", "手袋|mitten*|glove*", "ストーブ|heater|暖炉|fireplace", "鍋", "みかん", "温|warm*|ぬくもり", "hibernat*|freez*", "北極|polar", "オーロラ|aurora", "ice*|icy"],
    skip: ["冬馬", "雪乃", "雪菜", "雪村", "雪平", "マリンスノー", "marine snow", "スノードロップ", "snowdrop", "スノーボード", "snowboard"],
  },
];

// ---- 日付の判定 ----

const inRange = (day: number, from: number, to: number) => (from <= to ? day >= from && day <= to : day >= from || day <= to);
const dayOfYear = ([m, d]: MonthDay) => m * 100 + d; // 月日を、大小の比べられる数にする

/** 今日が、この季節・行事の期間に入っているか（年をまたぐ期間も扱う） */
export function isInSeason(season: Season, now: Date): boolean {
  return inRange(dayOfYear([now.getMonth() + 1, now.getDate()]), dayOfYear(season.from), dayOfYear(season.to));
}

/** 今日の期間に入っている季節・行事。細かい行事（priority が大きい）から先に並べる */
export function activeSeasons(now: Date): Season[] {
  return SEASONS.filter((s) => isInSeason(s, now)).sort((a, b) => b.priority - a.priority);
}

// ---- 月の名前 ----

// 季節・行事ごとの、その月が中心になる月。その月の名前（1 月・January・睦月 など）が曲名にあれば、確かな言葉として当たる
const SEASON_MONTHS: Record<SeasonId, readonly number[]> = {
  christmas: [12], newyear: [12, 1], valentine: [2], graduation: [3], sakura: [3, 4], spring: [3, 4, 5],
  rainy: [6], junebride: [6], tanabata: [7], summer: [7, 8], endsummer: [8, 9],
  tsukimi: [], autumn: [9, 10, 11], halloween: [], winter: [12, 1, 2],
};
// 期間には入るが、その月が中心ではない月。月の名前は、広い言葉（1 点）として数える（「10 月」だけで、お月見やハロウィンにしない）
const SEASON_WEAK_MONTHS: Partial<Record<SeasonId, readonly number[]>> = {
  tsukimi: [9, 10], halloween: [10], summer: [6, 9], rainy: [7],
};
const MONTH_NAMES: readonly (readonly string[])[] = [
  // 1 月から 12 月まで：数字・漢数字・昔の呼び名・韓国語・英語。
  // 英語の March と May は、「行進」「かもしれない」の意味で広く使われるので入れない
  ["1月", "一月", "睦月", "1월", "january"],
  ["2月", "二月", "如月", "2월", "february"],
  ["3月", "三月", "弥生", "3월"],
  ["4月", "四月", "卯月", "4월", "april"],
  ["5月", "五月", "皐月", "5월"],
  ["6月", "六月", "水無月", "6월", "june"],
  ["7月", "七月", "文月", "7월", "july"],
  ["8月", "八月", "葉月", "8월", "august"],
  ["9月", "九月", "長月", "9월", "september"],
  ["10月", "十月", "神無月", "10월", "october"],
  ["11月", "十一月", "霜月", "11월", "november"],
  ["12月", "十二月", "師走", "12월", "december"],
];
const monthWordsCache = new Map<SeasonId, string[]>();
function monthWordsOf(season: Season): string[] {
  let words = monthWordsCache.get(season.id);
  if (!words) {
    words = SEASON_MONTHS[season.id].flatMap((month) => MONTH_NAMES[month - 1]);
    monthWordsCache.set(season.id, words);
  }
  return words;
}

const weakMonthGroupsCache = new Map<SeasonId, string[]>();
function weakMonthGroupsOf(season: Season): string[] {
  let groups = weakMonthGroupsCache.get(season.id);
  if (!groups) {
    groups = (SEASON_WEAK_MONTHS[season.id] ?? []).map((month) => MONTH_NAMES[month - 1].join("|"));
    weakMonthGroupsCache.set(season.id, groups);
  }
  return groups;
}

// ---- 言葉の判定 ----

// 比べるための正規化：全角・半角をそろえ、小文字にし、アクセント記号を外す（Noël → noel）
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LATIN = /^[\p{Script=Latin}\p{N} '’-]+\*?$/u;
const matcherCache = new Map<string, (text: string) => boolean>();

// 1 つの言葉が、正規化した文に含まれるかを調べる関数。ラテン文字の言葉は、単語の区切りで比べる（`*` は語尾の変化を許す）。
// 日本語・韓国語・中国語などの言葉は、文字の並びがそのまま含まれるかで比べる
function matcherOf(word: string): (text: string) => boolean {
  const cached = matcherCache.get(word);
  if (cached) return cached;
  const base = normalizeText(word);
  let test: (text: string) => boolean;
  if (LATIN.test(base)) {
    const stem = base.endsWith("*");
    const body = escape(stem ? base.slice(0, -1) : base).replace(/ /g, "[ '’-]+");
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}${stem ? "[\\p{L}]*" : ""}(?![\\p{L}\\p{N}])`, "u");
    test = (text) => re.test(text);
  } else {
    test = (text) => text.includes(base);
  }
  matcherCache.set(word, test);
  return test;
}

// 当たった言葉 1 つ。concept は「同じ意味のまとまり」の名前（広い言葉は、| でつないだ全体。確かな言葉は、その言葉）、
// shown は、実際に文に含まれていた言葉（入れ子の判定に使う）
// 当たった言葉 1 つ。concept は「同じ意味のまとまり」の名前（広い言葉は、| でつないだ全体。ほかは、その言葉）、
// shown は、実際に文に含まれていた言葉（入れ子の判定に使う）、kind は、どの段の言葉か
type HitKind = "strong" | "vague" | "weak" | "soft";
type Hit = { concept: string; shown: string; points: number; kind: HitKind };

// どの段の言葉まで調べるか：strong＝確かな言葉だけ、vague＝確かな言葉とあいまいな言葉、all＝すべて
type Level = "strong" | "vague" | "all";

function hitsOf(season: Season, text: string, level: Level = "all"): Hit[] {
  let clean = normalizeText(text);
  for (const word of season.skip ?? []) clean = clean.split(normalizeText(word)).join(" ");
  const hits: Hit[] = [];
  const addWords = (words: readonly string[], kind: HitKind) => {
    for (const word of words) if (matcherOf(word)(clean)) hits.push({ concept: word, shown: normalizeText(word).replace("*", ""), points: 2, kind });
  };
  addWords([...season.strong, ...monthWordsOf(season)], "strong");
  if (level !== "strong") addWords(season.vague ?? [], "vague");
  if (level === "all") {
    addWords(season.soft ?? [], "soft");
    for (const group of [...season.weak, ...weakMonthGroupsOf(season)]) {
      const found = group.split("|").find((variant) => matcherOf(variant)(clean));
      if (found) hits.push({ concept: group, shown: normalizeText(found).replace("*", ""), points: 1, kind: "weak" });
    }
  }
  return hits;
}

// 近い季節（夏と夏の終わり、冬とクリスマス、など）の組。同じ組の中では、お互いの言葉を消さない
const GROUP_OF: Record<string, string> = { endsummer: "summer", christmas: "winter", newyear: "winter", sakura: "spring", graduation: "spring", tsukimi: "autumn" };
const groupOf = (season: Season) => GROUP_OF[season.id] ?? season.id;

// ほかの組の季節で、確かな言葉・あいまいな言葉として当たったもの
function rivalHits(season: Season, text: string): Hit[] {
  return SEASONS.filter((other) => groupOf(other) !== groupOf(season)).flatMap((other) => hitsOf(other, text, "vague"));
}

// 点数にする：同じまとまりは 1 回だけ。ある言葉が、より長い当たった言葉の一部なら、数えない（複合語を優先する）。
// 「より長い言葉」は、同じ季節で当たったものと、ほかの組の季節で当たったもの（rivals）。例：「魔」と「魔法」、冬の「スノー」と夏の「マリンスノー」
// rank は、並べる順。ラブソングの言葉だけで当たった曲は 1（確かな言葉の曲より後ろ）、それ以外は 0
function pointsOf(hits: Hit[], rivals: string[] = []): { points: number; rank: number } {
  const unique = new Map<string, Hit>();
  for (const hit of hits) if (!unique.has(hit.concept) || unique.get(hit.concept)!.points < hit.points) unique.set(hit.concept, hit);
  const all = [...unique.values()];
  const inLonger = (word: string, longer: string) => longer.length > word.length && longer.includes(word);
  const kept = all.filter((hit) => !all.some((other) => other !== hit && inLonger(hit.shown, other.shown)) && !rivals.some((rival) => inLonger(hit.shown, rival)));
  return { points: kept.reduce((sum, hit) => sum + hit.points, 0), rank: kept.length > 0 && kept.every((hit) => hit.kind === "soft") ? 1 : 0 };
}

/**
 * 文が、この季節の辞書でどれだけ当たるか。確かな言葉は 1 つで 2 点、広い言葉は、同じ意味のまとまりごとに 1 点。
 * 曲名に、別の季節の言葉もあるときの決まり（言葉の段）：
 *   ・確かな言葉は、いつも数える
 *   ・あいまいな言葉は、別の季節の確かな言葉があれば、数えない（「桜花ニ月夜」は、桜だけ。「真夏の雪」は、夏だけ）
 *   ・広い言葉・ラブソングの言葉は、別の季節の確かな言葉かあいまいな言葉があれば、数えない（「雪に咲く花」は、冬だけ）
 */
export function scoreDetail(season: Season, text: string): { points: number; rank: number } {
  let hits = hitsOf(season, text);
  if (hits.length === 0) return { points: 0, rank: 0 };
  const rivals = rivalHits(season, text);
  if (rivals.length > 0) {
    const strongRival = rivals.some((hit) => hit.kind === "strong");
    hits = hits.filter((hit) => hit.kind === "strong" || (hit.kind === "vague" && !strongRival));
  }
  return pointsOf(hits, rivals.map((hit) => hit.shown));
}

export function scoreText(season: Season, text: string): number {
  return scoreDetail(season, text).points;
}

export const MATCH_SCORE = 2; // この点数以上で、当たりとする（確かな言葉が 1 つ、または、広い言葉が 2 種類）
export const SEASON_MIN_TRACKS = 3; // 当たった曲がこの数に届かなければ、棚を出さない
export const SEASON_MAX_TRACKS = 40; // 棚に並べる曲の最大数

/** 曲の点数。曲名だけを見る（アルバム名は見ない。同じアルバムの曲が、まとめて当たってしまうため） */
export function scoreTrack(season: Season, track: Pick<Track, "title">): number {
  return scoreText(season, track.title);
}

// 日付から、いつも同じ数を作る（同じ日は同じ並び）
function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// manual は、利用者が手で足した曲の ID（棚から外すとき、「足した」を取り消すか、「外した」を記録するかを分ける）
export type SeasonPick = { season: Season; tracks: Track[]; manual: Set<string> };

// 季節ごとの、利用者の調整（季節の ID → 曲のキー → 印）
export type SeasonPins = ReadonlyMap<string, ReadonlyMap<string, SeasonPin>>;

/**
 * 今日に合う曲。今日の期間に入っている季節・行事を、細かいほうから順に試し、当たった曲が SEASON_MIN_TRACKS 曲以上ある最初のものを返す。
 * 曲は、当たりの強い順に並べ、同じ点数のなかでは、日付ごとに並びを入れ替える。どれも当てはまらなければ null。
 * 利用者の調整（pins）を重ねる。手で足した曲は先頭に並べ、棚から外した曲は、当たっていても入れない
 */
export function seasonalPick(tracks: Track[], now: Date, day: string, pins?: SeasonPins): SeasonPick | null {
  for (const season of activeSeasons(now)) {
    const mine = pins?.get(season.id);
    const modeOf = (track: Track) => mine?.get(trackKey(track))?.mode;
    const added = tracks.filter((track) => modeOf(track) === "add");
    const hits = tracks
      .filter((track) => modeOf(track) === undefined)
      .map((track) => ({ track, ...scoreDetail(season, track.title) }))
      .filter((x) => x.points >= MATCH_SCORE);
    if (hits.length + added.length < SEASON_MIN_TRACKS) continue;
    // 確かな言葉の曲を先に、ラブソングの言葉だけの曲を後ろに。同じ段のなかでは、点数順、そのなかで日替わりの並び
    hits.sort((a, b) => a.rank - b.rank || b.points - a.points || hashOf(`${day}\u0000${a.track.id}`) - hashOf(`${day}\u0000${b.track.id}`));
    // ラブソングの言葉だけで当たった曲は、本命の曲が softFill 曲に足りないときだけ、足りない分を足す
    const main = [...added.map((track) => ({ track })), ...hits.filter((x) => x.rank === 0)];
    const soft = hits.filter((x) => x.rank === 1).slice(0, Math.max(0, (season.softFill ?? SEASON_MAX_TRACKS) - main.length));
    return {
      season,
      tracks: [...main, ...soft].slice(0, SEASON_MAX_TRACKS).map((x) => x.track),
      manual: new Set(added.map((track) => track.id)),
    };
  }
  return null;
}
