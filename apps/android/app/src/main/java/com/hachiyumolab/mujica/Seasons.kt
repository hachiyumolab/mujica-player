package com.hachiyumolab.mujica

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.time.LocalDate

// 季節・行事に合う曲を、曲名の言葉と今日の日付から選ぶ。
// 言葉の一覧（assets の seasons.json）は PWA と同じファイル。点数と並べ方の決まりも PWA の seasonalData.ts と同じで、
// 同じ答えになることを、共通の例（seasonCases.json）で確かめている。

internal val SEASON_TITLES = mapOf(
    "christmas" to "Merry Christmas!!",
    "newyear" to "Happy New Year!!",
    "valentine" to "バレンタイン♡",
    "graduation" to "卒業シーズンに聴きたい曲",
    "sakura" to "桜ソング",
    "spring" to "春に聴きたい曲",
    "rainy" to "雨の日に聴きたい曲",
    "junebride" to "ジューンブライド",
    "tanabata" to "七夕",
    "summer" to "サマーソング",
    "endsummer" to "夏の終わりに…",
    "tsukimi" to "お月見",
    "autumn" to "秋に聴きたい曲",
    "halloween" to "Halloween Party!!",
    "winter" to "ウインターソング",
)

// 利用者の調整：季節の曲に足した曲・外した曲
internal const val SEASON_ADD = "add"
internal const val SEASON_HIDE = "hide"

// rank は並べる順。ラブソングの言葉だけで当たった曲は 1（確かな言葉の曲より後ろ）、それ以外は 0
internal data class SeasonScore(val points: Int, val rank: Int)

// manual は、利用者が足した曲の ID（外すとき、「足した」を取り消すか、「外した」と記録するかを分ける）
internal class SeasonPick(val season: String, val tracks: List<Track>, val manual: Set<String>)

// この曲を季節の曲に足したか（SEASON_ADD）、外したか（SEASON_HIDE）。調整していなければ null
internal fun Map<String, ListeningRecord>.seasonMode(season: String, track: Track): String? =
    newestValue(trackKeys(track).mapNotNull { get("$season|$it") })?.optString("mode")

// 比べるために、全角・半角と大文字・小文字をそろえ、アクセント記号を外す
internal fun seasonText(text: String): String {
    val split = Normalizer.normalize(Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase(), Normalizer.Form.NFD)
    return Normalizer.normalize(split.filterNot { it in '\u0300'..'\u036f' }, Normalizer.Form.NFC)
}

internal class SeasonDictionary(json: String) {
    private enum class Level { STRONG, VAGUE, SOFT, WEAK }

    // 1 つの言葉。ラテン文字の言葉は単語の区切りで比べ、末尾の「*」は語尾の変化を許す。ほかの文字の言葉は、そのまま含まれるかで比べる
    private class Word(raw: String) {
        private val base = seasonText(raw)
        val shown = base.replaceFirst("*", "")
        private val pattern = base.removeSuffix("*").takeIf(::isLatin)?.let { stem ->
            val body = stem.split(" ").joinToString("[ '’\\-]+") { Regex.escape(it) }
            Regex("(?<![\\p{L}\\p{N}])$body${if (base.endsWith("*")) "\\p{L}*" else ""}(?![\\p{L}\\p{N}])")
        }

        fun isIn(text: String) = pattern?.containsMatchIn(text) ?: (base in text)

        private fun isLatin(word: String) = word.isNotEmpty() && word.codePoints().allMatch { code ->
            Character.UnicodeScript.of(code) == Character.UnicodeScript.LATIN || code.toChar() in " '’-" ||
                Character.getType(code).toByte() in NUMBERS
        }
    }

    // 同じ意味の言葉のまとまり（「ベル|bell*」）。まとまりごとに 1 回だけ数える
    private class Concept(val name: String, val level: Level) {
        private val words = name.split("|").map(::Word)
        fun find(text: String): Word? = words.firstOrNull { it.isIn(text) }
    }

    private class Season(item: JSONObject, monthNames: List<List<String>>) {
        val id: String = item.getString("id")
        val from = item.getJSONArray("from").monthDay()
        val to = item.getJSONArray("to").monthDay()
        val priority = item.getInt("priority")
        val group: String = item.getString("group")
        val softFill = if (item.has("softFill")) item.getInt("softFill") else null
        val skip = item.strings("skip").map(::seasonText)

        // 月の名前は、中心の月なら確かな言葉、期間に入るだけの月なら広い言葉として数える
        val concepts = (item.strings("strong") + item.months("months").flatMap { monthNames[it - 1] }).map { Concept(it, Level.STRONG) } +
            item.strings("vague").map { Concept(it, Level.VAGUE) } +
            item.strings("soft").map { Concept(it, Level.SOFT) } +
            (item.strings("weak") + item.months("weakMonths").map { monthNames[it - 1].joinToString("|") }).map { Concept(it, Level.WEAK) }

        fun includes(day: Int) = if (from <= to) day in from..to else day >= from || day <= to
    }

