package com.hachiyumolab.mujica

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject

internal object PlaybackAudioSettings {
    private const val STORE = "playback_audio"
    private const val NORMALIZE = "normalize"
    private const val CROSSFADE = "crossfade"
    private const val EQUALIZER = "equalizer"
    private const val USER_EQ_PRESETS = "equalizer_user_presets"

    private val measuredLevel = MutableStateFlow(0f)
    val level: StateFlow<Float> = measuredLevel.asStateFlow()
    private val crossfadeSetting = MutableStateFlow(false)
    internal val crossfadeEnabled: StateFlow<Boolean> = crossfadeSetting.asStateFlow()

    @Volatile
    internal var normalizationEnabled = false
        private set

    // UI と、主・副両方の再生スレッドで同じ設定を読む。
    @Volatile
    internal var activeEqualizer = EqualizerSettings()
        private set

    private var playing = false

    fun normalize(context: Context): Boolean = context
        .getSharedPreferences(STORE, Context.MODE_PRIVATE)
        .getBoolean(NORMALIZE, false)

    fun setNormalize(context: Context, enabled: Boolean) {
        normalizationEnabled = enabled
        context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit()
            .putBoolean(NORMALIZE, enabled)
            .apply()
    }

    fun crossfade(context: Context): Boolean = context
        .getSharedPreferences(STORE, Context.MODE_PRIVATE)
        .getBoolean(CROSSFADE, false)

    fun setCrossfade(context: Context, enabled: Boolean) {
        crossfadeSetting.value = enabled
        context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit()
            .putBoolean(CROSSFADE, enabled)
            .apply()
    }

    private fun equalizerStore(context: Context) = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)

    fun equalizer(context: Context): EqualizerSettings = runCatching {
        val row = JSONObject(equalizerStore(context).getString(EQUALIZER, null) ?: return EqualizerSettings())
        EqualizerSettings(row.optBoolean("enabled"), row.equalizerCurve(), row.optString("selection", "custom"))
    }.getOrDefault(EqualizerSettings())

    fun setEqualizer(context: Context, settings: EqualizerSettings) {
        activeEqualizer = settings.copy(curve = settings.curve.normalized())
        val json = activeEqualizer.curve.toJson()
            .put("enabled", activeEqualizer.enabled)
            .put("selection", activeEqualizer.selection)
        equalizerStore(context).edit().putString(EQUALIZER, json.toString()).apply()
    }

    fun userEqualizerPresets(context: Context): List<EqualizerPreset> = runCatching {
        val rows = JSONArray(equalizerStore(context).getString(USER_EQ_PRESETS, null) ?: return emptyList())
        buildList<EqualizerPreset> {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                val id = row.optString("id")
                val name = row.optString("name").trim()
                if (!id.startsWith("user:") || any { it.id == id } ||
                    !usableEqualizerName(name, builtInEqualizerPresets + this)
                ) continue
                add(EqualizerPreset(id, name, row.equalizerCurve()))
            }
        }
    }.getOrDefault(emptyList())

    fun setUserEqualizerPresets(context: Context, presets: List<EqualizerPreset>) {
        val rows = JSONArray()
        for (preset in presets) {
            rows.put(preset.curve.toJson().put("id", preset.id).put("name", preset.name))
        }
        equalizerStore(context).edit().putString(USER_EQ_PRESETS, rows.toString()).apply()
    }

    private fun EqualizerCurve.toJson() = JSONObject().put("bands", JSONArray(bands)).put("preamp", preamp)

    private fun JSONObject.equalizerCurve(): EqualizerCurve {
        val gains = optJSONArray("bands")
        return EqualizerCurve(
            equalizerFrequencies.indices.map { gains?.optInt(it) ?: 0 },
            optInt("preamp"),
        ).normalized()
    }

    internal fun load(context: Context) {
        normalizationEnabled = normalize(context)
        crossfadeSetting.value = crossfade(context)
        activeEqualizer = equalizer(context)
    }

    @Synchronized
    internal fun updatePlaying(value: Boolean) {
        playing = value
        if (!value) measuredLevel.value = 0f
    }

    @Synchronized
    internal fun publishLevel(value: Float) {
        measuredLevel.value = if (playing) value else 0f
    }
}
