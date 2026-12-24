package com.hachiyumolab.mujica

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin

internal val equalizerFrequencies = listOf(31.5, 63.0, 125.0, 250.0, 500.0, 1_000.0, 2_000.0, 4_000.0, 8_000.0, 16_000.0)
internal const val EQ_GAIN_LIMIT_DB = 12
internal const val EQ_NAME_LIMIT = 40

internal data class EqualizerCurve(
    val bands: List<Int> = List(equalizerFrequencies.size) { 0 },
    val preamp: Int = 0,
) {
    fun normalized(): EqualizerCurve = EqualizerCurve(
        equalizerFrequencies.indices.map { (bands.getOrNull(it) ?: 0).coerceIn(-EQ_GAIN_LIMIT_DB, EQ_GAIN_LIMIT_DB) },
        preamp.coerceIn(-EQ_GAIN_LIMIT_DB, 0),
    )
}

private val flatEqualizerCurve = EqualizerCurve()

internal data class EqualizerSettings(
    val enabled: Boolean = false,
    val curve: EqualizerCurve = flatEqualizerCurve,
    val selection: String = "flat",
)

internal data class EqualizerPreset(val id: String, val name: String, val curve: EqualizerCurve)

internal val builtInEqualizerPresets = listOf(
    EqualizerPreset("flat", "フラット", EqualizerCurve()),
    EqualizerPreset("bass", "低音を強調", EqualizerCurve(listOf(5, 5, 4, 2, 0, 0, 0, 0, 0, 0))),
    EqualizerPreset("vocal", "ボーカルを強調", EqualizerCurve(listOf(-2, -2, -1, 0, 2, 3, 4, 2, 0, -1))),
    EqualizerPreset("treble", "高音を強調", EqualizerCurve(listOf(0, 0, 0, 0, 0, 0, 1, 2, 4, 5))),
    EqualizerPreset("night", "夜間", EqualizerCurve(listOf(-4, -3, -2, 0, 1, 2, 1, 0, -2, -3))),
)

// 名前の前後の空白を無視し、一覧で見分けられない名前は保存しない。
internal fun usableEqualizerName(name: String, existing: List<EqualizerPreset>): Boolean {
    val trimmed = name.trim()
    return trimmed.isNotEmpty() && trimmed.length <= EQ_NAME_LIMIT &&
        trimmed.none { it.isISOControl() } && existing.none { it.name.equals(trimmed, ignoreCase = true) }
}

private const val OCTAVE_Q = 1.4142135623730951
private const val HEADROOM_MARGIN_DB = 1.0
private const val TRANSITION_SECONDS = 0.020

// ピーキングフィルターの係数。中心周波数で指定した dB の増減が効く。
internal data class EqBiquad(val b0: Double, val b1: Double, val b2: Double, val a1: Double, val a2: Double) {
    fun powerAt(radians: Double): Double {
        val cos1 = cos(radians)
        val sin1 = sin(radians)
        val cos2 = 2 * cos1 * cos1 - 1
        val sin2 = 2 * sin1 * cos1
        val topReal = b0 + b1 * cos1 + b2 * cos2
        val topImag = b1 * sin1 + b2 * sin2
        val bottomReal = 1 + a1 * cos1 + a2 * cos2
        val bottomImag = a1 * sin1 + a2 * sin2
        return (topReal * topReal + topImag * topImag) / (bottomReal * bottomReal + bottomImag * bottomImag)
    }

    companion object {
        fun peaking(frequency: Double, sampleRate: Int, gainDb: Int): EqBiquad {
            val radians = 2 * PI * frequency / sampleRate
            val amplitude = 10.0.pow(gainDb / 40.0)
            val alpha = sin(radians) / (2 * OCTAVE_Q)
            val a0 = 1 + alpha / amplitude
            val shared = -2 * cos(radians) / a0
            return EqBiquad(
                (1 + alpha * amplitude) / a0, shared, (1 - alpha * amplitude) / a0,
                shared, (1 - alpha / amplitude) / a0,
            )
        }
    }
}

