package com.hachiyumolab.mujica

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackRetryTest {
    @Test
    fun `通信の失敗とサーバーの不調だけを試し続ける`() {
        assertTrue(PlaybackRetry.waits(network = true, status = null, failures = 50))
        assertTrue(PlaybackRetry.waits(network = true, status = 502, failures = 50))
        assertTrue(PlaybackRetry.waits(network = true, status = 404, failures = 3))
        assertFalse("サーバーに曲が無い", PlaybackRetry.waits(network = true, status = 404, failures = 4))
        assertFalse("端末のファイルを読めない", PlaybackRetry.waits(network = false, status = null, failures = 4))
    }
}
