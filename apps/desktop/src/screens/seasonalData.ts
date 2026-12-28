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
//   ・ここで見るのは曲名だけ（アルバム名は見ない。同じアルバムの曲が、まとめて当たってしまうため）。当たった曲の数が足りなければ、棚は出さない。
//   ・歌詞で入る季節は、サーバーが決めて曲の一覧に付ける（lyricSeasons。server/src/seasons.rs）。
//   ・月の名前（1 月・January・睦月など）は、その月を含む季節・行事の確かな言葉になる（months）。
//
// 言葉の一覧は seasonDictionary/seasons.json にある。Android 版も同じファイルを読む。
import dictionary from "./seasonDictionary/seasons.json";
import { trackKey } from "../listening/listeningData";
import type { SeasonPin } from "../listening/seasonPins";
import { hashOf } from "./genreStyle";
import type { Track } from "./libraryData";

export type SeasonId =
  | "valentine" | "spring" | "rainy" | "tanabata"
  | "summer" | "endsummer" | "autumn" | "halloween" | "christmas" | "winter";

type MonthDay = readonly [month: number, day: number];
export type Season = {
  id: SeasonId;
  headings: readonly string[]; // 日替わりの見出し（日本語）。折り返してよい所に、幅の無い空白（\u200b）を入れる
  from: MonthDay; // この日から（その日を含む）
  to: MonthDay; // この日まで（その日を含む）。from より前なら、年をまたぐ
  priority: number; // 同じ日に複数が当てはまるとき、大きいほうを先に試す（細かい行事を、広い季節より先に）
  strong: readonly string[]; // 確かな言葉：1 つで当たり。別の季節の確かな言葉と並んでも、消えない
  vague?: readonly string[]; // あいまいな言葉：1 つで当たり。ただし、別の季節の確かな言葉が同じ曲名にあれば、数えない（雪・海・月夜など）
  weak: readonly string[]; // 広い言葉：2 種類重なったときだけ当たり
  skip?: readonly string[];
  months: readonly number[]; // この季節の中心の月。月の名前（1 月・January・睦月など）が曲名にあれば、確かな言葉として当たる
  weakMonths?: readonly number[]; // 期間には入るが、中心ではない月。月の名前は、広い言葉（1 点）として数える（「10 月」だけで、お月見やハロウィンにしない）
  opposite?: readonly SeasonId[]; // 反対の季節。曲名がその季節の曲は、歌詞だけでは入れない（冬の歌に出てくる「あの夏」など）
  peak?: { from: MonthDay; to: MonthDay; words: readonly string[] }; // この期間は、曲名にこの言葉がある曲を先に並べる（桜の時期の桜の曲）
  group: string; // 近い季節（夏と夏の終わり、冬とクリスマス、など）の組。同じ組の中では、お互いの言葉を消さない
};

export const SEASONS = dictionary.seasons as unknown as readonly Season[];

// ---- 日付の判定 ----

const inRange = (day: number, from: number, to: number) => (from <= to ? day >= from && day <= to : day >= from || day <= to);
const dayOfYear = ([m, d]: MonthDay) => m * 100 + d; // 月日を、大小の比べられる数にする

/** 今日が、この季節・行事の期間に入っているか（年をまたぐ期間も扱う） */
export function isInSeason(season: Pick<Season, "from" | "to">, now: Date): boolean {
  return inRange(dayOfYear([now.getMonth() + 1, now.getDate()]), dayOfYear(season.from), dayOfYear(season.to));
}

/** 今日の期間に入っている季節・行事。細かい行事（priority が大きい）から先に並べる */
export function activeSeasons(now: Date): Season[] {
  return SEASONS.filter((s) => isInSeason(s, now)).sort((a, b) => b.priority - a.priority);
}

// ---- 月の名前 ----

// 1 月から 12 月まで：数字・漢数字・昔の呼び名・韓国語・英語。
// 英語の March と May は、「行進」「かもしれない」の意味で広く使われるので入れない
const MONTH_NAMES: readonly (readonly string[])[] = dictionary.monthNames;
const monthWordsCache = new Map<SeasonId, string[]>();
function monthWordsOf(season: Season): string[] {
  let words = monthWordsCache.get(season.id);
  if (!words) {
    words = season.months.flatMap((month) => MONTH_NAMES[month - 1]);
    monthWordsCache.set(season.id, words);
  }
  return words;
}

