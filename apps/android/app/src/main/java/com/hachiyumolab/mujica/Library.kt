package com.hachiyumolab.mujica

import java.text.Collator
import java.text.Normalizer
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

// 曲の一覧の並べ方・分け方・探し方。画面や通信を使わないので、そのままテストできる。

internal const val UNTITLED = "（タイトル未設定）"
internal const val UNKNOWN = "（不明）"

internal val Track.displayTitle: String get() = title?.trim()?.takeIf(String::isNotEmpty) ?: UNTITLED

// 「;」で区切って入れた複数のアーティストは、「、」でつないで見せる
internal fun formatArtists(value: String?): String =
    value.orEmpty().split(";").map(String::trim).filter(String::isNotEmpty).joinToString("、")

internal val Track.displayArtist: String get() = formatArtists(artist).ifEmpty { UNKNOWN }

// アルバムのアーティスト。アルバムアーティストが無ければ、曲のアーティスト
internal val Track.albumOwner: String
    get() = albumArtist?.trim()?.takeIf(String::isNotEmpty) ?: artist?.trim()?.takeIf(String::isNotEmpty) ?: UNKNOWN

// 画面に出す曲と、ファイルが見つからない曲に分ける。端末に保存した曲は、サーバーにファイルが無くても聴けるので出す
internal fun splitMissing(tracks: List<Track>, savedIds: Set<String>): Pair<List<Track>, List<Track>> =
    tracks.partition { !it.sourceMissing || it.id in savedIds }

internal data class AlbumKey(val name: String, val artist: String) : java.io.Serializable

internal data class Album(val key: AlbumKey, val tracks: List<Track>) {
    val title: String get() = key.name
    val artist: String get() = formatArtists(key.artist)
    val cover: Track? get() = coverTrack(tracks)
    val year: Int? get() = tracks.mapNotNull { it.year }.maxOrNull() // 曲ごとに違えば、いちばん新しい年
    val addedAt: String get() = tracks.maxOf { it.addedAt.orEmpty() }
}

internal data class TrackGroup(val name: String, val tracks: List<Track>, val cover: Track? = coverTrack(tracks))

// ジャケットを取り出す曲。端末の曲は、ファイルに埋め込まれた画像を読む
internal fun coverTrack(tracks: List<Track>): Track? =
    tracks.firstOrNull { it.hasCover } ?: tracks.firstOrNull { it.deviceUri != null }

internal val Track.albumKey: AlbumKey get() = AlbumKey(album?.trim()?.takeIf(String::isNotEmpty) ?: UNKNOWN, albumOwner)

// 名前の順。英数字 → かな → 漢字の順にし、数字は数として比べる（「曲 2」は「曲 10」より前。PWA と同じ）
internal object NameOrder : Comparator<String> {
    private val collator = Collator.getInstance(Locale.JAPANESE).apply { strength = Collator.SECONDARY }

    // 数字の続きと、それ以外の続きに分けたときの、次の区切り
    private fun chunkEnd(text: String, start: Int): Int {
        val digit = text[start].isDigit()
        var end = start + 1
        while (end < text.length && text[end].isDigit() == digit) end++
        return end
    }

    private fun script(text: String): Int {
        if (text.isEmpty()) return 0
        return when (Character.UnicodeScript.of(text.codePointAt(0))) {
            Character.UnicodeScript.HIRAGANA, Character.UnicodeScript.KATAKANA -> 1
            Character.UnicodeScript.HAN -> 2
            else -> 0
        }
    }

    override fun compare(a: String, b: String): Int {
        val first = script(a).compareTo(script(b))
        if (first != 0) return first
        var i = 0
        var j = 0
        while (i < a.length && j < b.length) {
            val nextI = chunkEnd(a, i)
            val nextJ = chunkEnd(b, j)
            val x = a.substring(i, nextI)
            val y = b.substring(j, nextJ)
            val result = if (x[0].isDigit() && y[0].isDigit()) x.toBigInteger().compareTo(y.toBigInteger()) else collator.compare(x, y)
            if (result != 0) return result
            i = nextI
            j = nextJ
        }
        return (a.length - i).compareTo(b.length - j)
    }
}

