package com.hachiyumolab.mujica

import kotlin.math.PI
import kotlin.math.log10
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackEqualizerTest {
    @Test
    fun presetAndParameterLimitsMatchPlaybackControls() {
        val curve = EqualizerCurve(listOf(40, -40, 5), -45).normalized()
        assertEquals(listOf(12, -12, 5, 0, 0, 0, 0, 0, 0, 0), curve.bands)
        assertEquals(-12, curve.preamp)
        assertEquals(0, EqualizerCurve(preamp = 5).normalized().preamp)
        assertEquals(listOf("flat", "bass", "vocal", "treble", "night"), builtInEqualizerPresets.map { it.id })
        assertFalse(usableEqualizerName(" フラット ", builtInEqualizerPresets))
        assertFalse(usableEqualizerName("   ", emptyList()))
        assertFalse(usableEqualizerName("A".repeat(EQ_NAME_LIMIT + 1), emptyList()))
        assertFalse(usableEqualizerName(" night ", listOf(EqualizerPreset("user:1", "Night", curve))))
        assertTrue(usableEqualizerName("自宅用", builtInEqualizerPresets))
    }

    @Test
    fun peakingFiltersReachTheRequestedGainAtTheirCenter() {
        val rate = 48_000
        val center = 1_000.0
        val radians = 2 * PI * center / rate
        assertEquals(6.0, 10 * log10(EqBiquad.peaking(center, rate, 6).powerAt(radians)), 1e-9)
        assertEquals(-6.0, 10 * log10(EqBiquad.peaking(center, rate, -6).powerAt(radians)), 1e-9)
    }

    @Test
    fun headroomCoversOverlappingBoostAndRespectsPreamp() {
        val rate = 48_000
        val curve = EqualizerCurve(listOf(0, 0, 0, 0, 12, 12, 12, 0, 0, 0), -3)
        val response = equalizerResponse(curve, rate)
        val totalPowerAtCenter = response.sections.fold(response.gain * response.gain) { power, band ->
            power * band.powerAt(2 * PI * 1000 / rate)
        }
        assertTrue(10 * log10(totalPowerAtCenter) <= -3.99)
        assertEquals(0.5, equalizerResponse(EqualizerCurve(preamp = -6), rate).gain, 0.002)
        assertEquals(0, equalizerResponse(EqualizerCurve(listOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 12)), 24_000).sections.size)
    }

    @Test
    fun disablingReturnsToUnchangedSamplesAndKeepsStereoIndependent() {
        val curve = EqualizerCurve(listOf(0, 0, 0, 0, 0, 6, 0, 0, 0, 0))
        val signal = EqualizerSignal(48_000, 2, EqualizerSettings(true, curve))
        assertFalse(signal.bypass)
        assertEquals(0.0, signal.sample(250.0, 0).let { signal.sample(0.0, 1) }, 0.0)
        signal.update(EqualizerSettings())
        repeat(960) {
            signal.sample(0.0, 0)
            assertEquals(0.0, signal.sample(0.0, 1), 0.0)
        }
        assertTrue(signal.bypass)
        assertEquals(250.0, signal.sample(250.0, 0), 0.0)
    }
}
