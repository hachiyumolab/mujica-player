package com.hachiyumolab.mujica

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin

// 再生画面のダブルタップで、10 秒の送り・戻し

private const val SKIP_MS = 10_000L
private const val SIDE_RATIO = 0.4f // 左右それぞれ、幅のこの割合まで（まん中は、何もしない）
private const val MARK_MS = 700 // 演出の長さ
private val EFFECT_SIZE = 148.dp

// 左側は戻し（-1）、右側は送り（1）、まん中は何もしない（0）
internal fun tapSide(x: Float, width: Float): Int = when {
    width <= 0f -> 0
    x <= width * SIDE_RATIO -> -1
    x >= width - width * SIDE_RATIO -> 1
    else -> 0
}

// 送り・戻しの行き先。曲の長さが分からないとき（0 以下）は、上限を付けない
internal fun skipTarget(position: Long, duration: Long, side: Int): Long {
    val target = (position + side * SKIP_MS).coerceAtLeast(0L)
    return if (duration > 0) target.coerceAtMost(duration) else target
}

// 中身の左側・右側を 2 回続けて押すと、10 秒戻す・送る。ボタンやリンクの上では、そちらの操作が働く
@Composable
internal fun SeekTapArea(controller: MediaController, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    var skipped by remember { mutableIntStateOf(0) } // 押した側（0 は、演出を出さない）
    var times by remember { mutableIntStateOf(0) } // 続けて押したときに、演出を出し直す
    var point by remember { mutableStateOf(Offset.Zero) } // 押した場所
    val progress = remember { Animatable(0f) }
    LaunchedEffect(times) {
        if (times > 0) {
            if (coroutineContext[MotionDurationScale]?.scaleFactor == 0f) {
                // 端末でアニメーションを無効にしているときは、動かさずに出しておく
                progress.snapTo(0.5f)
                delay(MARK_MS.toLong())
            } else {
                progress.snapTo(0f)
                progress.animateTo(1f, tween(MARK_MS, easing = LinearEasing))
            }
            skipped = 0
        }
    }
    Box(
        modifier.pointerInput(controller) {
            detectTapGestures(onDoubleTap = { offset ->
                val side = tapSide(offset.x, size.width.toFloat())
                if (side != 0 && controller.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)) {
                    controller.seekTo(skipTarget(controller.currentPosition, controller.duration, side))
                    skipped = side
                    point = offset
                    times += 1
                }
            })
        },
        contentAlignment = Alignment.Center,
    ) {
        content()
        if (skipped != 0) SkipEffect(skipped, point, progress, Modifier.matchParentSize())
    }
}

// 光はすぐ出て、終わりに消える
internal fun skipAlpha(progress: Float): Float = when {
    progress < 0.12f -> progress / 0.12f
    progress > 0.7f -> (1f - progress) / 0.3f
    else -> 1f
}.coerceIn(0f, 1f)

// 押した高さに、細い輪が広がり、矢印が進む向きへ順に光る
@Composable
private fun SkipEffect(side: Int, point: Offset, progress: Animatable<Float, AnimationVector1D>, modifier: Modifier) {
    val accent = MaterialTheme.colorScheme.primary
    val ground = MaterialTheme.colorScheme.surface
    BoxWithConstraints(modifier) {
        val top = with(LocalDensity.current) { point.y.toDp() } - EFFECT_SIZE / 2
        val start = if (side < 0) 8.dp else maxWidth - EFFECT_SIZE - 8.dp
        Column(
            Modifier.offset(start, top).size(EFFECT_SIZE).graphicsLayer { alpha = skipAlpha(progress.value) }.drawBehind {
                // ジャケットが白くても黒くても読めるように、後ろだけをぼんやり地の色にする
                drawCircle(Brush.radialGradient(0.4f to ground.copy(alpha = 0.88f), 1f to Color.Transparent))
                val spread = 1f - (1f - (progress.value / 0.85f).coerceAtMost(1f)).pow(3)
                drawCircle(accent, size.minDimension / 2 * (0.35f + 0.65f * spread), alpha = 0.9f * (1f - spread), style = Stroke(1.5.dp.toPx()))
            },
            verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Canvas(Modifier.size(44.dp, 14.dp).graphicsLayer { scaleX = if (side < 0) -1f else 1f }) {
                val arrow = 7.dp.toPx()
                repeat(3) { i ->
                    val wave = ((progress.value * MARK_MS - i * 100) / 450f).coerceIn(0f, 1f)
                    val x = 4.dp.toPx() + i * (arrow + 7.dp.toPx())
                    val path = Path().apply {
                        moveTo(x, 0f)
                        lineTo(x + arrow, size.height / 2)
                        lineTo(x, size.height)
                    }
                    drawPath(path, accent, 0.25f + 0.75f * sin(wave * PI).toFloat(), Stroke(2.dp.toPx(), cap = StrokeCap.Round))
                }
            }
            Text(if (side < 0) "−10" else "+10", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        }
    }
}
