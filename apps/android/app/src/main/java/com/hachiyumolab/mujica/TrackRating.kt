package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// 曲の評価を付け外しするボタン。再生画面と、曲のメニューで使う

@Composable
internal fun MarkButtons(model: AppModel, track: Track) {
    val marks = model.marksOf(track)
    for (kind in TrackMark.entries) {
        val selected = kind in marks
        IconButton(onClick = { model.toggleMark(kind, track) }) {
            Icon(
                MujicaIcons.trackMark(kind, selected),
                kind.actionLabel(selected),
                tint = if (selected) LocalMarkColors.current.of(kind) else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
internal fun TrackStars(model: AppModel, track: Track) {
    val stars = model.marks.stars(track)
    StarButtons(stars, { if (it == stars) "スター${it}を外す" else "スター${it}を付ける" }) { model.marks.setStars(track, it) }
}

// 星 5 つ。左から選んだ数まで塗る
@Composable
internal fun StarButtons(value: Int, label: (Int) -> String, onChoose: (Int) -> Unit) {
    Row {
        for (count in 1..MAX_STARS) {
            val on = count <= value
            IconButton(onClick = { onChoose(count) }, modifier = Modifier.size(width = 40.dp, height = 48.dp)) {
                Icon(
                    if (on) MujicaIcons.Star else MujicaIcons.StarOutline,
                    label(count),
                    Modifier.size(22.dp),
                    if (on) LocalMarkColors.current.rating else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
