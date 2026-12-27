package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// 曲を入れる季節・行事を選ぶ小窓（複数でもよい）。「決定」を押すまでは反映しない。曲名から自動で入る季節は、すでに入っているので選べない
@Composable
internal fun SeasonPicker(model: AppModel, track: Track, onDismiss: () -> Unit) {
    val records = model.marks.seasonRecords()
    val choices = remember(track.id) { mutableStateMapOf<String, Boolean>() } // チェックを変えた季節だけ
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("季節の曲に追加") },
        text = {
            Column {
                Text(track.displayTitle, Modifier.padding(bottom = 8.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                LazyColumn(Modifier.heightIn(max = 400.dp)) {
                    items(SEASON_TITLES.toList(), key = { it.first }) { (season, title) ->
                        val mode = records.seasonMode(season, track)
                        val auto = mode == null && model.seasonDictionary.matches(season, track.title.orEmpty())
                        val included = auto || mode == SEASON_ADD
                        val checked = choices[season] ?: included
                        Row(
                            Modifier.fillMaxWidth()
                                .toggleable(checked, enabled = !auto, role = Role.Checkbox) {
                                    if (it == included) choices.remove(season) else choices[season] = it
                                }
                                .heightIn(min = 48.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked, onCheckedChange = null, enabled = !auto)
                            Column(Modifier.padding(start = 12.dp)) {
                                Text(title, color = if (auto) muted else MaterialTheme.colorScheme.onSurface)
                                if (auto) Text("自動で入っています", style = MaterialTheme.typography.bodySmall, color = muted)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { model.setSeasons(track, choices.toMap()); onDismiss() }, enabled = choices.isNotEmpty()) { Text("決定") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}