// アルバムの中は、ディスク番号・曲番号の順。番号の無い曲は後ろに、曲名の順で並べる
internal fun albumOrder(tracks: List<Track>): List<Track> {
    return tracks.sortedWith(
        compareBy<Track> { it.discNumber ?: 1 }
            .thenBy { it.trackNumber ?: Int.MAX_VALUE }
            .thenComparator { a, b -> NameOrder.compare(a.displayTitle, b.displayTitle) },
    )
}

internal fun albumsOf(tracks: Collection<Track>): List<Album> {
    return tracks.groupBy { it.albumKey }
        .map { (key, songs) -> Album(key, albumOrder(songs)) }
        .sortedWith { a, b -> NameOrder.compare(a.title, b.title).takeIf { it != 0 } ?: NameOrder.compare(a.artist, b.artist) }
}

private val voiceCredit = Regex("""^(.+?)\s*[（(]CV[:：]\s*([^（）()]+)[）)]\s*$""", RegexOption.IGNORE_CASE)
private val compilationArtists = setOf("variousartists", "various", "va", "ヴァリアスアーティスト", "ヴァリアスアーティスツ", "オムニバス")

// アーティストのタグを、1 人ずつの名前に分ける。声優の名前は、キャラクターとは別にも出す
private fun creditNames(value: String?): List<String> =
    value.orEmpty().split(";").map(String::trim).filter(String::isNotEmpty).flatMap { credit ->
        val match = voiceCredit.matchEntire(credit)
        if (match == null) listOf(credit)
        else {
            val (character, actor) = match.destructured
            listOf("${character.trim()}（CV: ${actor.trim()}）", actor.trim())
        }
    }

// 曲を載せるアーティストの名前。客演や声優の名前からも探せるようにする（PWA と同じ決まり）
internal fun artistNamesOf(track: Track): List<String> {
    val albumNames = creditNames(track.albumArtist).filterNot {
        Normalizer.normalize(it, Normalizer.Form.NFKC).lowercase().replace(Regex("""[\s.・]"""), "") in compilationArtists
    }
    return (creditNames(track.artist) + albumNames).distinct().ifEmpty { listOf(UNKNOWN) }
}

// アーティストの顔にするジャケットの曲。曲がいちばん多く入っているアルバムのものにする（1 曲だけ参加した、ほかの人のアルバムを
// 顔にしない）。同じ曲数なら、本人の名義のアルバムを優先する（デスクトップの artistCover と同じ）
internal fun artistCover(tracks: List<Track>, name: String): Track? =
    tracks.groupBy { it.albumKey }.mapNotNull { (key, songs) -> coverTrack(songs)?.let { Triple(it, songs.size, name in creditNames(key.artist)) } }
        .sortedWith(compareByDescending<Triple<Track, Int, Boolean>> { it.second }.thenByDescending { it.third }).firstOrNull()?.first

internal fun artistsOf(albums: List<Album>): List<TrackGroup> {
    // アルバムの順に並んだ曲を振り分けるので、グループの中もその順になる
    val groups = LinkedHashMap<String, MutableList<Track>>()
    albums.forEach { album ->
        album.tracks.forEach { track -> artistNamesOf(track).forEach { groups.getOrPut(it) { mutableListOf() }.add(track) } }
    }
    return groups.map { (name, songs) -> TrackGroup(name, songs, artistCover(songs, name)) }
        .sortedWith { a, b ->
            compareValues(a.name == UNKNOWN, b.name == UNKNOWN).takeIf { it != 0 } ?: NameOrder.compare(a.name, b.name)
        }
}

// アーティストのページに並べるアルバム。発売年の新しい順に、本人の名義のものと、ほかの人の名義のもの（参加作品）に分ける
internal fun albumsOfArtist(albums: List<Album>, artist: TrackGroup): Pair<List<Album>, List<Album>> =
    albumsWith(albums, artist.tracks).partition { artist.name in creditNames(it.key.artist) }

// この曲が入っているアルバム。発売年の新しい順
internal fun albumsWith(albums: List<Album>, tracks: List<Track>): List<Album> {
    val keys = tracks.mapTo(HashSet()) { it.albumKey }
    return albums.filter { it.key in keys && it.title != UNKNOWN }.sortedByDescending { it.year ?: 0 }
}

