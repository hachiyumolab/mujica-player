package com.hachiyumolab.mujica

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.time.LocalDate

// 季節・行事に合う曲を、曲名の言葉と今日の日付から選ぶ。歌詞で入る季節は、サーバーが決めて曲の一覧に付ける（lyricSeasons）。
// 言葉の一覧（assets の seasons.json）は PWA と同じファイル。点数と並べ方の決まりも PWA の seasonalData.ts と同じで、
// 同じ答えになることを、共通の例（seasonCases.json）で確かめている。

// 選ぶ窓・設定・通知で使う名前。見出しは日替わり（SeasonPick.heading）
internal val SEASON_TITLES = mapOf(
    "christmas" to "クリスマス",
    "valentine" to "バレンタイン",
    "spring" to "春",
    "rainy" to "梅雨",
    "tanabata" to "七夕",
    "summer" to "夏",
    "endsummer" to "夏の終わり",
    "autumn" to "秋・お月見",
    "halloween" to "ハロウィン",
    "winter" to "冬",
)

// ほかの季節にまとめた季節（桜 → 春など）。前の記録は、まとめた先の季節の記録として読む。seasons.json の renamed と同じ
internal val RENAMED_SEASONS = mapOf("graduation" to "spring", "sakura" to "spring", "newyear" to "winter", "tsukimi" to "autumn")
internal fun currentSeason(season: String) = RENAMED_SEASONS[season] ?: season

// 季節と曲の組の、記録のキー。書くときは先頭のキーを使う
internal fun seasonKeys(season: String, track: Track): List<String> =
    (listOf(season) + RENAMED_SEASONS.filterValues { it == season }.keys).flatMap { id -> trackKeys(track).map { "$id|$it" } }

// 利用者の調整：季節の曲に足した曲・外した曲
internal const val SEASON_ADD = "add"
internal const val SEASON_HIDE = "hide"

// heading は、日替わりの見出し。manual は、利用者が足した曲の ID（外すとき、「足した」を取り消すか、「外した」と記録するかを分ける）
internal class SeasonPick(val season: String, val heading: String, val tracks: List<Track>, val manual: Set<String>)

// この曲を季節の曲に足したか（SEASON_ADD）、外したか（SEASON_HIDE）。調整していなければ null
internal fun Map<String, ListeningRecord>.seasonMode(season: String, track: Track): String? =
    newestValue(seasonKeys(season, track).mapNotNull(::get))?.optString("mode")

// 比べるために、全角・半角と大文字・小文字をそろえ、アクセント記号を外す。1 文字ずつ点で区切った英字はつなげる（S.N.O.W. → snow）
internal fun seasonText(text: String): String {
    val split = Normalizer.normalize(Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase(), Normalizer.Form.NFD)
    return Normalizer.normalize(split.filterNot { it in '\u0300'..'\u036f' }, Normalizer.Form.NFC)
        .replace(DOTTED) { it.value.replace(".", "") }
}

private val DOTTED = Regex("(?<![a-z0-9])(?:[a-z]\\.){2,}[a-z]?(?![a-z0-9])")

internal class SeasonDictionary(json: String) {
    private enum class Level { STRONG, VAGUE, WEAK }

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
        val headings = item.strings("headings")
        val group: String = item.getString("group")
        val opposite = item.strings("opposite") // 曲名がこの季節の曲は、歌詞だけでは入れない（冬の歌に出てくる「あの夏」など）

        // この期間は、曲名にこの言葉がある曲を先に並べる（桜の時期の桜の曲）
        private val peak = item.optJSONObject("peak")
        private val peakWords = peak?.strings("words").orEmpty().map(::Word)
        fun peakWords(day: Int) = if (peak != null && day in peak.getJSONArray("from").monthDay()..peak.getJSONArray("to").monthDay()) peakWords else emptyList()

        val skip = item.strings("skip").map(::seasonText)

