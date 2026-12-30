package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// 曲の一覧の並べ方・分け方・探し方のテスト
class LibraryTest {
    @Test
    fun songsAreSortedWithUnknownNamesLastInBothDirections() {
        fun song(id: String, artist: String?, added: String, ms: Long) =
            Track(id = id, title = id, artist = artist, album = null, durationMs = ms, hasCover = false, sourceMissing = false, addedAt = added)
        val tracks = listOf(song("曲10", null, "2026-01-02", 3), song("曲2", "い", "2026-01-03", 1), song("曲1", "あ", "2026-01-01", 2))
        fun ids(sort: SongSort, descending: Boolean) = sortTracks(tracks, sort, descending) { 0 }.map { it.id }
        assertEquals(tracks.map { it.id }, ids(SongSort.DEFAULT, true))
        assertEquals(listOf("曲1", "曲2", "曲10"), ids(SongSort.TITLE, false))
        assertEquals(listOf("曲1", "曲2", "曲10"), ids(SongSort.ARTIST, false))
        assertEquals(listOf("曲2", "曲1", "曲10"), ids(SongSort.ARTIST, true))
        assertEquals(listOf("曲2", "曲10", "曲1"), ids(SongSort.ADDED, true))
        assertEquals(listOf("曲2", "曲1", "曲10"), ids(SongSort.TIME, false))
    }


    private fun song(
        id: String,
        title: String? = id,
        artist: String? = "A",
        album: String? = "B",
        albumArtist: String? = null,
        genre: String? = null,
        durationMs: Long = 60_000,
        track: Int? = null,
        disc: Int? = null,
        addedAt: String? = null,
    ) = Track(
        id = id, title = title, artist = artist, album = album, durationMs = durationMs, hasCover = false,
        sourceMissing = false, albumArtist = albumArtist, genre = genre, addedAt = addedAt,
        trackNumber = track, discNumber = disc,
    )

    @Test
    fun missingTagsAreShownAsWordsNotAsTheId() {
        val track = song("0f3c", title = null, artist = " ")
        assertEquals("（タイトル未設定）", track.displayTitle)
        assertEquals("（不明）", track.displayArtist)
        assertEquals("A、C", song("1", artist = "A; C").displayArtist)
    }

    @Test
    fun albumTracksFollowDiscAndTrackNumbers() {
        // 曲名の順ではなく、ディスク・曲番号の順。番号の無い曲は後ろ
        val tracks = listOf(
            song("a", title = "あ", track = 2),
            song("b", title = "い", track = 1, disc = 2),
            song("c", title = "う"),
            song("d", title = "え", track = 1),
        )
        assertEquals(listOf("d", "a", "c", "b"), albumOrder(tracks).map { it.id })
    }

    @Test
    fun albumsWithTheSameNameAreKeptApartByArtist() {
        val albums = albumsOf(listOf(song("1", artist = "A"), song("2", artist = "C"), song("3", artist = "D", albumArtist = "A")))
        assertEquals(2, albums.size)
        assertEquals(listOf("1", "3"), albums.first { it.artist == "A" }.tracks.map { it.id })
    }

    @Test
    fun artistListIncludesVoiceActorsButNotTheCompilationName() {
        val track = song("1", artist = "ミナ（CV: 空野ひびき）", albumArtist = "Various Artists")
        assertEquals(listOf("ミナ（CV: 空野ひびき）", "空野ひびき"), artistNamesOf(track))
        assertEquals(listOf("（不明）"), artistNamesOf(song("2", artist = null)))
    }

    @Test
    fun genresAreOrderedBySizeWithUnknownLast() {
        val genres = genresOf(
            albumsOf(
                listOf(song("1"), song("2"), song("3"), song("4", genre = "Jazz"), song("5", genre = "Pop"), song("6", genre = "Pop")),
            ),
        )
        assertEquals(listOf("Pop", "Jazz", "（不明）"), genres.map { it.name })
    }

