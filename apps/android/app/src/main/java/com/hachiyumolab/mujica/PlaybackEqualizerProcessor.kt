package com.hachiyumolab.mujica

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.roundToInt

@OptIn(UnstableApi::class)
internal class PlaybackEqualizerProcessor : BaseAudioProcessor() {
    private var signal: EqualizerSignal? = null

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
        if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET

    override fun onFlush() {
        signal = null
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val size = inputBuffer.remaining()
        if (size == 0) return
        val channels = inputAudioFormat.channelCount
        val settings = PlaybackAudioSettings.activeEqualizer
        val filter = signal ?: EqualizerSignal(inputAudioFormat.sampleRate, channels, settings).also { signal = it }
        filter.update(settings)
        val output = replaceOutputBuffer(size).order(ByteOrder.LITTLE_ENDIAN)
        if (filter.bypass) {
            output.put(inputBuffer)
        } else {
            val source = inputBuffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
            repeat(size / Short.SIZE_BYTES) { sample ->
                // 上げた帯域が重なった瞬間でも、16 ビット PCM の範囲を超えないようにする。
                val value = filter.sample(source.short.toDouble(), sample % channels)
                output.putShort(value.roundToInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort())
            }
            output.put(source)
            inputBuffer.position(inputBuffer.limit())
        }
        output.flip()
    }
}
