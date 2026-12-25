package com.hachiyumolab.mujica

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListItemInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex

// 再生キューを「≡」でつまんで並べ替える操作。並びを変えるのは指を離したときだけで、それまでは画面の中だけで動かす

private const val HOLD_MS = 250L // これだけ押さえるとつかめる。スクロールしただけでは動かない（PWA と同じ）
private const val EDGE_ROWS = 1.5f // 端からこの行数の中へ持っていくと、一覧を送る

// 動かした先の位置。今の曲はまたがない
internal fun queueDropRange(position: Int, current: Int, count: Int): IntRange =
    if (position > current) current + 1 until count else 0 until current

internal class QueueDrag(
    queue: List<QueuedTrack>,
    private val current: Int,
    private val list: LazyListState,
    private val onMove: (from: Int, to: Int) -> Unit,
) {
    var order by mutableStateOf(queue)
        private set
    var held by mutableStateOf<QueuedTrack?>(null)
        private set
    var top by mutableFloatStateOf(0f) // つまんでいる行の、画面の中での位置
        private set
    private var from = -1

    fun rowOf(entry: QueuedTrack): LazyListItemInfo? = list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == entry.index }

    fun start(entry: QueuedTrack) {
        val row = rowOf(entry) ?: return
        from = order.indexOf(entry)
        top = row.offset.toFloat()
        held = entry
    }

    fun drag(amount: Float) {
        top += amount
        place()
    }

    // つまんでいる行の真ん中が重なった行と、場所を入れ替える
    fun place() {
        val entry = held ?: return
        val row = rowOf(entry) ?: return
        val center = top + row.size / 2f
        val over = list.layoutInfo.visibleItemsInfo.firstOrNull { center >= it.offset && center < it.offset + it.size } ?: return
        val range = queueDropRange(from, current, order.size)
        if (range.isEmpty()) return
        val to = over.index.coerceIn(range)
        val at = order.indexOf(entry)
        if (to != at) order = order.toMutableList().also { it.add(to, it.removeAt(at)) }
    }

    // 上下の端に近いほど速く送る（1 フレームで動かす px）。端でなければ 0
    fun edgeSpeed(): Float {
        val row = held?.let(::rowOf) ?: return 0f
        val zone = row.size * EDGE_ROWS
        val above = list.layoutInfo.viewportStartOffset + zone - (top + row.size / 2f)
        val below = top + row.size / 2f - (list.layoutInfo.viewportEndOffset - zone)
        return when {
            above > 0 -> -above.coerceAtMost(zone) / zone * row.size * 0.2f
            below > 0 -> below.coerceAtMost(zone) / zone * row.size * 0.2f
            else -> 0f
        }
    }

    fun drop() {
        val entry = held ?: return
        held = null
        val to = order.indexOf(entry)
        if (to != from) onMove(from, to)
    }

    fun step(entry: QueuedTrack, delta: Int): Boolean {
        val at = order.indexOf(entry)
        if (at + delta !in queueDropRange(at, current, order.size)) return false
        onMove(at, at + delta)
        return true
    }
}

@Composable
internal fun rememberQueueDrag(queue: List<QueuedTrack>, current: Int, list: LazyListState, onMove: (Int, Int) -> Unit): QueueDrag {
    val move by rememberUpdatedState(onMove)
    val drag = remember(queue, current, list) { QueueDrag(queue, current, list) { from, to -> move(from, to) } }
    LaunchedEffect(drag, drag.held) {
        while (drag.held != null) {
            withFrameNanos { }
            val speed = drag.edgeSpeed()
            if (speed != 0f && list.scrollBy(speed) != 0f) drag.place()
        }
    }
    return drag
}

// つまんでいる行は、指の位置に合わせて、ほかの行の上に浮かせる
@Composable
internal fun Modifier.queueDragged(drag: QueueDrag, entry: QueuedTrack): Modifier =
    if (drag.held != entry) this
    else zIndex(1f)
        .graphicsLayer { translationY = drag.rowOf(entry)?.let { drag.top - it.offset } ?: 0f }
        .shadow(8.dp)
        .background(MaterialTheme.colorScheme.surfaceContainerHigh)

@Composable
internal fun QueueGrip(drag: QueueDrag, entry: QueuedTrack, title: String) {
    val haptics = LocalHapticFeedback.current
    val base = LocalViewConfiguration.current
    val quick = remember(base) { object : ViewConfiguration by base { override val longPressTimeoutMillis = HOLD_MS } }
    CompositionLocalProvider(LocalViewConfiguration provides quick) {
        Box(
            Modifier.size(40.dp, 48.dp)
                .semantics {
                    contentDescription = "「$title」を並べ替え"
                    customActions = listOf(
                        CustomAccessibilityAction("上に移動") { drag.step(entry, -1) },
                        CustomAccessibilityAction("下に移動") { drag.step(entry, 1) },
                    )
                }
                .pointerInput(drag, entry) {
                    detectDragGesturesAfterLongPress(
                        onDragStart = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); drag.start(entry) },
                        onDragEnd = drag::drop,
                        onDragCancel = drag::drop,
                    ) { change, amount ->
                        change.consume()
                        drag.drag(amount.y)
                    }
                },
            contentAlignment = Alignment.Center,
        ) { Icon(MujicaIcons.Grip, null, Modifier.size(20.dp), MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}
