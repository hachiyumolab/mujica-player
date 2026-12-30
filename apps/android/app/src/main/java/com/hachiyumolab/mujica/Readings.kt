package com.hachiyumolab.mujica

// 読みでの一致：漢字の読みと、英語のカタカナ読みで、名前が検索語に合うかを調べる。
// 表（assets の kanji.txt・english.txt・sounds.txt）も規則も、デスクトップの readings.ts と同じ。

private class Reading(val kana: String, val to: Int, val name: Boolean = false) // name は、人名だけに使う読み

// 名前を、読みの道に分けたもの。edges[i] は、i 番目から進める読みと行き先。starts は、読み始めてよい場所（先頭が最初）
internal class ReadingPaths private constructor(private val edges: List<List<Reading>>, private val starts: List<Int>) {
    private val end = edges.size - 1

    // 読みの一致の強さ。1 文字だけの検索語と、かなの無い検索語は、読みでは調べない
    fun rank(needle: String): Match {
        if (needle.length < 2 || needle.none { it in 'ぁ'..'ゖ' }) return Match.NONE
        val first = read(0, needle, 0)
        return when {
            first == end -> Match.WHOLE
            first != null -> Match.START
            starts.any { it > 0 && read(it, needle, 0) != null } -> Match.INSIDE
            else -> Match.NONE
        }
    }

    // at から読んで、needle の from 文字目以降を最後まで読み切れる場所（途中で読み切ったときは -1、読めなければ null）
    private fun read(at: Int, needle: String, from: Int): Int? {
        if (from == needle.length) return at
        var partial: Int? = null
        for (edge in edges[at]) {
            // 人名だけに使う読みは数が多いので、ほかの字の読みとつながったときだけ通す（「かな」で「中」を出さない）
            if (edge.name && (needle.length < 3 || edge.kana.length >= needle.length)) continue
            if (needle.startsWith(edge.kana, from)) {
                val reached = read(edge.to, needle, from + edge.kana.length)
                if (reached == end) return reached
                partial = partial ?: reached
            } else if (edge.kana.startsWith(needle.substring(from))) partial = partial ?: -1
        }
        return partial
    }

    enum class Match { WHOLE, START, INSIDE, NONE }

    companion object {
        private const val LONGEST_WORD = 5 // 熟語の表（今日・大人など）の、いちばん長い言葉の字数

        // pieces は、名前を英単語とそれ以外に分け、表記ゆれをそろえたもの
        fun of(pieces: List<String>, tables: ReadingTables): ReadingPaths {
            val edges = mutableListOf(mutableListOf<Reading>())
            val starts = mutableListOf<Int>()
            var at = 0
            for (piece in pieces.filter(String::isNotEmpty)) {
                val latin = piece[0] in 'a'..'z'
                val sounds = if (latin) tables.soundsOf(piece) else emptyList()
                val end = at + if (latin) maxOf(sounds.size, 1) else piece.length
                while (edges.size <= end) edges.add(mutableListOf())
                starts += at
                if (latin) {
                    edges[at] += Reading(piece, end)
                    tables.english[piece]?.split(",")?.drop(1)?.forEach { edges[at] += Reading(it, end) } // 決まった書き方（ラジオ）
                    sounds.forEachIndexed { i, kana -> kana.forEach { edges[at + i] += Reading(it, at + i + 1) } }
                } else for (i in piece.indices) {
                    edges[at + i] += Reading(piece[i].toString(), at + i + 1)
                    for (n in 1..minOf(LONGEST_WORD, piece.length - i)) {
                        val kana = tables.kanji[piece.substring(i, i + n)] ?: continue
                        if (n == 1 && i > 0) starts += at + i
                        kana.split(",").forEach { edges[at + i] += Reading(it.removePrefix("*"), at + i + n, it.startsWith("*")) }
                    }
                }
                at = end
            }
            return ReadingPaths(edges, starts)
        }
    }
}

internal class ReadingTables(kanji: Sequence<String>, english: Sequence<String>, sounds: Sequence<String>) {
    val kanji = toMap(kanji)
    val english = toMap(english)
    private val sounds = toMap(sounds)

    private fun toMap(lines: Sequence<String>) = lines.filter(String::isNotEmpty).associate { it.substringBefore('\t') to it.substringAfter('\t') }

    // 英単語の音を、かなの候補の並びにする。辞書に無い言葉は、ローマ字として最後まで読めるか、
    // 辞書にある 2 つの言葉をつないだもの（starriver）のときだけ読む
    fun soundsOf(word: String): List<List<String>> = known(word) ?: romaji(word)
        ?: (3..word.length - 3).firstNotNullOfOrNull { cut -> known(word.take(cut))?.let { a -> known(word.drop(cut))?.let { a + it } } }
        ?: emptyList()

    private fun known(word: String) = english[word]?.substringBefore(',')?.map { sounds.getValue(it.toString()).split(",") }

    private fun romaji(word: String): List<List<String>>? {
        val out = mutableListOf<List<String>>()
        var i = 0
        while (i < word.length) {
            val size = (3 downTo 1).firstOrNull { i + it <= word.length && word.substring(i, i + it) in sounds }
            out += when {
                size != null -> listOf(sounds.getValue(word.substring(i, i + size)))
                i + 1 < word.length && word[i] == word[i + 1] -> listOf("つ") // 重ねた子音は「っ」
                else -> return null
            }
            i += size ?: 1
        }
        return out
    }
}