// ジャンルのページに並べるアーティスト。この曲（そのジャンルの曲）が多い順
internal fun artistsWith(artists: List<TrackGroup>, tracks: List<Track>): List<TrackGroup> {
    val counts = tracks.flatMap(::artistNamesOf).groupingBy { it }.eachCount()
    return artists.filter { it.name in counts && it.name != UNKNOWN }.sortedByDescending { counts.getValue(it.name) }
}

// ジャンルのタグには、「; 」（半角セミコロンと半角スペース）で区切って複数のジャンルが入る。1 つずつに分ける（空と重複は除く）
internal fun genreNamesOf(genre: String?): List<String> =
    genre.orEmpty().split("; ").map(String::trim).filter(String::isNotEmpty).distinct()

// ジャンルを足し引きした、新しいタグの値（true = 足す／false = 外す）。今ある順番は変えず、足すものは後ろに並べる
internal fun withGenres(value: String?, choices: Map<String, Boolean>): String {
    val names = genreNamesOf(value)
    val kept = names.filter { choices[it] != false }
    val added = choices.filter { (name, on) -> on && name !in names }.keys
    return if (added.isEmpty() && kept.size == names.size) value.orEmpty() else (kept + added).joinToString("; ")
}

// ジャンルは曲の多い順。ジャンルの無い曲は最後。複数のジャンルが付いた曲は、そのジャンルすべてに入る
internal fun genresOf(albums: List<Album>): List<TrackGroup> {
    val groups = LinkedHashMap<String, MutableList<Track>>()
    albums.flatMap { it.tracks }.forEach { track ->
        genreNamesOf(track.genre).ifEmpty { listOf(UNKNOWN) }.forEach { groups.getOrPut(it) { mutableListOf() }.add(track) }
    }
    return groups.map { (name, songs) -> TrackGroup(name, songs) }
        .sortedWith { a, b ->
            compareValues(a.name == UNKNOWN, b.name == UNKNOWN).takeIf { it != 0 }
                ?: compareValues(b.tracks.size, a.tracks.size).takeIf { it != 0 }
                ?: NameOrder.compare(a.name, b.name)
        }
}

// 「曲」のページの並び順。値の大きい順から始めるもの（追加日・スター）は、descFirst にする
internal enum class SongSort(val label: String, val descFirst: Boolean = false, private val up: String = "昇順", private val down: String = "降順") {
    DEFAULT("標準"),
    TITLE("曲名"),
    ARTIST("アーティスト"),
    ALBUM("アルバム"),
    GENRE("ジャンル"),
    ADDED("追加日", true, "古い順", "新しい順"),
    STARS("スター", true, "少ない順", "多い順"),
    TIME("時間", up = "短い順", down = "長い順");

    fun direction(descending: Boolean) = if (descending) down else up
}

// 同じ値どうしは、アーティスト → アルバム → 元の並びの順。名前の分からない曲は、どちらの向きでも最後に置く
internal fun sortTracks(tracks: List<Track>, sort: SongSort, descending: Boolean, stars: (Track) -> Int): List<Track> {
    fun text(of: (Track) -> String?): Comparator<Track> {
        val names = Comparator<Track> { a, b -> NameOrder.compare(of(a).orEmpty(), of(b).orEmpty()) }
        return compareBy<Track> { of(it).isNullOrBlank() }.then(if (descending) names.reversed() else names)
    }
    fun number(of: (Track) -> Comparable<*>): Comparator<Track> = compareBy(of).let { if (descending) it.reversed() else it }
    val primary = when (sort) {
        SongSort.DEFAULT -> return tracks
        SongSort.TITLE -> text { it.title }
        SongSort.ARTIST -> text { it.artist }
        SongSort.ALBUM -> text { it.album }
        SongSort.GENRE -> text { it.genre }
        SongSort.ADDED -> number { it.addedAt.orEmpty() }
        SongSort.STARS -> number(stars)
        SongSort.TIME -> number { it.durationMs }
    }
    return tracks.sortedWith(
        primary
            .thenComparator { a, b -> NameOrder.compare(a.artist.orEmpty(), b.artist.orEmpty()) }
            .thenComparator { a, b -> NameOrder.compare(a.album.orEmpty(), b.album.orEmpty()) },
    )
}

