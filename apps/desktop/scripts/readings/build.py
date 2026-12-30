"""検索で使う読みの表（src/readings/）を、公開されている辞書から作る。

使い方: python3 build.py 辞書のフォルダ 書き出し先のフォルダ
辞書のフォルダに置くもの: kanjidic2.xml.gz、JMdict_e.gz（EDRDG）、cmudict.dict（CMU）

読みは、検索の比べ方（searchText.ts の foldSpelling）と同じ形にそろえて書き出す
（ひらがな、小さい字 → 大きい字、長音は取る、ぢ → じ、づ → ず、ヴ → ば行）。
"""
import gzip
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

SMALL = str.maketrans("ぁぃぅぇぉっゃゅょゎぢづ", "あいうえおつやゆよわじず")
KANJI = re.compile(r"[一-鿿㐀-䶿々]")


def fold(kana: str) -> str:
    text = "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in kana)
    for a, b in (("ゔぁ", "ば"), ("ゔぃ", "び"), ("ゔぇ", "べ"), ("ゔぉ", "ぼ"), ("ゔ", "ぶ")):
        text = text.replace(a, b)
    return text.translate(SMALL).replace("ー", "")


# ---- 漢字 ----
VOICED = dict(zip("かきくけこさしすせそたちつてとはひふへほ", "がぎぐげござじずぜぞだじずでどばびぶべぼ"))
HALF = dict(zip("はひふへほ", "ぱぴぷぺぽ"))
STEM = dict(zip("うくぐすつぬぶむる", "いきぎしちにびみり"))  # 動詞の終わり → 名詞の形（引く → 引き）


def readings_of(char: ET.Element) -> tuple[list[str], list[str]]:
    """音読み・訓読みと、人名だけに使う読み"""
    found: list[str] = []
    for node in char.iterfind("reading_meaning/rmgroup/reading"):
        kana = (node.text or "").strip("-")
        if node.get("r_type") == "ja_on":
            found.append(fold(kana))
        elif node.get("r_type") == "ja_kun":
            stem, _, tail = kana.partition(".")
            found.append(fold(stem))
            if tail and tail[-1] in STEM:
                found.append(fold(stem + tail[:-1] + STEM[tail[-1]]))
            elif tail and (node.text or "").startswith("-"):
                found.append(fold(stem + tail))
    names = [fold(node.text or "") for node in char.iterfind("reading_meaning/nanori")]
    return list(dict.fromkeys(filter(None, found))), list(dict.fromkeys(names))


def with_changes(readings: list[str]) -> list[str]:
    """続けて読むときの音の変わり方も足す（星 → ぼし、学 → がっ）"""
    out = list(readings)
    for r in readings:
        out += [table[r[0]] + r[1:] for table in (VOICED, HALF) if r[0] in table]
    for r in list(out):
        if len(r) > 1 and r[-1] in "くつちき":
            out.append(r[:-1] + "つ")
    return list(dict.fromkeys(out))


def composable(word: str, kana: str, table: dict[str, list[str]]) -> bool:
    if not word:
        return not kana
    options = table.get(word[0], []) if KANJI.match(word[0]) else [fold(word[0])]
    return any(kana.startswith(r) and composable(word[1:], kana[len(r):], table) for r in options)


def kanji_table(src: Path) -> dict[str, list[str]]:
    table, only_names = {}, {}
    for char in ET.parse(gzip.open(src / "kanjidic2.xml.gz")).getroot().iterfind("character"):
        readings, names = readings_of(char)
        if readings or names:
            usual = table[char.findtext("literal")] = with_changes(readings)
            only_names[char.findtext("literal")] = [f"*{n}" for n in names if n not in usual]  # * は、人名だけに使う読みの印
    # 1 字ずつの読みをつないでも作れない、よく使う言葉（今日 → きょう、大人 → おとな）
    words = defaultdict(list)
    for _, entry in ET.iterparse(gzip.open(src / "JMdict_e.gz")):
        if entry.tag != "entry":
            continue
        common = [k.findtext("keb") for k in entry.iterfind("k_ele") if k.find("ke_pri") is not None]
        for r in entry.iterfind("r_ele"):
            only = {n.text for n in r.iterfind("re_restr")}
            if r.find("re_pri") is None or r.find("re_nokanji") is not None:
                continue
            for word in common:
                # 送りがなは、漢字の読みと分けて書かれているので、漢字の部分だけの言葉に限る
                if len(word) > 1 and all(KANJI.match(c) for c in word) and (not only or word in only):
                    kana = fold(r.findtext("reb"))
                    if not composable(word, kana, table):
                        words[word].append(kana)
        entry.clear()
    for char, names in only_names.items():
        table[char] = table[char] + names
    table.update({w: list(dict.fromkeys(r)) for w, r in words.items()})
    return table


