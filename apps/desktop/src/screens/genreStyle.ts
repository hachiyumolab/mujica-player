// ジャンルのタイルの色。ジャンルごとに「色相」（0〜360 の色の向き）だけを決め、明るさと鮮やかさは全ジャンルで同じにする
// （index.css の --genre-* のトークン）。色相だけが違うので、並べても虹のようにうるさくならず、白い文字がどの色でも読める。
import { t } from "../i18n";

// よく知っているジャンルに割り当てる色相。名前は、大文字小文字・記号・空白を除いた形で引く。
// 数の多い JPop・Anime・Soundtrack・Pop・Rock・Electronic・VOCALOID が、並んだときに見分けやすいよう、色相を離してある
const PRESET_HUE: Record<string, number> = {
  jpop: 350,
  anime: 220,
  soundtrack: 255,
  pop: 310,
  pops: 310,
  rock: 30,
  altrock: 45,
  electronic: 290,
  vocaloid: 185,
  game: 150,
  windorchestra: 80,
  hiphop: 60,
  kpop: 335,
  jazz: 70,
  piano: 235,
  dance: 275,
  other: 265,
};

// 名前を引きやすい形にする（全角半角・大文字小文字・記号・空白の違いを無くす）
export function genreKey(genre: string): string {
  return genre.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

// 文字列から数を作る（同じ文字列なら、いつも同じ数。ジャンルの色、日替わりの並びに使う）
export function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ジャンルのタグには、半角セミコロンと半角スペースの組み合わせ「; 」で区切って、複数のジャンルが入る。
// アーティストと同じく、この組み合わせだけで分ける（「R&amp;B」や「Pop;Jazz」は 1 つのジャンル）。
// 1 つずつに分けて返す（空と重複は除く）。ジャンルが無ければ空の配列
export function genreNames(value: string): string[] {
  return [...new Set(value.split("; ").map((name) => name.trim()).filter(Boolean))];
}

// ジャンルを足し引きした、新しいタグの値。今ある順番は変えず、足すものは後ろに並べる
export function withGenres(value: string, choices: ReadonlyMap<string, boolean>): string {
  const names = genreNames(value);
  const added = [...choices].flatMap(([name, on]) => (on && !names.includes(name) ? [name] : []));
  const kept = names.filter((name) => choices.get(name) !== false);
  return added.length || kept.length < names.length ? [...kept, ...added].join("; ") : value;
}

// 使われているジャンル。曲の多い順
export function genresByUse(tracks: readonly { genre: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const { genre } of tracks) for (const name of genreNames(genre)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

// 曲のジャンルのタグに、name のジャンルが入っているか。name が空文字なら「ジャンルの無い曲」か
export function inGenre(value: string, name: string): boolean {
  const names = genreNames(value);
  return name === "" ? names.length === 0 : names.includes(name);
}

// 2 曲のジャンルに、同じジャンルが 1 つでもあるか（ジャンルの無い曲どうしは同じとしない）
export function sharesGenre(a: string, b: string): boolean {
  const names = genreNames(b);
  return genreNames(a).some((name) => names.includes(name));
}

// 1 つのジャンルの表示名（ジャンルの無い曲をまとめた項目は「ジャンルなし」）
export const genreName = (genre: string) => genre || t("lib.noGenre");

// 画面に出すジャンル。タグの区切り（「; 」）を、読みやすい「、」に変える
export function formatGenres(value: string): string {
  return genreNames(value).join("、");
}

// ジャンルの色相（0〜359）。決めてあるジャンルはその色、知らないジャンルは名前から自動で決める。
// ジャンルが無い（空）ときは null（色を付けず、無彩色のタイルにする）
export function genreHue(genre: string): number | null {
  const key = genreKey(genre);
  if (key === "") return null;
  return PRESET_HUE[key] ?? hashOf(key) % 360;
}
