package com.hachiyumolab.mujica

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import kotlinx.coroutines.delay

private const val HOLD_STEP_MS = 5_000L
private const val HOLD_INTERVAL_MS = 350L
private const val END_MARGIN_MS = 1_000L

// 曲の末尾より手前に止める。すでに終端付近にいるときは、進む操作で後ろに戻さない。
internal fun holdSeekTarget(position: Long, duration: Long, forward: Boolean): Long? {
    if (position < 0 || duration <= 0) return null
    return if (forward) {
        val remaining = (duration - END_MARGIN_MS).coerceAtLeast(0L) - position
        if (remaining > 0) position + minOf(remaining, HOLD_STEP_MS) else null
    } else {
        if (position > 0) (position - HOLD_STEP_MS).coerceAtLeast(0L) else null
    }
}

// 押したときの曲にだけシークする。連続する同じ曲も、キュー内の位置で区別する。
private fun MediaController.seekStep(index: Int, item: MediaItem, forward: Boolean): Boolean {
    if (currentMediaItemIndex != index || currentMediaItem != item ||
        !isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
    ) return false
    val target = holdSeekTarget(currentPosition, duration, forward) ?: return false
    seekTo(target)
    return true
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun TrackTransportButton(
    controller: MediaController?,
    state: PlaybackState,
    forward: Boolean,
    modifier: Modifier = Modifier,
    iconSize: Dp = 24.dp,
) {
    val canSkip = controller != null && if (forward) state.canNext else state.canPrevious
    val canSeek = controller != null && state.item != null && state.canSeek
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    var repeating by remember(controller, state.index, state.item) { mutableStateOf(false) }
    val label = if (forward) "次の曲" else "前の曲"

    LaunchedEffect(controller, state.index, state.item, pressed, repeating) {
        if (!pressed) {
            repeating = false
            return@LaunchedEffect
        }
        val item = state.item ?: return@LaunchedEffect
        if (!repeating || controller == null) return@LaunchedEffect
        val listener = object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                // 1 曲リピートなど、曲と位置が変わらない切り替えでも長押しを止める。
                repeating = false
            }
        }
        controller.addListener(listener)
        try {
            while (pressed && repeating) {
                delay(HOLD_INTERVAL_MS)
                if (!pressed || !repeating || !controller.seekStep(state.index, item, forward)) break
            }
        } finally {
            controller.removeListener(listener)
        }
    }

    // 通常のボタンと同じクリックや読み上げを使う。読み上げからの早送り・早戻しは 1 回分だけ動かす。
    val colors = IconButtonDefaults.iconButtonColors()
    val longClick: (() -> Unit)? = if (canSeek) {
        {
            repeating = controller?.let { player ->
                state.item?.let { player.seekStep(state.index, it, forward) }
            } == true && pressed
        }
    } else null
    Box(
        modifier
            .minimumInteractiveComponentSize()
            .size(40.dp)
            .clip(CircleShape)
            .combinedClickable(
                enabled = canSkip || canSeek,
                role = Role.Button,
                onClickLabel = label,
                onClick = {
                    if (canSkip) {
                        if (forward) controller?.seekToNext() else controller?.seekToPrevious()
                    }
                },
                onLongClickLabel = if (forward) "早送り" else "早戻し",
                onLongClick = longClick,
                interactionSource = interactionSource,
                indication = androidx.compose.foundation.LocalIndication.current,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            if (forward) MujicaIcons.Next else MujicaIcons.Previous,
            label,
            Modifier.size(iconSize),
            tint = if (canSkip || canSeek) LocalContentColor.current else colors.disabledContentColor,
        )
    }
}
