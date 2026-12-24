package com.hachiyumolab.mujica

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import kotlinx.coroutines.CancellationException

// 一曲の歌詞。result が null の間は読み込み中で、中身が null なら歌詞の無い曲
internal class Lyrics {
    var result by mutableStateOf<Result<String?>?>(null)
    var attempt by mutableStateOf(0)
        private set
    val scroll = ScrollState(0) // 曲が替わったら、先頭から見せる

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
internal fun LyricsText(lyrics: Lyrics?, modifier: Modifier = Modifier) {
    val result = lyrics?.result
    val text = result?.getOrNull()
    Box(modifier.fillMaxWidth()) {
        when {
            lyrics != null && result == null -> CircularProgressIndicator(Modifier.align(Alignment.Center))
            lyrics != null && text != null -> Text(
                text,
                Modifier.fillMaxWidth().fadingEdges(24.dp).verticalScroll(lyrics.scroll).padding(24.dp),
                style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold),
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

// 上下の端で文字が途中で切れて見えないように、薄くする（黒と透明は、残す濃さを表すだけで画面には出ない）
private fun Modifier.fadingEdges(edge: Dp) = graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
    drawContent()
    val stop = edge.toPx() / size.height
    drawRect(
        Brush.verticalGradient(0f to Color.Transparent, stop to Color.Black, 1f - stop to Color.Black, 1f to Color.Transparent),
        blendMode = BlendMode.DstIn,
    )
}
