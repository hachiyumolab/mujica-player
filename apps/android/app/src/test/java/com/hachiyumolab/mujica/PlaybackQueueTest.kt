package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    fun allSongsOriginSurvivesRequestAndResumeWithoutMarkingOldSnapshots() {
        val first = track("a")
        val second = track("b")
        assertEquals(true, PlaybackRequest.from(listOf(first, second), 0, emptySet(), allSongs = true)?.allSongs)
        val snapshot = ResumeQueue(listOf("a", "b", "a"), 1, 150L, setOf(0, 1))
        assertEquals(snapshot, ResumeQueue.decode(snapshot.encode()))
        assertEquals(emptySet<Int>(), ResumeQueue.decode("""{"ids":["a"],"index":0,"position":0}""")?.allSongs)
    }

    @Test
    fun allSongsShuffleRemovalsPreserveCurrentAndHandPickedTracks() {
        val allSongs = setOf(0, 1, 2, 3, 5, 6) // 4 は手で追加した曲
        val disliked = setOf(0, 1, 2, 3, 4, 6)
        val ranges = shuffleRemovalRanges(7, current = 2) { it in allSongs && it in disliked }
        assertEquals(listOf(6..6, 3..3, 0..1), ranges)
        val queue = (0 until 7).toMutableList()
        for (range in ranges) queue.subList(range.first, range.last + 1).clear()
        assertEquals(listOf(2, 4, 5), queue)
        assertEquals(emptyList<IntRange>(), shuffleRemovalRanges(3, current = 0) { false })
    }

    @Test
    fun restoreKeepsOrderAndClampsPositionWhenDurationHasChanged() {
        val first = track("a")
        val second = track("b", duration = 32_000)
        val saved = ResumeQueue(listOf(second.id, first.id, second.id), 2, 45_000)
        assertEquals(saved, ResumeQueue.decode(saved.encode()))
        assertEquals(RestoredPlayback(listOf(second, first, second), 2, 32_000, emptySet()), saved.resolve(mapOf("a" to first, "b" to second)))
        assertNull(saved.resolve(mapOf("b" to second)))
    }

    @Test
    fun resumingFromTheNotificationSkipsMissingTracks() {
        val first = track("a", duration = 90_000)
        val second = track("b", duration = 90_000)
        val available = mapOf("a" to first, "b" to second)
        // 前にある曲が消えても、同じ曲の同じ位置から続ける
        assertEquals(
            RestoredPlayback(listOf(first, second), 1, 45_000, setOf(1)),
            ResumeQueue(listOf("gone", "a", "b"), 2, 45_000, setOf(0, 2)).resolveAvailable(available),
        )
        // 聴いていた曲が消えていたら、その次の曲の頭から始める。最後の曲だったら、先頭に戻る
        assertEquals(
            RestoredPlayback(listOf(first, second), 1, 0, emptySet()),
            ResumeQueue(listOf("a", "gone", "b"), 1, 45_000).resolveAvailable(available),
        )
        assertEquals(
            RestoredPlayback(listOf(first), 0, 0, emptySet()),
            ResumeQueue(listOf("a", "gone"), 1, 45_000).resolveAvailable(available),
        )
        assertNull(ResumeQueue(listOf("gone"), 0, 0).resolveAvailable(available))
    }

    @Test
    fun draggingInTheQueueNeverCrossesTheCurrentTrack() {
        assertEquals(3..5, queueDropRange(4, 2, 6))
        assertEquals(0..1, queueDropRange(1, 2, 6))
    }

    @Test
    fun invalidSnapshotCannotReplaceTheQueue() {
        assertNull(ResumeQueue.decode("""{"ids":["song"],"index":1,"position":0}"""))
        assertNull(ResumeQueue.decode("""{"ids":[null],"index":0,"position":0}"""))
        assertNull(ResumeQueue.decode("中断された書き込み"))
    }

    @Test
    fun shuffleStartsAtTheCurrentTrackAndPlaysEveryOther() {
        val order = shuffledFrom(3, List(6) { Spreadable() })
        assertEquals(3, order.first())
        assertEquals((0 until 6).toSet(), order.toSet())
        assertEquals(6, order.size)
        assertEquals(listOf(0), shuffledFrom(0, listOf(Spreadable())))
    }

    @Test
    fun shuffleKeepsTheSameArtistAndAlbumApart() {
        val random = kotlin.random.Random(1)
        fun repeats(order: List<Int>, key: (Int) -> Int) = order.zipWithNext().count { (a, b) -> key(a) == key(b) }
        // 4 組 3 曲ずつ（完全なランダムなら、2000 回のうち約 1780 回は続く）
        val four = List(12) { Spreadable("歌手${it % 4}") }
        val broken = (0 until 2000).count { n ->
            val order = shuffledFrom(n % 12, four, random)
            assertEquals(n % 12, order.first())
            assertEquals(12, order.toSet().size)
            repeats(order) { it % 4 } > 0
        }
        assertTrue("$broken 回続いた", broken < 40)
        // アーティストが 1 組だけなら、アルバムを離す
        val one = List(20) { Spreadable("同じ歌手", "アルバム${it % 4}") }
        repeat(200) { assertTrue(repeats(shuffledFrom(0, one, random)) { it % 4 } <= 1) }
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