# ---- 英語 ----
# 子音ごとの「あ い う え お」の書き方。「|」の右は、同じ音の別の書き方
ROWS = {
    "": "あ い う え お", "K": "か|きや き く け こ", "G": "が|ぎや ぎ ぐ げ ご", "S": "さ し|すい す せ そ", "Z": "ざ じ ず ぜ ぞ",
    "T": "た てい|ち つ|と|とう|てゆ て と", "D": "だ でい|じ ど|で|ず|でゆ で ど", "N": "な に ぬ ね の", "HH": "は ひ ふ へ ほ",
    "B": "ば び ぶ べ ぼ", "P": "ぱ ぴ ぷ ぺ ぽ", "V": "ば び ぶ べ ぼ", "M": "ま み む め も", "L": "ら り る れ ろ", "R": "ら り る れ ろ",
    "Y": "や い ゆ いえ よ", "W": "わ うい う うえ うお|を", "F": "ふあ ふい ふ ふえ ふお", "TH": "さ し|すい す せ そ", "DH": "ざ じ|でい ず ぜ ぞ",
    "SH": "しや し しゆ しえ しよ", "ZH": "じや じ じゆ じえ じよ", "JH": "じや じ じゆ じえ じよ", "CH": "ちや ち ちゆ ちえ ちよ",
    "KW": "くあ くい くう|く くえ くお", "GW": "ぐあ ぐい ぐう|ぐ ぐえ ぐお", "NG": "んが んぎ んぐ んげ んご",
}
ROWS = {c: [cell.split("|") for cell in row.split()] for c, row in ROWS.items()}
YU = {"K": "きゆ", "G": "ぎゆ", "B": "びゆ", "P": "ぴゆ", "M": "みゆ", "HH": "ひゆ", "N": "にゆ", "F": "ふゆ", "V": "びゆ", "S": "しゆ", "T": "ちゆ", "D": "でゆ", "L": "りゆ"}
# 後ろに母音が無い子音
CODA = {
    "K": ["く", "き"], "G": ["ぐ"], "S": ["す"], "Z": ["ず", "す"], "T": ["と", "つ"], "D": ["ど"], "N": ["ん"], "HH": [""], "B": ["ぶ"], "P": ["ぷ"],
    "V": ["ぶ"], "M": ["む", "ん"], "L": ["る"], "R": ["", "あ", "る"], "Y": [""], "W": ["う"], "F": ["ふ"], "TH": ["す"], "DH": ["ず"],
    "SH": ["しゆ", "し"], "ZH": ["じゆ", "じ"], "JH": ["じ"], "CH": ["ち"], "NG": ["ん", "んぐ"],
}
DOUBLED = {"K", "G", "S", "T", "D", "P", "B", "SH", "CH", "JH", "F"}  # 前に「っ」が入りうる子音
# 母音 → （段、後ろに続く字）
VOWELS = {
    "AA": [(0, ""), (4, "")], "AE": [(0, "")], "AO": [(4, "")], "AW": [(0, "う")], "AY": [(0, "い")], "EH": [(3, "")], "ER": [(0, "")],
    "EY": [(3, "い"), (3, "")], "IH": [(1, "")], "IY": [(1, "")], "OW": [(4, ""), (4, "う")], "OY": [(4, "い")], "UH": [(2, "")], "UW": [(2, "")],
}
LETTERS = {"a": 0, "i": 1, "y": 1, "u": 2, "e": 3, "o": 4}  # 弱く読む母音（AH・IH・ER）は、つづりの字のとおりに書くことが多い


def sounds(word: str, phones: list[str]) -> list[tuple[str, ...]]:
    """発音記号の並びを、「かなの候補」の並びにする"""
    spelled = {LETTERS[c] for c in word if c in LETTERS}
    doubled = re.search(r"([a-z])\1|ck", word)
    out: list[tuple[str, ...]] = []
    i = 0
    while i < len(phones):
        c = "" if phones[i][-1].isdigit() else phones[i]
        j = i + (1 if c else 0)
        if not c and i > 0 and phones[i - 1][:2] == "ER":
            c = "R"  # memory の「リ」
        elif c in "KG" and phones[j:j + 1] == ["W"] and phones[j + 1:j + 2] and phones[j + 1][-1].isdigit():
            c, j = c + "W", j + 1  # queen の「クイ」
        after_vowel = i > 0 and phones[i - 1][-1].isdigit()
        yu = c and j + 1 < len(phones) and phones[j] == "Y" and phones[j + 1][:2] in ("UW", "UH", "AH") and c in YU
        if yu:
            out.append((YU[c],))
            i = j + 2
            continue
        if j < len(phones) and phones[j][-1].isdigit():
            vowel, stress = phones[j][:2], phones[j][-1]
            if stress == "0" and vowel in ("AH", "IH", "ER"):
                cells = [(v, "") for v in sorted(spelled | {1 if vowel == "IH" else 0} | ({2, 4} if phones[j + 1:j + 2] == ["L"] else set()))]  # little の「トル」、apple の「プル」
            else:
                cells = [(0, ""), (4, "")] if vowel == "AH" else VOWELS[vowel]
            kana = [k + tail for v, tail in cells for k in ROWS[c][v]]
            if doubled and after_vowel and c in DOUBLED:
                kana += ["つ" + k for k in kana]  # happy の「ッピ」
            out.append(tuple(dict.fromkeys(kana)))
            i = j + 1
        else:
            kana = CODA[c] + (["つ" + k for k in CODA[c]] if after_vowel and c in DOUBLED else [])
            if word[-1] == "e" and j == len(phones):
                kana = kana + ROWS[c][3]  # finale の「レ」のように、つづりの最後の e を読む言葉
            out.append(tuple(dict.fromkeys(kana)))
            i = j
    return out


