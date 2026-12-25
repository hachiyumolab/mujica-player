package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// ダウンロードの残りの数え方と、途中から続けるための保存のテスト
class DownloadsTest {
    private fun song(id: String) =
        Track(id = id, title = id, artist = null, album = null, durationMs = 1, hasCover = false, sourceMissing = false)

    @Test
    fun addedTracksJoinTheRunningDownloadOnce() {
        val queue = DownloadQueue("http://a", listOf(song("1"), song("2"))).next(null).plus(listOf(song("2"), song("3")))
        assertEquals(listOf("2", "3"), queue.tracks.map { it.id })
        assertEquals(3, queue.total)
        assertEquals(1, queue.saved)
        assertEquals("3 曲をダウンロードしました", queue.next(null).next(null).result())
    }

    @Test
    fun aFailedTrackIsCountedAndTheRestContinues() {
        val queue = DownloadQueue("http://a", listOf(song("1"), song("2"))).next("サーバーに接続できません").next(null)
        assertEquals(1, queue.saved)
        assertEquals("1 曲をダウンロードできませんでした：サーバーに接続できません", queue.result())
    }

    @Test
    fun theRestIsRestoredAfterTheAppIsClosed() {
        val queue = DownloadQueue("http://a", listOf(song("1"), song("2"), song("3"))).next("失敗")
        assertEquals(queue, DownloadQueue.decode(queue.encode()))
        assertNull(DownloadQueue.decode("中断された書き込み"))
    }
}
