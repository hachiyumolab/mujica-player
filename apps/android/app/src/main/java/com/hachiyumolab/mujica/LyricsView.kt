package com.hachiyumolab.mujica

import android.os.SystemClock
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.session.MediaController
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

// 一曲の歌詞。result が null の間は読み込み中で、中身が null なら歌詞の無い曲
internal class Lyrics {
    var result by mutableStateOf<Result<String?>?>(null)
    var attempt by mutableStateOf(0)
        private set
    val scroll = ScrollState(0) // 曲が替わったら、先頭から見せる
    val list = LazyListState() // 時刻付きの歌詞のスクロール

    fun retry() {
        result = null
        attempt++
    }
}

// 再生画面を開いている間に、曲の歌詞をサーバーから読む。端末だけにある曲は null
@Composable
internal fun rememberLyrics(model: AppModel, track: Track?): Lyrics? {
    val endpoint = model.baseUrl
    if (track == null || track.deviceUri != null || endpoint.isBlank()) return null
    val lyrics = remember(endpoint, track.id) { Lyrics() }
    LaunchedEffect(lyrics, lyrics.attempt) {
        lyrics.result = try {
            Result.success(MujicaApi.lyrics(endpoint, track.id))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
    return lyrics
}

@Composable
internal fun LyricsText(lyrics: Lyrics?, controller: MediaController, modifier: Modifier = Modifier) {
    val result = lyrics?.result
    val text = result?.getOrNull()
    val lines = remember(text) { text?.let(::parseLrc) }
    Box(modifier.fillMaxWidth()) {
        when {
            lyrics != null && result == null -> CircularProgressIndicator(Modifier.align(Alignment.Center))
            lyrics != null && lines != null -> TimedLyrics(lyrics.list, lines, controller)
            lyrics != null && text != null -> Text(
                text,
                Modifier.fillMaxWidth().fadingEdges(24.dp).verticalScroll(lyrics.scroll).padding(24.dp),
                style = lyricsStyle(),
            )
            else -> Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val failed = result?.isFailure == true
                Text(
                    if (failed) "歌詞を読み込めませんでした。" else "この曲には歌詞がありません。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (failed) OutlinedButton(onClick = { lyrics?.retry() }) { Text("再試行") }
            }
        }
    }
}

@Composable
private fun lyricsStyle() = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold)

// 手でスクロールしたあと、この間は自動で追いかけない（PWA と同じ）
private const val FOLLOW_AGAIN_MS = 4000L

// 時刻付きの歌詞：歌っている行を強調して上から 3 分の 1 に保ち、行を押すとそこから再生する
@Composable
private fun TimedLyrics(list: LazyListState, lines: List<LyricLine>, controller: MediaController) {
    var active by remember(lines) { mutableIntStateOf(-1) }
    var draggedAt by remember(list) { mutableLongStateOf(-FOLLOW_AGAIN_MS) }
    LaunchedEffect(controller, lines) {
        while (true) { // 再生位置のバーと同じ間隔で、位置を読む
            val position = controller.currentPosition
            active = lines.indexOfLast { it.time <= position }
            delay(250)
        }
    }
    LaunchedEffect(list) {
        list.interactionSource.interactions.collect { if (it is DragInteraction) draggedAt = SystemClock.uptimeMillis() }
    }
    LaunchedEffect(active) {
        if (active >= 0 && SystemClock.uptimeMillis() - draggedAt >= FOLLOW_AGAIN_MS) {
            list.animateScrollToItem(active, -list.layoutInfo.viewportSize.height / 3)
        }
    }
    LazyColumn(Modifier.fillMaxSize().fadingEdges(24.dp), state = list, contentPadding = PaddingValues(24.dp)) {
        itemsIndexed(lines) { index, line ->
            Text(
                line.text,
                Modifier.fillMaxWidth().clickable(enabled = line.text.isNotEmpty()) {
                    draggedAt = -FOLLOW_AGAIN_MS // 選んだ行は、すぐに追いかける
                    controller.seekTo(line.time)
                    controller.play()
                },
                color = if (index == active) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                style = lyricsStyle(),
            )
        }
    }
}

internal data class LyricLine(val time: Long, val text: String) // time はミリ秒

private val stamp = Regex("\\[(\\d+):(\\d{1,2})(?:[.:](\\d+))?\\]")
private val timedRow = Regex("^\\s*((?:\\[\\d+:\\d{1,2}(?:[.:]\\d+)?\\]\\s*)+)(.*)$")
private val wordStamp = Regex("<\\d+:\\d{1,2}(?:[.:]\\d+)?>")
private val offsetTag = Regex("^\\[offset:\\s*([+-]?\\d+)\\s*\\]", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE))

// LRC を時刻順の行にする。時刻が 1 つも無ければ null（PWA の lyricsText.ts と同じ）
internal fun parseLrc(text: String): List<LyricLine>? {
    val offset = offsetTag.find(text)?.groupValues?.get(1)?.toLongOrNull() ?: 0L // 正なら、歌詞を早く出す
    return text.split("\n").flatMap { row ->
        val (stamps, body) = timedRow.find(row)?.destructured ?: return@flatMap emptyList()
        val words = body.replace(wordStamp, "").trim()
        stamp.findAll(stamps).map {
            val (minutes, seconds, fraction) = it.destructured
            val millis = minutes.toLong() * 60_000 + seconds.toLong() * 1000 + fraction.padEnd(3, '0').take(3).toLong()
            LyricLine((millis - offset).coerceAtLeast(0L), words)
        }.toList()
    }.sortedBy { it.time }.ifEmpty { null }
}

// 上下の端で文字が途中で切れて見えないように、薄くする（黒と透明は、残す濃さを表すだけで画面には出ない）
private fun Modifier.fadingEdges(edge: Dp) = graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
    drawContent()
    val stop = edge.toPx() / size.height
    drawRect(
        Brush.verticalGradient(0f to Color.Transparent, stop to Color.Black, 1f - stop to Color.Black, 1f to Color.Transparent),
        blendMode = BlendMode.DstIn,
    )
}
