package com.hachiyumolab.mujica

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

// 長い一覧の右端に出す、つまんで動かせるスクロールバー。スクロールしている間と、その少しあとまで見せる
@Composable
internal fun BoxScope.FastScroller(state: LazyListState) {
    val long by remember(state) {
        derivedStateOf { state.layoutInfo.run { visibleItemsInfo.isNotEmpty() && totalItemsCount > visibleItemsInfo.size * 3 } }
    }
    if (!long) return
    var held by remember(state) { mutableStateOf<Float?>(null) } // つまんでいる間の位置（0〜1）
    val shown = held != null || state.isScrollInProgress
    val alpha by animateFloatAsState(if (shown) 1f else 0f, tween(200, delayMillis = if (shown) 0 else 900), label = "スクロールバー")
    val visible by remember { derivedStateOf { alpha > 0f } }
    if (!visible) return
    val scope = rememberCoroutineScope()
    val thumb = 48.dp
    BoxWithConstraints(Modifier.align(Alignment.CenterEnd).fillMaxHeight().width(28.dp).padding(vertical = 4.dp)) {
        val travel = with(LocalDensity.current) { (maxHeight - thumb).toPx() }.coerceAtLeast(1f)
        val last = state.layoutInfo.run { totalItemsCount - visibleItemsInfo.size }.coerceAtLeast(1)
        fun position(): Float {
            held?.let { return it }
            val size = state.layoutInfo.visibleItemsInfo.lastOrNull()?.size?.coerceAtLeast(1) ?: 1
            return ((state.firstVisibleItemIndex + state.firstVisibleItemScrollOffset.toFloat() / size) / last).coerceIn(0f, 1f)
        }
        Box(
            Modifier.offset { IntOffset(0, (position() * travel).roundToInt()) }
                .size(28.dp, thumb)
                .graphicsLayer { this.alpha = alpha }
                .draggable(
                    rememberDraggableState { amount ->
                        val next = ((held ?: position()) + amount / travel).coerceIn(0f, 1f)
                        held = next
                        scope.launch { state.scrollToItem((next * last).roundToInt()) }
                    },
                    Orientation.Vertical,
                    startDragImmediately = true,
                    onDragStarted = { held = position() },
                    onDragStopped = { held = null },
                ),
            contentAlignment = Alignment.CenterEnd,
        ) {
            Box(
                Modifier.padding(end = 4.dp).size(if (held != null) 8.dp else 5.dp, thumb)
                    .background(MaterialTheme.colorScheme.primary, CircleShape),
            )
        }
    }
}