def loanwords(src: Path) -> dict[str, list[str]]:
    """国語の辞書にある外来語（radio → ラジオ）。発音から作れない、決まった書き方を補う"""
    out = defaultdict(list)
    for _, entry in ET.iterparse(gzip.open(src / "JMdict_e.gz")):
        if entry.tag != "entry":
            continue
        source = [n.get("{http://www.w3.org/XML/1998/namespace}lang", "eng") for n in entry.iter("lsource")]
        first = entry.find("sense")
        glosses = {re.sub(r" *\(.*?\)", "", g.text or "").lower() for g in first.iterfind("gloss")} if first is not None else set()
        if entry.find("k_ele") is None and all(lang == "eng" for lang in source):
            for reb in entry.iterfind("r_ele/reb"):
                if re.fullmatch(r"[ァ-ヶー]{2,}", reb.text):
                    for word in glosses:
                        if re.fullmatch(r"[a-z]{3,}", word):
                            out[word].append(fold(reb.text))
        entry.clear()
    return {word: list(dict.fromkeys(kana)) for word, kana in out.items()}


def english_table(src: Path) -> tuple[dict[tuple[str, ...], str], dict[str, str]]:
    loans = loanwords(src)
    words, uses = {}, defaultdict(int)
    for line in (src / "cmudict.dict").read_text(encoding="utf-8").splitlines():
        word, *phones = line.split("#")[0].split()
        if not re.fullmatch(r"[a-z]+(?:'[a-z]+)?", word):  # 2 つ目以降の発音（word(2)）と、記号の入った言葉は使わない
            continue
        words[word] = sounds(word, phones)
        for options in words[word]:
            uses[options] += 1
    # 候補の組に 1 文字の番号を付けて、表を小さくする（A から順に。よく使うものから）
    code = {options: chr(0x100 + n) for n, options in enumerate(sorted(uses, key=lambda o: (-uses[o], o)))}
    return code, {w: ",".join(["".join(code[o] for o in s)] + loans.get(w, [])) for w, s in words.items()}


# ローマ字：英語の辞書に無い、日本語の名前のつづりを読む
ROMAJI = {
    **{c + v: ROW[n] for c, ROW in {
        "": "あいうえお", "k": "かきくけこ", "g": "がぎぐげご", "s": "さしすせそ", "z": "ざじずぜぞ", "t": "たちつてと", "d": "だじずでど",
        "n": "なにぬねの", "h": "はひふへほ", "b": "ばびぶべぼ", "p": "ぱぴぷぺぽ", "m": "まみむめも", "r": "らりるれろ"}.items() for n, v in enumerate("aiueo")},
    **{c + v: k + y for c, k in {"ky": "き", "gy": "ぎ", "sh": "し", "j": "じ", "ch": "ち", "ny": "に", "hy": "ひ", "by": "び", "py": "ぴ", "my": "み", "ry": "り"}.items()
       for v, y in {"a": "や", "u": "ゆ", "o": "よ"}.items()},
    "shi": "し", "chi": "ち", "tsu": "つ", "fu": "ふ", "ji": "じ", "ya": "や", "yu": "ゆ", "yo": "よ", "wa": "わ", "n": "ん",
}


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    kanji = kanji_table(src)
    code, english = english_table(src)
    (out / "kanji.txt").write_text("".join(f"{k}\t{','.join(kanji[k])}\n" for k in sorted(kanji)), encoding="utf-8")
    (out / "sounds.txt").write_text(
        "".join(f"{r}\t{k}\n" for r, k in sorted(ROMAJI.items())) + "".join(f"{c}\t{','.join(o)}\n" for o, c in code.items()), encoding="utf-8")
    (out / "english.txt").write_text("".join(f"{w}\t{english[w]}\n" for w in sorted(english)), encoding="utf-8")
    print(f"漢字 {sum(len(k) == 1 for k in kanji)} 字、熟語 {sum(len(k) > 1 for k in kanji)} 語、英単語 {len(english)} 語、音の組 {len(code)}")


main()