const weakMonthGroupsCache = new Map<SeasonId, string[]>();
function weakMonthGroupsOf(season: Season): string[] {
  let groups = weakMonthGroupsCache.get(season.id);
  if (!groups) {
    groups = (season.weakMonths ?? []).map((month) => MONTH_NAMES[month - 1].join("|"));
    weakMonthGroupsCache.set(season.id, groups);
  }
  return groups;
}

// ---- 言葉の判定 ----

// 比べるための正規化：全角・半角をそろえ、小文字にし、アクセント記号を外す（Noël → noel）。1 文字ずつ点で区切った英字はつなげる（S.N.O.W. → snow）
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
    .replace(/(?<![a-z0-9])(?:[a-z]\.){2,}[a-z]?(?![a-z0-9])/g, (word) => word.replace(/\./g, ""));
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
type HitKind = "strong" | "vague" | "weak";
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
    for (const group of [...season.weak, ...weakMonthGroupsOf(season)]) {
      const found = group.split("|").find((variant) => matcherOf(variant)(clean));
      if (found) hits.push({ concept: group, shown: normalizeText(found).replace("*", ""), points: 1, kind: "weak" });
    }
  }
  return hits;
}

// ほかの組の季節で、確かな言葉・あいまいな言葉として当たったもの
function rivalHits(season: Season, text: string): Hit[] {
  return SEASONS.filter((other) => other.group !== season.group).flatMap((other) => hitsOf(other, text, "vague"));
}

// 点数にする：同じまとまりは 1 回だけ。ある言葉が、より長い当たった言葉の一部なら、数えない（複合語を優先する）。
// 「より長い言葉」は、同じ季節で当たったものと、ほかの組の季節で当たったもの（rivals）。例：「魔」と「魔法」、冬の「スノー」と夏の「マリンスノー」
function pointsOf(hits: Hit[], rivals: string[] = []): number {
  const unique = new Map<string, Hit>();
  for (const hit of hits) if (!unique.has(hit.concept) || unique.get(hit.concept)!.points < hit.points) unique.set(hit.concept, hit);
  const all = [...unique.values()];
  const inLonger = (word: string, longer: string) => longer.length > word.length && longer.includes(word);
  const kept = all.filter((hit) => !all.some((other) => other !== hit && inLonger(hit.shown, other.shown)) && !rivals.some((rival) => inLonger(hit.shown, rival)));
  return kept.reduce((sum, hit) => sum + hit.points, 0);
}

/**
 * 文が、この季節の辞書でどれだけ当たるか。確かな言葉は 1 つで 2 点、広い言葉は、同じ意味のまとまりごとに 1 点。
 * 曲名に、別の季節の言葉もあるときの決まり（言葉の段）：
 *   ・確かな言葉は、いつも数える
 *   ・あいまいな言葉は、別の季節の確かな言葉があれば、数えない（「桜花ニ月夜」は、桜だけ。「真夏の雪」は、夏だけ）
 *   ・広い言葉は、別の季節の確かな言葉かあいまいな言葉があれば、数えない（「雪に咲く花」は、冬だけ）
 */
export function scoreText(season: Season, text: string): number {
  let hits = hitsOf(season, text);
  if (hits.length === 0) return 0;
  const rivals = rivalHits(season, text);
  if (rivals.length > 0) {
    const strongRival = rivals.some((hit) => hit.kind === "strong");
    hits = hits.filter((hit) => hit.kind === "strong" || (hit.kind === "vague" && !strongRival));
  }
  return pointsOf(hits, rivals.map((hit) => hit.shown));
}

export const MATCH_SCORE = dictionary.matchScore; // この点数以上で、当たりとする（確かな言葉が 1 つ、または、広い言葉が 2 種類）
export const SEASON_MIN_TRACKS = dictionary.minTracks; // 当たった曲がこの数に届かなければ、棚を出さない
export const SEASON_MAX_TRACKS = dictionary.maxTracks; // 棚に並べる曲の最大数

// 並べる順：旬の言葉が曲名にある曲 → 曲名で入った曲 → 歌詞で入った曲
const ORDER = { peak: 0, title: 1, lyrics: 2 };