// 検索のために、表記ゆれをそろえる（全角・半角、カタカナ → ひらがな、ヴァ → ば、小さい字 → 大きい字。長音・空白・記号は取る）。
// デスクトップ（searchText.ts の foldSpelling）と同じ規則にする
internal fun searchKey(text: String): String =
    seasonText(text).map { c -> if (c in 'ァ'..'ヶ') c - 0x60 else c }.joinToString("")
        .replace("ゔゅ", "びゅ").replace("ゔぁ", "ば").replace("ゔぃ", "び").replace("ゔぇ", "べ").replace("ゔぉ", "ぼ").replace("ゔ", "ぶ")
        .map { c ->
            when (c) {
                'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'っ', 'ゃ', 'ゅ', 'ょ', 'ゎ' -> c + 1
                'ゕ' -> 'か'
                'ゖ' -> 'け'
                'ぢ' -> 'じ'
                'づ' -> 'ず'
                'ø' -> 'o'
                '‘', '’' -> '\''
                '“', '”' -> '"'
                '〜' -> '~'
                else -> c
            }
        }.joinToString("")
        // 数字と数字の間の区切りだけは残す（「1-2」を「12」と同じにしない）
        .let { folded ->
            GAPS.replace(folded) { gap ->
                val before = folded.getOrNull(gap.range.first - 1)
                val after = folded.getOrNull(gap.range.last + 1)
                if (before != null && before in '0'..'9' && after != null && after in '0'..'9') " " else ""
            }
        }

private val GAPS = Regex("[\\s_\\-‐-―−・ー]+")

// 英単語と、それ以外（読みを調べるために分ける）
private val PIECES = Regex("[a-z]+(?:'[a-z]+)?|[^a-z]+")

private class SearchText(private val text: String) {
    val plain = Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase().trim()
    val loose = searchKey(text)
    private var paths: ReadingPaths? = null

    fun paths(): ReadingPaths? = paths ?: readingTables?.let { tables ->
        val pieces = PIECES.findAll(seasonText(text).replace('’', '\'')).map { if (it.value[0] in 'a'..'z') it.value else searchKey(it.value) }
        ReadingPaths.of(pieces.toList(), tables).also { paths = it }
    }
}

// 同じ名前を何度も比べるので、そろえた結果を控えておく。
// shortcut: 控えは、アプリを終えるまで消さない（曲名などの短い文字だけ）。曲が数十万になって重くなったら、上限を付ける
private val searchTexts = ConcurrentHashMap<String, SearchText>()
private fun searchTextOf(text: String) = searchTexts.getOrPut(text) { SearchText(text) }

// 漢字と英語の読みの表。最初に検索したときに読み込む（AppModel.loadReadings）。読み込む前は、書いてある文字だけで比べる
@Volatile
internal var readingTables: ReadingTables? = null

internal const val NO_MATCH = 5

// 名前の一致の強さ。小さいほど強い（デスクトップの searchText.ts の nameRank と同じ）：
// 0 ぴったり同じ、1 先頭から一致（読みがぴったり同じ）、2 読みが先頭から一致、3 途中で一致、4 読みが途中の言葉から一致、NO_MATCH 一致しない。
// そろえない比べ方も残す：記号だけの検索語（「-」など）と、「ラヴ」まで入れて「ラヴァーズ」を探すような、途中までの入力のため
internal fun nameRank(name: String, query: String): Int {
    val text = searchTextOf(name)
    val needle = searchTextOf(query)
    if (needle.plain.isEmpty()) return NO_MATCH
    val plain = writtenRank(text.plain, needle.plain)
    if (needle.loose.isEmpty()) return plain
    val written = minOf(plain, writtenRank(text.loose, needle.loose))
    if (written <= 1) return written
    return minOf(written, when (text.paths()?.rank(needle.loose)) {
        ReadingPaths.Match.WHOLE -> 1
        ReadingPaths.Match.START -> 2
        ReadingPaths.Match.INSIDE -> 4
        else -> NO_MATCH
    })
}

