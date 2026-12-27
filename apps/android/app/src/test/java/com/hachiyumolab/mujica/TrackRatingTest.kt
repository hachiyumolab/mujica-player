package com.hachiyumolab.mujica

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackRatingTest {
    private fun stars(count: Int) = JSONObject().put("stars", count)
    private fun record(key: String, value: JSONObject?, at: Long) = ListeningRecord("rating", key, value, at)

    // 音源のハッシュが後から分かった曲では、ID とハッシュの両方に記録が残っていることがある
    @Test
    fun newestRecordWinsAcrossIdAndHash() {
        assertNull(newestValue(emptyList()))
        assertEquals(4, newestValue(listOf(record("id:a", stars(2), 10), record("hash:x", stars(4), 20)))?.getInt("stars"))
        assertNull(newestValue(listOf(record("id:a", stars(2), 10), record("hash:x", null, 20))))
        assertEquals(2, newestValue(listOf(record("hash:x", null, 10), record("id:a", stars(2), 10)))?.getInt("stars"))
    }

    @Test
    fun valueIsWrittenToOneKeyAndOldCopiesAreCleared() {
        val keys = listOf("hash:x", "id:a")
        val fresh = valueChanges("rating", keys, stars(3), 30) { false }
        assertEquals(listOf("hash:x"), fresh.map { it.key })
        val moved = valueChanges("rating", keys, stars(3), 30) { it == "id:a" }
        assertEquals(listOf("hash:x", "id:a"), moved.map { it.key })
        assertEquals(3, (moved[0].value as JSONObject).getInt("stars"))
        assertNull(moved[1].value)
        // 外すときは、どちらのキーも消す
        assertTrue(valueChanges("rating", keys, null, 40) { true }.all { it.value == null && it.at == 40L })
    }

    @Test
    fun filterMatchesEveryChosenCondition() {
        val like = setOf(TrackMark.FAVORITE)
        val both = setOf(TrackMark.FAVORITE, TrackMark.STAR)
        assertFalse(SongFilter().active)
        assertTrue(SongFilter(marks = both, stars = 3).matches(both, 3))
        assertFalse(SongFilter(marks = both, stars = 3).matches(like, 3))
        assertFalse(SongFilter(marks = both, stars = 3).matches(both, 2))
        assertTrue(SongFilter(stars = 3).matches(emptySet(), 5))
        assertFalse(SongFilter(stars = 3, exact = true).matches(emptySet(), 5))
        assertFalse(SongFilter(stars = 1).matches(emptySet(), 0))
    }

    @Test
    fun filterChoicesSwitchAndClear() {
        // いいねとイマイチは切り替わり、お気に入りは一緒に選べる
        val filter = SongFilter().toggle(TrackMark.FAVORITE).toggle(TrackMark.STAR).toggle(TrackMark.DISLIKE)
        assertEquals(setOf(TrackMark.DISLIKE, TrackMark.STAR), filter.marks)
        assertFalse(filter.toggle(TrackMark.DISLIKE).toggle(TrackMark.STAR).active)
        assertEquals("イマイチ・お気に入り・スター3以上", filter.choose(3).label)
        assertEquals("スター3のみ", SongFilter(stars = 3, exact = true).label)
        // 同じ数をもう一度選ぶと、スターでは絞り込まない
        assertFalse(SongFilter().choose(3).choose(3).active)
    }

    @Test
    fun timedLyricsBecomeLinesInTimeOrder() {
        assertEquals(
            listOf(LyricLine(1000, "くり返し"), LyricLine(12500, "二行目"), LyricLine(60050, "くり返し")),
            parseLrc("[ti:架空の曲]\n[00:12.50]二行目\n[00:01.00][01:00:05]<00:01.20>くり返し"),
        )
        assertEquals(listOf(LyricLine(9500, "早め")), parseLrc("[offset:+500]\n[00:10.000]早め"))
        assertNull(parseLrc("はじめの行\n[サビ]\n二行目"))
    }

    @Test
    fun lyricsKeepTheirLinesAndDropOnlyTheEdges() {
        assertEquals("　はじめの行\n二行目\n\n次の段", MujicaApi.tidyLyrics("\r\n\n　はじめの行\r\n二行目\r\r次の段  \n\n"))
        for (text in listOf(null, "", " \r\n　\n ")) assertNull(MujicaApi.tidyLyrics(text))
    }
}
