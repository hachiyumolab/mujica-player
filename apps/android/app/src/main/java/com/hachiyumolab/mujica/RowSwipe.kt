package com.hachiyumolab.mujica

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

// 曲の行を横へ払って実行する操作。払う量も割り当ても PWA と同じ

private const val STAGE_DP = 88f

internal class RowAction(val label: String, val run: () -> Unit)

// 払った長さ（dp）で、何番目の操作に届いたか。まだ届いていなければ -1
internal fun rowSwipeStage(distance: Float, actions: Int): Int = minOf((distance / STAGE_DP).toInt(), actions) - 1

// left は左へ、right は右へ払ったときの操作。払う量の少ない順に並べる
@Composable
internal fun RowSwipeArea(left: List<RowAction>, right: List<RowAction>, content: @Composable () -> Unit) {
    val density = LocalDensity.current.density
    val dx = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    fun actions(x: Float) = if (x < 0) left else right
    val stage by remember(left.size, right.size, density) {
        derivedStateOf { rowSwipeStage(abs(dx.value) / density, actions(dx.value).size) }
    }
    val side by remember { derivedStateOf { compareValues(dx.value, 0f) } }
    Box(
        Modifier.clipToBounds().draggable(
            rememberDraggableState { amount ->
                val next = dx.value + amount
                // 操作の無い向きと、最後の操作より先へは動かさない
                val min = if (left.isEmpty()) 0f else -(left.size * STAGE_DP + 24f) * density
                val max = if (right.isEmpty()) 0f else (right.size * STAGE_DP + 24f) * density
                scope.launch(start = CoroutineStart.UNDISPATCHED) { dx.snapTo(next.coerceIn(min, max)) }
            },
            Orientation.Horizontal,
            onDragStopped = {
                actions(dx.value).getOrNull(stage)?.run?.invoke()
                scope.launch { dx.animateTo(0f) }
            },
        ),
    ) {
        if (side != 0) {
            // 離しても実行されない間は地味な色、届いたら濃い色にする
            val ready = stage >= 0
            Box(
                Modifier.matchParentSize()
                    .background(if (ready) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh),
                contentAlignment = if (side < 0) Alignment.CenterEnd else Alignment.CenterStart,
            ) {
                Text(
                    actions(side.toFloat())[stage.coerceAtLeast(0)].label,
                    Modifier.padding(horizontal = 16.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (ready) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Box(
            Modifier.offset { IntOffset(dx.value.roundToInt(), 0) }
                .then(if (side != 0) Modifier.background(MaterialTheme.colorScheme.background) else Modifier),
        ) { content() }
    }
}