private fun writtenRank(text: String, needle: String) = when {
    text == needle -> 0
    text.startsWith(needle) -> 1
    needle in text -> 3
    else -> NO_MATCH
}

internal fun nameMatches(name: String, query: String): Boolean = nameRank(name, query) < NO_MATCH

private val WORD_GAP = Regex("[\\s\u3000]+")

// 空白で区切った言葉が、すべてどれかの項目に一致する曲。曲名の一致が強い順に出す
internal fun searchTracks(tracks: Collection<Track>, query: String): List<Track> {
    val terms = query.split(WORD_GAP).filter(String::isNotEmpty)
    if (terms.isEmpty()) return emptyList()
    return tracks.mapNotNull { track ->
        val title = track.title.orEmpty()
        val fields = listOf(title) + listOfNotNull(track.artist, track.album, track.albumArtist, track.genre)
        if (terms.all { term -> fields.any { nameMatches(it, term) } }) track to terms.maxOf { nameRank(title, it) } else null
    }.sortedBy { it.second }.map { it.first }
}

// 検索の結果に出すアーティスト。名前の一致が強い順（同じなら曲の多い順）に並べ、続けて、当たった曲（songs）のアーティストを並べる
internal fun searchArtists(artists: List<TrackGroup>, query: String, songs: List<Track>): List<TrackGroup> =
    withSongHits(
        artists.filter { nameMatches(it.name, query) }.sortedWith(compareBy<TrackGroup> { nameRank(it.name, query) }.thenByDescending { it.tracks.size }),
        artists, songs, TrackGroup::name, TrackGroup::tracks,
    )

// 検索の結果に出すアルバム。アルバム名が一致するもの、アーティストが一致するもの、当たった曲（songs）のアルバムの順に並べる
internal fun searchAlbums(albums: List<Album>, query: String, songs: List<Track>): List<Album> {
    val (byTitle, rest) = albums.partition { nameMatches(it.title, query) }
    return withSongHits(byTitle.sortedBy { nameRank(it.title, query) } + rest.filter { nameMatches(it.artist, query) }.sortedBy { nameRank(it.artist, query) }, albums, songs, Album::title, Album::tracks)
}

// 名前が一致したもの（named）に、当たった曲が多い順で、残りを足す（「不明」は出さない）
private fun <T> withSongHits(named: List<T>, all: List<T>, songs: List<Track>, nameOf: (T) -> String, tracksOf: (T) -> List<Track>): List<T> {
    val hits = songs.mapTo(HashSet()) { it.id }
    val shown = named.toSet()
    return named + all.filter { it !in shown && nameOf(it) != UNKNOWN }
        .map { group -> group to tracksOf(group).count { it.id in hits } }
        .filter { it.second > 0 }.sortedByDescending { it.second }.map { it.first }
}

// 追加が新しい順のアルバム
internal fun newestAlbums(albums: List<Album>, limit: Int = 12): List<Album> =
    albums.sortedByDescending { it.addedAt }.take(limit)

// 合計の時間：「5分」「1時間 3分」
internal fun totalTime(tracks: List<Track>): String {
    val minutes = ((tracks.sumOf { it.durationMs } + 30_000) / 60_000).coerceAtLeast(if (tracks.isEmpty()) 0 else 1)
    return if (minutes < 60) "${minutes}分" else "${minutes / 60}時間 ${minutes % 60}分"
}

internal fun clockTime(milliseconds: Long): String {
    val seconds = (milliseconds / 1000).coerceAtLeast(0)
    val minutes = seconds / 60
    val rest = (seconds % 60).toString().padStart(2, '0')
    if (minutes < 60) return "$minutes:$rest"
    return "${minutes / 60}:${(minutes % 60).toString().padStart(2, '0')}:$rest"
}

// 接続先の入力。http:// を省いて入れても使えるようにし、末尾の「/」と空白を取る
internal fun normalizeServerUrl(input: String): String {
    val text = input.trim().replace("　", "").trimEnd('/')
    if (text.isEmpty()) return ""
    return if (text.startsWith("http://", true) || text.startsWith("https://", true)) text else "http://$text"
}
