// 検索の文字の比べ方。表記ゆれをそろえて、名前が検索語に合うかと、一致の強さを求める。
// Android（Library.kt の searchKey）と同じ規則にする。
// shortcut: 漢字の異体字と、英単語のカタカナ読みはそろえない。必要になったら、対応表をここに足す

// 全角・半角をそろえ、小文字にし、アクセント記号を外す（Noël → noel）。1 文字ずつ点で区切った英字はつなげる（S.N.O.W. → snow）
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
    .replace(/(?<![a-z0-9])(?:[a-z]\.){2,}[a-z]?(?![a-z0-9])/g, (word) => word.replace(/\./g, ""));
}

const shift = (text: string, by: number) => String.fromCharCode(text.charCodeAt(0) + by);
const VU: Record<string, string> = { ぁ: "ば", ぃ: "び", ぇ: "べ", ぉ: "ぼ" };

// 同じ言葉の書き方の違いをそろえる（カタカナ → ひらがな、ヴァ → ば、小さい字 → 大きい字、長音・空白・記号は取る）
function foldSpelling(text: string): string {
  return normalizeText(text)
    .replace(/[ァ-ヶ]/g, (c) => shift(c, -0x60))
    .replace(/ゔ(?=ゅ)/g, "び")
    .replace(/ゔ([ぁぃぇぉ]?)/g, (_, vowel: string) => VU[vowel] ?? "ぶ")
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) => shift(c, 1))
    .replace(/ゕ/g, "か").replace(/ゖ/g, "け").replace(/ぢ/g, "じ").replace(/づ/g, "ず")
    .replace(/ø/g, "o").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/〜/g, "~")
    // 数字と数字の間の区切りだけは残す（「1-2」を「12」と同じにしない）
    .replace(/[\s_\-‐-―−・ー]+/g, (gap: string, at: number, all: string) =>
      (/[0-9]/.test(all[at - 1] ?? "") && /[0-9]/.test(all[at + gap.length] ?? "") ? " " : ""));
}

// 同じ名前を何度も比べるので、そろえた結果を控えておく。
// shortcut: 控えは、アプリを閉じるまで消さない（曲名などの短い文字だけ）。曲が数十万になって重くなったら、上限を付ける
const folded = new Map<string, { plain: string; loose: string }>();
function keysOf(text: string) {
  let keys = folded.get(text);
  if (!keys) {
    keys = { plain: text.trim().normalize("NFKC").toLocaleLowerCase(), loose: foldSpelling(text) };
    folded.set(text, keys);
  }
  return keys;
}

const rankOf = (text: string, needle: string) => (text === needle ? 0 : text.startsWith(needle) ? 1 : text.includes(needle) ? 2 : 3);

// 名前の一致の強さ。ぴったり同じ → 先頭から一致 → 途中で一致 → 名前では一致しない の順に小さい。
// そろえない比べ方も残す：記号だけの検索語（「-」など）と、「ラヴ」まで入れて「ラヴァーズ」を探すような、途中までの入力のため
export function nameRank(name: string, query: string): number {
  const [text, needle] = [keysOf(name), keysOf(query)];
  const plain = rankOf(text.plain, needle.plain);
  return needle.loose ? Math.min(plain, rankOf(text.loose, needle.loose)) : plain;
}

export const nameMatches = (name: string, query: string) => nameRank(name, query) < 3;
