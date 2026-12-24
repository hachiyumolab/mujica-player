package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TrackTransportButtonTest {
    @Test
    fun seekMovesFiveSecondsWithinTrack() {
        assertEquals(25_000L, holdSeekTarget(20_000L, 60_000L, forward = true))
        assertEquals(15_000L, holdSeekTarget(20_000L, 60_000L, forward = false))
        assertEquals(0L, holdSeekTarget(2_000L, 60_000L, forward = false))
        assertNull(holdSeekTarget(0L, 60_000L, forward = false))
    }

    @Test
    fun forwardSeekStaysBeforeTrackBoundary() {
        assertEquals(59_000L, holdSeekTarget(57_000L, 60_000L, forward = true))
        assertNull(holdSeekTarget(59_500L, 60_000L, forward = true))
        assertNull(holdSeekTarget(0L, 500L, forward = true))
        assertNull(holdSeekTarget(20_000L, -1L, forward = true))
    }
}