    private class Hit(val concept: Concept, val shown: String) {
        val points = if (concept.level == Level.WEAK) 1 else 2
    }

    private val matchScore: Int
    private val minTracks: Int
    private val maxTracks: Int
    private val seasons: List<Season>

    init {
        val root = JSONObject(json)
        matchScore = root.getInt("matchScore")
        minTracks = root.getInt("minTracks")
        maxTracks = root.getInt("maxTracks")
        val names = root.getJSONArray("monthNames").let { array -> List(array.length()) { array.getJSONArray(it).toStrings() } }
        seasons = root.getJSONArray("seasons").let { array -> List(array.length()) { Season(array.getJSONObject(it), names) } }
    }

    private fun hits(season: Season, text: String, levels: Set<Level>): List<Hit> {
        val clean = season.skip.fold(text) { rest, word -> rest.replace(word, " ") }
        return season.concepts.filter { it.level in levels }.mapNotNull { concept -> concept.find(clean)?.let { Hit(concept, it.shown) } }
    }

    // 曲名が、この季節の言葉でどれだけ当たるか。別の季節の言葉もあるときは、あいまいな言葉や広い言葉を数えない
    private fun score(season: Season, text: String): SeasonScore {
        val found = hits(season, text, Level.entries.toSet())
        if (found.isEmpty()) return SeasonScore(0, 0)
        val rivals = seasons.filter { it.group != season.group }.flatMap { hits(it, text, setOf(Level.STRONG, Level.VAGUE)) }
        val strongRival = rivals.any { it.concept.level == Level.STRONG }
        val mine = found.filter { hit ->
            rivals.isEmpty() || hit.concept.level == Level.STRONG || hit.concept.level == Level.VAGUE && !strongRival
        }.distinctBy { it.concept.name }
        // より長い言葉の一部なら数えない（「魔」と「魔法」、冬の「スノー」と夏の「マリンスノー」）
        val longer = mine.map { it.shown } + rivals.map { it.shown }
        val kept = mine.filter { hit -> longer.none { it.length > hit.shown.length && hit.shown in it } }
        return SeasonScore(kept.sumOf { it.points }, if (kept.isNotEmpty() && kept.all { it.concept.level == Level.SOFT }) 1 else 0)
    }

    fun score(seasonId: String, title: String): SeasonScore = score(seasons.first { it.id == seasonId }, seasonText(title))

    // 曲名から自動で入る季節か
    fun matches(seasonId: String, title: String): Boolean = score(seasonId, title).points >= matchScore

    // 今日の期間に入っている季節・行事を、細かい行事から順に試し、当たった曲が足りる最初のものを返す。
    // 当たりの強い順に並べ、同じ点数の中では日替わりの並びにする。足した曲は先頭に置き、外した曲は入れない
    fun pick(tracks: List<Track>, today: LocalDate, modeOf: (season: String, track: Track) -> String?): SeasonPick? {
        val day = today.monthValue * 100 + today.dayOfMonth
        for (season in seasons.filter { it.includes(day) }.sortedByDescending { it.priority }) {
            val modes = tracks.map { it to modeOf(season.id, it) }
            val added = modes.filter { it.second == SEASON_ADD }.map { it.first }
            val hits = modes.filter { it.second == null }
                .map { (track, _) -> track to score(season, seasonText(track.title.orEmpty())) }
                .filter { it.second.points >= matchScore }
            if (hits.size + added.size < minTracks) continue
            val sorted = hits.sortedWith(
                compareBy<Pair<Track, SeasonScore>> { it.second.rank }
                    .thenByDescending { it.second.points }
                    .thenBy { dailyOrder("$today\u0000${it.first.id}") },
            )
            val main = added + sorted.filter { it.second.rank == 0 }.map { it.first }
            // ラブソングの言葉だけで当たった曲は、確かな言葉の曲が足りないときだけ足す
            val soft = sorted.filter { it.second.rank == 1 }.map { it.first }
                .take(((season.softFill ?: maxTracks) - main.size).coerceAtLeast(0))
            return SeasonPick(season.id, (main + soft).take(maxTracks), added.mapTo(HashSet()) { it.id })
        }
        return null
    }

    private companion object {
        val NUMBERS = setOf(Character.DECIMAL_DIGIT_NUMBER, Character.LETTER_NUMBER, Character.OTHER_NUMBER)

        // PWA と同じ並びにするための、文字列から作る数（FNV-1a の 32 ビット）
        fun dailyOrder(text: String): UInt {
            var hash = 2166136261u
            for (char in text) hash = (hash xor char.code.toUInt()) * 16777619u
            return hash
        }

        fun JSONArray.toStrings() = List(length()) { getString(it) }
        fun JSONArray.monthDay() = getInt(0) * 100 + getInt(1)
        fun JSONObject.strings(name: String) = optJSONArray(name)?.toStrings().orEmpty()
        fun JSONObject.months(name: String) = optJSONArray(name)?.let { array -> List(array.length()) { array.getInt(it) } }.orEmpty()
    }
}