/** 曲が、この季節に自動で入るか。曲名で決まらなければ、サーバーが歌詞から決めた季節を見る。入らなければ null */
function matchOf(season: Season, track: Pick<Track, "title" | "lyricSeasons">): { order: number; points: number } | null {
  const points = scoreText(season, track.title);
  if (points >= MATCH_SCORE) return { order: ORDER.title, points };
  if (!track.lyricSeasons?.includes(season.id)) return null;
  const opposite = SEASONS.some((other) => season.opposite?.includes(other.id) && scoreText(other, track.title) >= MATCH_SCORE);
  return opposite ? null : { order: ORDER.lyrics, points: 0 };
}

// heading は、日替わりの見出し（日本語）。manual は、利用者が手で足した曲の ID（棚から外すとき、「足した」を取り消すか、「外した」を記録するかを分ける）
export type SeasonPick = { season: Season; heading: string; tracks: Track[]; manual: Set<string> };

// 季節ごとの、利用者の調整（季節の ID → 曲のキー → 印）
export type SeasonPins = ReadonlyMap<string, ReadonlyMap<string, SeasonPin>>;

// 曲名とアーティスト名が同じなら、同じ曲とみなす
const songOf = (track: Track) => normalizeText(`${track.title}\u0000${track.artist}`);

/**
 * 今日に合う曲。今日の期間に入っている季節・行事を、細かいほうから順に試し、当たった曲が SEASON_MIN_TRACKS 曲以上ある最初のものを返す。
 * 曲は、当たりの強い順に並べ、同じ点数のなかでは、日付ごとに並びを入れ替える。どれも当てはまらなければ null。
 * 利用者の調整（pins）を重ねる。手で足した曲は先頭に並べ、棚から外した曲は、当たっていても入れない。
 * 曲名とアーティスト名が同じ曲（別のアルバムにも入っている曲）は、1 曲だけ並べる。どれを並べるかは、日替わり
 */
export function seasonalPick(tracks: Track[], now: Date, day: string, pins?: SeasonPins): SeasonPick | null {
  for (const season of activeSeasons(now)) {
    const mine = pins?.get(season.id);
    const modeOf = (track: Track) => mine?.get(trackKey(track))?.mode;
    const added = tracks.filter((track) => modeOf(track) === "add");
    const hidden = new Set(tracks.filter((track) => modeOf(track) === "hide").map(songOf)); // 外した曲の代わりに、別のアルバムの同じ曲を出さない
    const peak = season.peak && isInSeason(season.peak, now) ? season.peak.words.map(matcherOf) : [];
    const hits = tracks.flatMap((track) => {
      const match = modeOf(track) === undefined && !hidden.has(songOf(track)) ? matchOf(season, track) : null;
      if (!match) return [];
      const first = match.order === ORDER.title && peak.some((test) => test(normalizeText(track.title)));
      return [{ track, ...match, order: first ? ORDER.peak : match.order }];
    });
    // 同じ段のなかでは、点数順、そのなかで日替わりの並び
    hits.sort((a, b) => a.order - b.order || b.points - a.points || hashOf(`${day}\u0000${a.track.id}`) - hashOf(`${day}\u0000${b.track.id}`));
    const songs = new Map<string, Track>();
    for (const track of [...added, ...hits.map((x) => x.track)]) if (!songs.has(songOf(track))) songs.set(songOf(track), track);
    if (songs.size < SEASON_MIN_TRACKS) continue;
    return {
      season,
      heading: season.headings[hashOf(`${day}\u0000${season.id}`) % season.headings.length],
      tracks: [...songs.values()].slice(0, SEASON_MAX_TRACKS),
      manual: new Set(added.map((track) => track.id)),
    };
  }
  return null;
}

/** その曲が季節の曲に入っているか。added は手で足した曲、auto は曲名か歌詞から自動で入る曲 */
export function seasonState(pins: SeasonPins, season: SeasonId, track: Track): "added" | "auto" | "none" {
  const mode = pins.get(season)?.get(trackKey(track))?.mode;
  if (mode === "add") return "added";
  const found = SEASONS.find((item) => item.id === season);
  return mode === undefined && found && matchOf(found, track) ? "auto" : "none";
}
