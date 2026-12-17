package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaybackQueueTest {
    private fun track(id: String, missing: Boolean = false, duration: Long = 120_000L) =
        Track(id, id, null, null, duration, false, missing)

    @Test
    fun selectedOccurrenceKeepsItsPlaceAfterMissingTracksAreFiltered() {
        val song = track("song")
        val tracks = listOf(song, track("missing", missing = true), song)
        assertEquals(PlaybackRequest(listOf(song, song), 1), PlaybackRequest.from(tracks, 2, emptySet()))
        assertNull(PlaybackRequest.from(tracks, 1, emptySet()))
    }

    @Test
    fun missingSourceCanPlayFromAnOfflineCopy() {
        val song = track("saved", missing = true)
        assertEquals(PlaybackRequest(listOf(song), 0), PlaybackRequest.from(listOf(song), 0, setOf(song.id)))
    }

    @Test
    fun restoreKeepsOrderAndClampsPositionWhenDurationHasChanged() {
        val first = track("a")
        val second = track("b", duration = 32_000)
        val saved = ResumeQueue(listOf(second.id, first.id, second.id), 2, 45_000)
        assertEquals(saved, ResumeQueue.decode(saved.encode()))
        assertEquals(RestoredPlayback(listOf(second, first, second), 32_000), saved.resolve(mapOf("a" to first, "b" to second)))
        assertNull(saved.resolve(mapOf("b" to second)))
    }

    @Test
    fun invalidSnapshotCannotReplaceTheQueue() {
        assertNull(ResumeQueue.decode("""{"ids":["song"],"index":1,"position":0}"""))
        assertNull(ResumeQueue.decode("""{"ids":[null],"index":0,"position":0}"""))
        assertNull(ResumeQueue.decode("中断された書き込み"))
    }

    @Test
    fun shuffleStartsAtTheCurrentTrackAndPlaysEveryOther() {
        val order = shuffledFrom(3, 6)
        assertEquals(3, order.first())
        assertEquals((0 until 6).toSet(), order.toSet())
        assertEquals(6, order.size)
        assertEquals(listOf(0), shuffledFrom(0, 1))
    }

    @Test
    fun tracksAddedWhileShufflingGoNextOrLast() {
        // 再生中は 2（一覧の最後の曲）。次に再生と、最後に追加を区別する
        val order = listOf(1, 2, 0)
        assertEquals(listOf(1, 2, 3, 4, 0), insertIntoShuffle(order, at = 3, count = 2, after = 2))
        assertEquals(listOf(1, 2, 0, 3), insertIntoShuffle(order, at = 3, count = 1, after = null))
        // 途中に足したときは、後ろの曲の番号がずれる
        assertEquals(listOf(2, 0, 1, 3), insertIntoShuffle(listOf(1, 0, 2), at = 1, count = 1, after = 0))
        assertEquals(listOf(1, 0), removeFromShuffle(listOf(2, 1, 0), 1, 2))
    }
}
