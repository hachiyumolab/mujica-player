package com.hachiyumolab.mujica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// 再生画面を下げて閉じる判断と、左右に払う曲送りのテスト
class PlayerGestureTest {

    @Test
    fun theSheetClosesWhenPulledFarOrFlickedDown() {
        assertTrue(shouldCloseSheet(0.3f, 0f, 600f))
        assertTrue(shouldCloseSheet(0.05f, 900f, 600f))
        assertFalse(shouldCloseSheet(0.2f, 100f, 600f))
        assertFalse(shouldCloseSheet(0f, 900f, 600f))
    }

    @Test
    fun swipingLeftGoesForwardAndRightGoesBack() {
        assertEquals(1, swipeStep(-130f, 0f))
        assertEquals(-1, swipeStep(130f, 0f))
        assertEquals(0, swipeStep(-127f, 0f))
        assertEquals(0, swipeStep(0f, 0f))
    }

    @Test
    fun aQuickFlickIsEnoughButNotWhenPulledBack() {
        assertEquals(1, swipeStep(-40f, -500f))
        assertEquals(-1, swipeStep(40f, 500f))
        assertEquals(0, swipeStep(-40f, 500f))
        assertEquals(0, swipeStep(-20f, -900f)) // 押したときの指のぶれ
    }

    @Test
    fun longerRowSwipesPickTheNextAction() {
        assertEquals(-1, rowSwipeStage(87f, 2))
        assertEquals(0, rowSwipeStage(88f, 2))
        assertEquals(1, rowSwipeStage(180f, 2))
        assertEquals(1, rowSwipeStage(400f, 2))
        assertEquals(-1, rowSwipeStage(400f, 0))
    }
}