        // 月の名前は、中心の月なら確かな言葉、期間に入るだけの月なら広い言葉として数える
        val concepts = (item.strings("strong") + item.months("months").flatMap { monthNames[it - 1] }).map { Concept(it, Level.STRONG) } +
            item.strings("vague").map { Concept(it, Level.VAGUE) } +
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
    private fun score(season: Season, text: String): Int {
        val found = hits(season, text, Level.entries.toSet())
        if (found.isEmpty()) return 0
        val rivals = seasons.filter { it.group != season.group }.flatMap { hits(it, text, setOf(Level.STRONG, Level.VAGUE)) }
        val strongRival = rivals.any { it.concept.level == Level.STRONG }
        val mine = found.filter { hit ->
            rivals.isEmpty() || hit.concept.level == Level.STRONG || hit.concept.level == Level.VAGUE && !strongRival
        }.distinctBy { it.concept.name }
        // より長い言葉の一部なら数えない（「魔」と「魔法」、冬の「スノー」と夏の「マリンスノー」）
        val longer = mine.map { it.shown } + rivals.map { it.shown }
        val kept = mine.filter { hit -> longer.none { it.length > hit.shown.length && hit.shown in it } }
        return kept.sumOf { it.points }
    }

    fun score(seasonId: String, title: String): Int = score(seasons.first { it.id == seasonId }, seasonText(title))

    // 曲名か歌詞から自動で入る季節か
    fun matches(seasonId: String, track: Track): Boolean = match(seasons.first { it.id == seasonId }, track, emptyList()) != null

    // 並べる順：旬の言葉が曲名にある曲 → 曲名で入った曲 → 歌詞で入った曲
    private enum class Order { PEAK, TITLE, LYRICS }

    // 曲名で決まらなければ、サーバーが歌詞から決めた季節を見る。入らなければ null
    private fun match(season: Season, track: Track, peak: List<Word>): Pair<Order, Int>? {
        val text = seasonText(track.title.orEmpty())
        val points = score(season, text)
        return when {
            points >= matchScore -> (if (peak.any { it.isIn(text) }) Order.PEAK else Order.TITLE) to points
            season.id !in track.lyricSeasons || season.opposite.any { score(it, track.title.orEmpty()) >= matchScore } -> null
            else -> Order.LYRICS to 0
        }
    }

    // 今日の期間に入っている季節・行事を、細かい行事から順に試し、当たった曲が足りる最初のものを返す。
    // 当たりの強い順に並べ、同じ点数の中では日替わりの並びにする。足した曲は先頭に置き、外した曲は入れない。
    // 曲名とアーティスト名が同じ曲は、1 曲だけ並べる。外した曲の代わりに、別のアルバムの同じ曲を出すこともしない
    fun pick(tracks: List<Track>, today: LocalDate, modeOf: (season: String, track: Track) -> String?): SeasonPick? {
        val day = today.monthValue * 100 + today.dayOfMonth
        for (season in seasons.filter { it.includes(day) }.sortedByDescending { it.priority }) {
            val modes = tracks.map { it to modeOf(season.id, it) }
            val added = modes.filter { it.second == SEASON_ADD }.map { it.first }
            val hidden = modes.filter { it.second == SEASON_HIDE }.mapTo(HashSet()) { songOf(it.first) }
            val hits = modes.filter { it.second == null && songOf(it.first) !in hidden }
                .mapNotNull { (track, _) -> match(season, track, season.peakWords(day))?.let { track to it } }
            val sorted = hits.sortedWith(
                compareBy<Pair<Track, Pair<Order, Int>>> { it.second.first }
                    .thenByDescending { it.second.second }
                    .thenBy { dailyOrder("$today\u0000${it.first.id}") },
            )
            val songs = (added + sorted.map { it.first }).distinctBy(::songOf)
            if (songs.size < minTracks) continue
            val heading = season.headings[(dailyOrder("$today\u0000${season.id}") % season.headings.size.toUInt()).toInt()]
            return SeasonPick(season.id, heading, songs.take(maxTracks), added.mapTo(HashSet()) { it.id })
        }
        return null
    }

    private fun songOf(track: Track) = seasonText("${track.title.orEmpty()}\u0000${track.artist.orEmpty()}")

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