    @Test
    fun aSongWithSeveralGenresJoinsEachGenre() {
        val genres = genresOf(
            albumsOf(listOf(song("1", genre = "Pop; Jazz"), song("2", genre = "Pop"), song("3", genre = "  "), song("4", genre = "Rock;Jazz"))),
        )
        assertEquals(listOf("Pop", "Jazz", "Rock;Jazz", "（不明）"), genres.map { it.name })
        assertEquals(listOf("1", "2"), genres[0].tracks.map { it.id })
        assertEquals(listOf("1"), genres[1].tracks.map { it.id })
    }

    @Test
    fun searchIgnoresWidthCaseAndKanaTypeAndPutsTitleHitsFirst() {
        val tracks = listOf(
            song("artist", title = "朝", artist = "よる"),
            song("title", title = "ヨル の ABC"),
            song("none", title = "昼"),
        )
        assertEquals(listOf("title", "artist"), searchTracks(tracks, "よる").map { it.id })
        assertEquals(listOf("title"), searchTracks(tracks, "ａｂｃ　ﾖﾙ").map { it.id })
        assertTrue(searchTracks(tracks, "  ").isEmpty())
    }

    @Test
    fun searchAlbumsPutsTitleHitsBeforeArtistHits() {
        fun album(name: String, artist: String) = Album(AlbumKey(name, artist), listOf(song(name)))
        val albums = listOf(album("Tide", "Harbor"), album("other", "x"), album("Harbor Days", "Tide"))
        assertEquals(listOf("Harbor Days", "Tide"), searchAlbums(albums, "harbor", emptyList()).map { it.title })
    }

    @Test
    fun searchIgnoresSpellingVariants() {
        for ((a, b) in listOf(
            "ビート" to "ﾋﾞｰﾄ", "サーバー" to "サーバ", "キヤノン" to "キャノン", "ヴァイオリン" to "バイオリン", "レヴュー" to "レビュー",
            "つづく" to "つずく", "Café" to "cafe", "Don’t Stop" to "don't stop", "The Harbor" to "the_harbor",
            "青木 ヒカル" to "青木　ひかる", "ブルー・ハーバー" to "ブルーハーバー", "2026-12" to "2026_12",
        )) {
            assertTrue("$a で $b", nameMatches(b, a))
            assertTrue("$b で $a", nameMatches(a, b))
        }
        for ((query, name) in listOf("ハス" to "バス", "12" to "1-2", "-" to "abc", "ー" to "アルバム", "ab" to "a.b", " " to "a b")) {
            assertFalse("$query で $name", nameMatches(name, query))
        }
        for ((query, name) in listOf("-" to "a-b", "ー" to "サーバー", "ラヴ" to "ラヴァーズ")) assertTrue("$query で $name", nameMatches(name, query))
    }

    @Test
    fun searchShowsArtistsAndAlbumsOfSongHits() {
        val songs = listOf(
            song("1", title = "夜明け", artist = "青い鳥", album = "旅の歌"),
            song("2", title = "朝の海", artist = "青い鳥", album = "旅の歌"),
            song("3", title = "昼", artist = "白い雲", album = "星"),
            song("4", title = "夜明け", artist = null, album = null),
        )
        val albums = albumsOf(songs)
        val hits = searchTracks(songs, "夜明け")
        assertEquals(listOf("旅の歌"), searchAlbums(albums, "夜明け", hits).map { it.title })
        // 曲数は、当たった曲だけでなく全部を数える
        assertEquals(listOf("青い鳥" to 2), searchArtists(artistsOf(albums), "夜明け", hits).map { it.name to it.tracks.size })
    }

