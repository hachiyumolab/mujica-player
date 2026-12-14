// 季節・行事に合う曲のおすすめ（ホームの棚）。曲名・アルバム名の言葉と、今日の日付から選ぶ。
// 画面から切り離して、テストできるようにしている。
//
// 辞書の考え方：
//   ・言葉は日本語と英語を厚くし、洋楽・K-POP・ラテンなどによく出る言葉は、主な行事に限って、ほかの言語も入れる。
//   ・「確かな言葉」（strong）は、1 つ見つかれば当たりとする。「広い言葉」（weak）は、2 種類以上重なったときだけ当たりとする
//     （「ring」「sweet」のように、ほかの意味でも広く使われる言葉を、単独では拾わないため）。
//   ・`*` で終わる英単語は、語尾の変化も拾う（`snow*` は snowy・snowing・snowman に当たる。`rain*` は rainbow にも当たる）。
//   ・skip は、先に取り除く言葉（「海外」の「海」、「夏目」の「夏」のように、季節の意味ではない並び）。
//   ・曲名とアルバム名の両方を見る。当たった曲の数が足りなければ、棚は出さない。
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
  strong: readonly string[];
  weak: readonly string[];
  skip?: readonly string[];
};

export const SEASONS: readonly Season[] = [
  {
    id: "christmas", from: [12, 1], to: [12, 25], priority: 10,
    strong: ["クリスマス", "聖夜", "聖なる夜", "サンタ", "トナカイ", "ジングル", "ノエル", "xmas", "x'mas", "christmas", "santa*", "noel", "silent night", "jingle*", "reindeer*", "mistletoe", "ヤドリギ",
      "navidad", "weihnacht*", "natale", "크리스마스", "圣诞", "聖誕"],
    weak: ["雪", "ベル", "bell*", "snowman", "ホワイト", "candle*", "キャンドル", "ツリー", "present*", "プレゼント", "merry", "holly", "angel*", "天使", "星に願い", "wish upon"],
  },
  {
    id: "newyear", from: [12, 26], to: [1, 7], priority: 10,
    strong: ["正月", "初詣", "初日の出", "新年", "年明け", "年越し", "大晦日", "除夜", "年の瀬", "迎春", "お年玉", "初夢", "new year*", "auld", "countdown", "año nuevo", "새해", "新年快乐", "新春"],
    weak: ["一年", "今年", "来年", "year*", "kickoff", "出発", "始まり", "beginning", "resolution", "未来", "future", "clock", "midnight", "午前0時"],
  },
  {
    id: "valentine", from: [2, 1], to: [2, 14], priority: 10,
    strong: ["バレンタイン", "チョコ", "カカオ", "義理", "本命", "valentine*", "chocolate*", "cacao", "love letter", "ラブレター", "발렌타인", "情人节", "san valentín"],
    weak: ["sweet*", "ハート", "heart*", "告白", "confession", "bitter", "ビター", "kiss*", "キス", "darling", "ダーリン", "恋", "crush"],
  },
  {
    id: "graduation", from: [2, 20], to: [3, 31], priority: 9,
    strong: ["卒業", "送別", "卒園", "graduat*", "졸업", "毕业", "畢業", "diploma"],
    weak: ["旅立ち", "制服", "校舎", "さよなら", "別れ", "farewell", "goodbye", "桜の木", "仰げば", "教室", "classroom", "school*", "学校", "友", "ありがとう", "thank you", "最後の日", "last day"],
  },
  {
    id: "sakura", from: [3, 15], to: [4, 20], priority: 9,
    strong: ["桜", "さくら", "サクラ", "sakura", "cherry blossom*", "花見", "夜桜", "桜吹雪", "花吹雪", "벚꽃", "樱花", "櫻花", "hanami"],
    weak: ["花びら", "petal*", "blossom*", "春風", "春一番", "入学", "新生活", "出会い", "舞う", "満開", "咲く", "咲いた", "bloom*", "flower*", "花"],
  },
  {
    id: "spring", from: [3, 1], to: [5, 31], priority: 5,
    strong: ["春", "spring", "春風", "春一番", "菜の花", "つぼみ", "蕾", "芽吹", "うららか", "봄", "primavera", "printemps", "frühling", "春天", "春日和"],
    weak: ["桜", "さくら", "blossom*", "bloom*", "flower*", "花", "新緑", "若葉", "陽だまり", "そよ風", "breeze", "ピクニック", "picnic", "tulip*", "チューリップ", "butterfly", "蝶", "新しい", "出会い", "旅立ち", "入学", "green"],
    skip: ["春日", "春樹"],
  },
  {
    id: "rainy", from: [5, 25], to: [7, 20], priority: 7,
    strong: ["梅雨", "あじさい", "紫陽花", "雨", "雨音", "雨上がり", "傘", "レイン", "rain", "rainy", "raining", "raindrop*", "rainfall", "drizzle", "umbrella*", "monsoon", "puddle*", "水たまり", "雫", "しずく",
      "비", "雨天", "lluvia", "pluie", "regen", "pioggia", "chuva"],
    weak: ["虹", "rainbow", "雲", "cloud*", "雷", "thunder*", "storm*", "傘", "wet", "濡れ", "ぬれ", "水", "water", "长雨"],
  },
  {
    id: "junebride", from: [6, 1], to: [6, 30], priority: 6,
    strong: ["ジューンブライド", "june bride", "wedding*", "bride*", "ウェディング", "ウエディング", "花嫁", "結婚式", "プロポーズ", "propose*", "marry*", "married", "결혼", "婚礼", "婚禮", "boda", "mariage", "hochzeit", "matrimonio", "casamento"],
    weak: ["結婚", "指輪", "ring", "誓い", "vow*", "永遠", "forever", "eternal", "永遠の", "bouquet", "ブーケ", "white", "ドレス", "dress", "愛を誓", "i do"],
  },
  {
    id: "tanabata", from: [7, 1], to: [7, 7], priority: 10,
    strong: ["七夕", "天の川", "織姫", "彦星", "短冊", "milky way", "七夕さま", "칠석", "七夕节", "altair", "vega"],
    weak: ["星空", "流れ星", "shooting star*", "銀河", "galaxy", "星屑", "stardust", "星に願い", "wish upon", "星座", "constellation*", "星", "star*", "願い事", "wish*", "sky", "夜空", "night sky", "cosmos", "宇宙", "universe"],
  },
  {
    id: "summer", from: [6, 25], to: [9, 5], priority: 5,
    strong: ["夏", "真夏", "夏休み", "サマー", "海", "ビーチ", "砂浜", "花火", "浴衣", "向日葵", "ひまわり", "入道雲", "かき氷", "麦わら", "水着", "プール", "トロピカル", "南国", "常夏",
      "summer*", "beach*", "sea", "ocean*", "seaside", "seashore", "fireworks", "sunflower*", "tropical", "bikini", "swimsuit", "paradise", "island*", "summertime", "여름", "바다", "夏天", "夏日", "海边", "verano", "playa", "été", "plage", "sommer", "strand", "estate", "spiaggia", "verão", "praia"],
    weak: ["太陽", "sun", "sunshine", "sunny", "祭", "festival*", "アイス", "ice cream", "ラムネ", "soda", "潮", "tide", "島", "青空", "blue sky", "渚", "海岸", "ハワイ", "hawaii*", "マリン", "marine", "surf*", "サーフ", "パラソル", "vacation", "holiday*", "バカンス", "波", "wave*", "heat", "熱", "hot", "sweat", "汗", "蝉", "cicada*", "スイカ", "watermelon", "ビール", "beer", "夕立", "sandals"],
    skip: ["海外", "夏目", "夏樹", "海賊王"],
  },
  {
    id: "endsummer", from: [8, 10], to: [9, 10], priority: 8,
    strong: ["夏の終わり", "終わらない夏", "夏の日", "夏が終わ", "残暑", "お盆", "盆踊り", "帰省", "end of summer", "summer's end", "last summer", "late summer", "bye bye summer", "さよなら夏", "夏の思い出"],
    weak: ["蛍", "ほたる", "firefl*", "故郷", "ふるさと", "hometown", "夕暮れ", "dusk", "sunset*", "線香", "花火", "fireworks", "ひぐらし", "蝉", "cicada*", "夏", "summer*", "最後の", "終わり", "end*", "memories", "思い出"],
  },
  {
    id: "tsukimi", from: [9, 5], to: [10, 10], priority: 9,
    strong: ["月見", "十五夜", "中秋", "満月", "full moon", "harvest moon", "moon viewing", "추석", "中秋节", "中秋節", "luna llena", "pleine lune", "vollmond"],
    weak: ["moon*", "月夜", "三日月", "月光", "月影", "月下", "月の", "月が", "月と", "luna", "兎", "うさぎ", "bunny", "rabbit*", "団子", "すすき", "lunar", "crescent", "달", "月亮", "月"],
  },
  {
    id: "autumn", from: [9, 1], to: [11, 30], priority: 5,
    strong: ["秋", "紅葉", "もみじ", "落ち葉", "枯葉", "コスモス", "金木犀", "彼岸花", "銀杏", "木枯らし", "autumn*", "harvest*", "fall foliage", "autumn leaves", "falling leaves", "가을", "단풍", "秋天", "otoño", "automne", "herbst", "autunno", "outono"],
    weak: ["夕焼け", "夕暮れ", "黄昏", "twilight", "dusk", "茜", "sunset*", "読書", "食欲", "栗", "柿", "芋", "月", "moon*", "leaves", "leaf", "風", "wind*", "寂しさ", "lonely", "cool", "涼", "マロン", "chestnut*", "sweater", "セーター", "コート", "coat"],
    skip: ["秋葉", "秋元", "秋田"],
  },
  {
    id: "halloween", from: [10, 1], to: [10, 31], priority: 10,
    strong: ["ハロウィン", "ハロウィーン", "かぼちゃ", "カボチャ", "パンプキン", "お化け", "ゴースト", "魔女", "ゾンビ", "ヴァンパイア", "ドラキュラ", "仮装", "幽霊", "骸骨", "妖怪", "ホラー",
      "halloween", "pumpkin*", "ghost*", "ghoul*", "witch*", "zombie*", "vampire*", "dracula", "trick or treat", "haunt*", "spooky", "skeleton*", "skull*", "monster*", "werewolf", "coffin", "graveyard", "할로윈", "万圣节", "萬聖節", "calabaza", "fantasma", "citrouille", "kürbis", "zucca", "abóbora"],
    weak: ["悪魔", "devil*", "demon*", "魔", "魔法", "magic*", "spell*", "呪", "curse*", "nightmare*", "悪夢", "闇", "dark*", "shadow*", "影", "phantom*", "ファントム", "horror", "fear*", "恐怖", "scary", "creep*", "bat", "蝙蝠", "blood*", "血", "grave*", "墓", "cursed", "wicked", "evil*", "monster", "マスク", "mask*", "仮面"],
  },
  {
    id: "winter", from: [12, 1], to: [2, 28], priority: 4,
    strong: ["冬", "雪", "吹雪", "白銀", "霜", "こたつ", "北風", "スノー", "ウィンター", "氷", "雪景色", "snow*", "winter*", "frozen", "frost*", "blizzard", "icicle*", "snowflake*", "snowfall", "겨울", "눈꽃", "冬天", "雪花", "invierno", "nieve", "hiver", "neige", "schnee", "inverno", "neve", "зима", "снег"],
    weak: ["ice*", "icy", "cold", "寒", "冷", "白い", "white", "息", "breath", "マフラー", "scarf", "手袋", "mitten*", "glove*", "ストーブ", "heater", "鍋", "みかん", "温", "warm*", "ぬくもり", "fireplace", "暖炉", "hibernat*", "freez*", "polar", "北極", "aurora", "オーロラ"],
    skip: ["冬馬", "雪乃", "雪菜"],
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

// ---- 言葉の判定 ----

// 比べるための正規化：全角・半角をそろえ、小文字にし、アクセント記号を外す（Noël → noel）
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC");
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LATIN = /^[\p{Script=Latin}\p{N} '’-]+\*?$/u;
const matcherCache = new Map<string, (text: string) => boolean>();

// 1 つの言葉が、正規化した文に含まれるかを調べる関数。ラテン文字の言葉は、単語の区切りで比べる（`*` は語尾の変化を許す）。
// 日本語・韓国語・中国語などの言葉は、文字の並びがそのまま含まれるかで比べる（数字は、前に数字が続かないこと）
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

/** 文が、この季節の辞書でどれだけ当たるか。確かな言葉は 1 つで 2 点、広い言葉は 1 種類で 1 点（同じ言葉は、何度出ても 1 回） */
export function scoreText(season: Season, text: string): number {
  let clean = normalizeText(text);
  for (const word of season.skip ?? []) clean = clean.split(normalizeText(word)).join(" ");
  let score = 0;
  for (const word of season.strong) if (matcherOf(word)(clean)) score += 2;
  for (const word of season.weak) if (matcherOf(word)(clean)) score += 1;
  return score;
}

export const MATCH_SCORE = 2; // この点数以上で、当たりとする（確かな言葉が 1 つ、または、広い言葉が 2 種類）
export const SEASON_MIN_TRACKS = 3; // 当たった曲がこの数に届かなければ、棚を出さない
export const SEASON_MAX_TRACKS = 40; // 棚に並べる曲の最大数

/** 曲の点数：曲名の点数と、アルバム名の点数を足す（アルバム名の確かな言葉は、その中の全曲に効く。広い言葉は 1 種類だけでは足りない） */
export function scoreTrack(season: Season, track: Pick<Track, "title" | "album">): number {
  return scoreText(season, track.title) + scoreText(season, track.album);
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

export type SeasonPick = { season: Season; tracks: Track[] };

/**
 * 今日に合う曲。今日の期間に入っている季節・行事を、細かいほうから順に試し、当たった曲が SEASON_MIN_TRACKS 曲以上ある最初のものを返す。
 * 曲は、当たりの強い順に並べ、同じ点数のなかでは、日付ごとに並びを入れ替える。どれも当てはまらなければ null
 */
export function seasonalPick(tracks: Track[], now: Date, day: string): SeasonPick | null {
  for (const season of activeSeasons(now)) {
    const hits = tracks
      .map((track) => ({ track, score: scoreTrack(season, track) }))
      .filter((x) => x.score >= MATCH_SCORE);
    if (hits.length < SEASON_MIN_TRACKS) continue;
    hits.sort((a, b) => b.score - a.score || hashOf(`${day}\u0000${a.track.id}`) - hashOf(`${day}\u0000${b.track.id}`));
    return { season, tracks: hits.slice(0, SEASON_MAX_TRACKS).map((x) => x.track) };
  }
  return null;
}
