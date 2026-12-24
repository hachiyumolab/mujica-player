package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import java.util.UUID
import kotlin.math.roundToInt

@Composable
internal fun EqualizerControls(preferences: Preferences) {
    val settings = preferences.equalizer
    val presets = builtInEqualizerPresets + preferences.userEqualizerPresets
    val selection = presets.find { it.id == settings.selection }
    var chooserOpen by remember { mutableStateOf(false) }
    var saving by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var deleting by rememberSaveable { mutableStateOf<String?>(null) }

    fun apply(preset: EqualizerPreset) {
        preferences.equalizer = settings.copy(curve = preset.curve, selection = preset.id)
    }
    fun edit(curve: EqualizerCurve) {
        preferences.equalizer = preferences.equalizer.copy(curve = curve, selection = "custom")
    }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box {
            OutlinedButton(onClick = { chooserOpen = true }) {
                Text("プリセット：${selection?.name ?: "カスタム"}")
            }
            DropdownMenu(expanded = chooserOpen, onDismissRequest = { chooserOpen = false }) {
                for (preset in presets) {
                    DropdownMenuItem(text = { Text(preset.name) }, onClick = {
                        chooserOpen = false
                        apply(preset)
                    })
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { name = ""; saving = true }) { Text("名前を付けて保存") }
            TextButton(onClick = { apply(builtInEqualizerPresets.first()) }) { Text("リセット") }
        }
        if (selection != null && selection.id.startsWith("user:")) {
            TextButton(onClick = { deleting = selection.id }) { Text("このプリセットを削除") }
        }
        EqualizerSlider("プリアンプ", settings.curve.preamp, -EQ_GAIN_LIMIT_DB..0) {
            edit(preferences.equalizer.curve.copy(preamp = it))
        }
        Text("帯域を上げると、音が割れにくいように全体の音量を自動で下げます。",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        for ((index, hz) in equalizerFrequencies.withIndex()) {
            val frequency = if (hz >= 1000) "${(hz / 1000).toInt()} kHz" else if (hz == 31.5) "31.5 Hz" else "${hz.toInt()} Hz"
            EqualizerSlider(frequency, settings.curve.bands[index], -EQ_GAIN_LIMIT_DB..EQ_GAIN_LIMIT_DB) { value ->
                val curve = preferences.equalizer.curve
                edit(curve.copy(bands = curve.bands.toMutableList().also { it[index] = value }))
            }
        }
    }

    if (saving) {
        val duplicate = presets.any { it.name.equals(name.trim(), ignoreCase = true) }
        AlertDialog(
            onDismissRequest = { saving = false },
            title = { Text("イコライザーのプリセットを保存") },
            text = {
                OutlinedTextField(
                    value = name,
                    onValueChange = { if (it.length <= EQ_NAME_LIMIT) name = it },
                    label = { Text("名前") },
                    singleLine = true,
                    isError = duplicate,
                    supportingText = if (duplicate) {{ Text("同じ名前のプリセットがあります。") }} else null,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                )
            },
            confirmButton = {
                TextButton(enabled = usableEqualizerName(name, presets), onClick = {
                    val preset = EqualizerPreset("user:${UUID.randomUUID()}", name.trim(), preferences.equalizer.curve)
                    preferences.userEqualizerPresets = preferences.userEqualizerPresets + preset
                    apply(preset)
                    saving = false
                }) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { saving = false }) { Text("キャンセル") } },
        )
    }

    preferences.userEqualizerPresets.find { it.id == deleting }?.let { preset ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("「${preset.name}」を削除しますか？") },
            text = { Text("現在のイコライザーの値はそのまま使えます。") },
            confirmButton = {
                TextButton(onClick = {
                    preferences.userEqualizerPresets = preferences.userEqualizerPresets.filterNot { it.id == preset.id }
                    if (preferences.equalizer.selection == preset.id) edit(preferences.equalizer.curve)
                    deleting = null
                }) { Text("削除") }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("キャンセル") } },
        )
    }
}

@Composable
private fun EqualizerSlider(label: String, gain: Int, range: IntRange, onChange: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, Modifier.widthIn(min = 68.dp), style = MaterialTheme.typography.bodySmall)
        Slider(
            value = gain.toFloat(),
            onValueChange = { onChange(it.roundToInt()) },
            modifier = Modifier.weight(1f).semantics { contentDescription = label },
            valueRange = range.first.toFloat()..range.last.toFloat(),
            steps = range.last - range.first - 1,
        )
        val sign = if (gain > 0) "+" else ""
        Text("$sign$gain dB", Modifier.widthIn(min = 48.dp), style = MaterialTheme.typography.bodySmall)
    }
}