    @Test
    fun artistCoverComesFromTheAlbumWithMostSongs() {
        fun song(id: String, album: String, owner: String) = song(id, artist = "あお; みどり", album = album, albumArtist = owner).copy(hasCover = true)
        val guest = song("1", "A の盤", "みどり")
        val own = listOf(song("2", "Z の盤", "あお"), song("3", "Z の盤", "あお"))
        assertEquals("2", artistsOf(albumsOf(own + guest)).first { it.name == "あお" }.cover?.id)
        assertEquals("2", artistCover(listOf(guest, own[0]), "あお")?.id)
    }

    @Test
    fun artistAndGenrePagesListAlbumsNewestFirstAndSplitGuestWork() {
        val tracks = listOf(
            song("1", artist = "あお; みどり", album = "緑の盤", albumArtist = "みどり").copy(year = 2020),
            song("2", artist = "みどり", album = "緑の盤", albumArtist = "みどり").copy(year = 2020),
            song("3", artist = "あお", album = "古い盤", albumArtist = "あお").copy(year = 2010),
            song("4", artist = "あお", album = "新しい盤", albumArtist = "あお").copy(year = 2024),
            song("5", artist = "あお", album = null, albumArtist = "あお"),
        )
        val albums = albumsOf(tracks)
        val artists = artistsOf(albums)
        val (own, guest) = albumsOfArtist(albums, artists.first { it.name == "あお" })
        assertEquals(listOf("新しい盤", "古い盤"), own.map { it.title })
        assertEquals(listOf("緑の盤" to 2), guest.map { it.title to it.tracks.size })
        assertEquals(listOf("みどり", "あお"), artistsWith(artists, tracks.take(2)).map { it.name })
    }

    @Test
    fun newestAlbumsComeFirst() {
        val albums = albumsOf(
            listOf(
                song("1", album = "古い", addedAt = "2026-01-01 00:00:00"),
                song("2", album = "新しい", addedAt = "2026-12-01 00:00:00"),
            ),
        )
        assertEquals(listOf("新しい", "古い"), newestAlbums(albums).map { it.title })
    }

    @Test
    fun namesAreOrderedByScriptAndNumbersAsNumbers() {
        val names = listOf("青", "曲", "アオ", "Track 10", "Track 2", "dj")
        assertEquals(listOf("dj", "Track 2", "Track 10", "アオ"), names.sortedWith(NameOrder).take(4))
    }

    @Test
    fun timesAreFormatted() {
        assertEquals("0分", totalTime(emptyList()))
        assertEquals("1分", totalTime(listOf(song("1", durationMs = 5_000))))
        assertEquals("1時間 3分", totalTime(listOf(song("1", durationMs = 63 * 60_000L))))
        assertEquals("0:05", clockTime(5_400))
        assertEquals("1:02:03", clockTime(3_723_000))
    }

    @Test
    fun serverUrlCanBeTypedWithoutTheScheme() {
        assertEquals("http://100.1.2.3:3920", normalizeServerUrl(" 100.1.2.3:3920/ "))
        assertEquals("https://mujica.example", normalizeServerUrl("https://mujica.example"))
        assertEquals("", normalizeServerUrl("   "))
    }

    @Test
    fun songsWithMissingFilesAreSetAsideUnlessSavedOnThisDevice() {
        val tracks = listOf(song("a"), song("b").copy(sourceMissing = true), song("c").copy(sourceMissing = true))
        val (shown, missing) = splitMissing(tracks, setOf("c"))
        assertEquals(listOf("a", "c"), shown.map { it.id })
        assertEquals(listOf("b"), missing.map { it.id })
    }

    @Test
    fun ジャンルを足し引きしても順番は変わらない() {
        assertEquals("Rock; J-POP; Anime", withGenres("Rock; J-POP", mapOf("Anime" to true)))
        assertEquals("J-POP", withGenres("Rock; J-POP", mapOf("Rock" to false)))
        assertEquals("", withGenres("Rock", mapOf("Rock" to false)))
        assertEquals("Rock;J", withGenres("Rock;J", mapOf("Anime" to false)))
    }
}