internal data class EqResponse(val sections: List<EqBiquad>, val gain: Double)

internal fun equalizerResponse(curve: EqualizerCurve, sampleRate: Int): EqResponse {
    val usableBands = equalizerFrequencies.zip(curve.bands)
        .filter { (frequency, gain) -> frequency < sampleRate / 2.0 && gain != 0 }
    val sections = usableBands.map { (frequency, gain) -> EqBiquad.peaking(frequency, sampleRate, gain) }
    val boost = usableBands.maxOfOrNull { it.second }?.coerceAtLeast(0) ?: 0
    val headroom = if (boost > 0) {
        // 中心周波数だけでは、隣り合うフィルターの重なりで生まれるピークを見落とす。
        val maxFrequency = sampleRate / 2.0
        val minFrequency = 16.0
        val span = ln(maxFrequency / minFrequency)
        var peakDb = boost.toDouble()
        fun measure(hz: Double) {
            var power = 1.0
            val radians = 2 * PI * hz / sampleRate
            for (section in sections) power *= section.powerAt(radians)
            peakDb = max(peakDb, 10 * log10(power))
        }
        for ((frequency, _) in usableBands) measure(frequency)
        for (i in 0..160) measure(minFrequency * kotlin.math.exp(span * i / 160) * 0.999)
        peakDb + HEADROOM_MARGIN_DB
    } else 0.0
    return EqResponse(sections, 10.0.pow((curve.preamp - headroom) / 20))
}

// PCM のチャンネルごとに、各帯域の履歴を独立して持つ。
private class EqFilterBank(response: EqResponse, channels: Int) {
    private val coefficients = response.sections.toTypedArray()
    private val gain = response.gain
    private val stride = coefficients.size
    private val state1 = DoubleArray(stride * channels)
    private val state2 = DoubleArray(stride * channels)
    val bypass = stride == 0 && gain == 1.0

    fun sample(value: Double, channel: Int): Double {
        var input = value * gain
        val offset = channel * stride
        for (i in coefficients.indices) {
            val filter = coefficients[i]
            val position = offset + i
            val output = filter.b0 * input + state1[position]
            state1[position] = filter.b1 * input - filter.a1 * output + state2[position]
            state2[position] = filter.b2 * input - filter.a2 * output
            input = output
        }
        return input
    }
}

// スライダー操作で係数が変わったときだけ、旧設定と新設定を短く重ねて段差を抑える。
internal class EqualizerSignal(private val sampleRate: Int, private val channels: Int, initial: EqualizerSettings) {
    private var activeCurve = initial.curve.takeIf { initial.enabled } ?: flatEqualizerCurve
    private var active = bank(activeCurve)
    private var pendingCurve = activeCurve
    private var next: EqFilterBank? = null
    private val fadeFrames = (sampleRate * TRANSITION_SECONDS).toInt().coerceAtLeast(1)
    private var frames = 0

    val bypass: Boolean get() = active.bypass && next == null

    fun update(settings: EqualizerSettings) {
        if (next != null) return
        val curve = settings.curve.takeIf { settings.enabled } ?: flatEqualizerCurve
        if (activeCurve == curve) return
        pendingCurve = curve
        next = bank(curve)
        frames = 0
    }

    fun sample(value: Double, channel: Int): Double {
        val previous = active.sample(value, channel)
        val replacement = next ?: return previous
        val amount = (frames + 1).toDouble() / fadeFrames
        val output = previous + (replacement.sample(value, channel) - previous) * amount
        if (channel == channels - 1 && ++frames == fadeFrames) {
            active = replacement
            activeCurve = pendingCurve
            next = null
        }
        return output
    }

    private fun bank(curve: EqualizerCurve) = EqFilterBank(equalizerResponse(curve, sampleRate), channels)
}
