package com.hachiyumolab.mujica

import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.drawBehind
import android.media.MediaRouter2
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import kotlinx.coroutines.delay

// 通知やロック画面からの操作も、同じセッションの変更として画面に反映する。
internal data class PlaybackState(
    val item: MediaItem? = null,
    val index: Int = -1,
    val queue: List<QueuedTrack> = emptyList(),
    val playWhenReady: Boolean = false,
    val canEditQueue: Boolean = false,
    val canSeek: Boolean = false,
    val canPrevious: Boolean = false,
    val canNext: Boolean = false,
    val canShuffle: Boolean = false,
    val shuffled: Boolean = false,
    val canRepeat: Boolean = false,
    val repeatMode: Int = Player.REPEAT_MODE_OFF,
    val error: PlaybackException? = null,
    val loading: Boolean = false,
    val reconnecting: Boolean = false,
)

internal data class QueuedTrack(val index: Int, val item: MediaItem)

// プレーヤーが使う順序を表示する。リピート中も同じ曲は一度だけ表示する。
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun Player.playbackQueue(): List<QueuedTrack> {
    val timeline = currentTimeline
    val shuffle = shuffleModeEnabled
    return buildList {
        var index = timeline.getFirstWindowIndex(shuffle)
        while (index in 0 until timeline.windowCount && size < timeline.windowCount) {
            add(QueuedTrack(index, getMediaItemAt(index)))
            index = timeline.getNextWindowIndex(index, Player.REPEAT_MODE_OFF, shuffle)
        }
    }
}

private fun Player.playbackSnapshot(queue: List<QueuedTrack>) = PlaybackState(
    item = currentMediaItem,
    index = currentMediaItemIndex,
    queue = queue,
    playWhenReady = playWhenReady && playbackState != Player.STATE_ENDED,
    canEditQueue = isCommandAvailable(Player.COMMAND_CHANGE_MEDIA_ITEMS),
    canSeek = isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM),
    canPrevious = isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS),
    canNext = isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT),
    canShuffle = isCommandAvailable(Player.COMMAND_SET_SHUFFLE_MODE),
    shuffled = shuffleModeEnabled,
    canRepeat = isCommandAvailable(Player.COMMAND_SET_REPEAT_MODE),
    repeatMode = repeatMode,
    error = playerError,
    loading = playWhenReady && playbackState == Player.STATE_BUFFERING && playerError == null,
)

@Composable
internal fun rememberPlaybackState(controller: MediaController?): PlaybackState {
    val reconnecting by PlaybackRetry.reconnecting.collectAsState()
    var state by remember(controller) {
        mutableStateOf(controller?.let { it.playbackSnapshot(it.playbackQueue()) } ?: PlaybackState())
    }
    DisposableEffect(controller) {
        val listener = object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                val queue = if (events.contains(Player.EVENT_TIMELINE_CHANGED) ||
                    events.contains(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED)
                ) player.playbackQueue() else state.queue
                state = player.playbackSnapshot(queue)
            }
        }
        controller?.addListener(listener)
        onDispose { controller?.removeListener(listener) }
    }
    return state.copy(reconnecting = reconnecting && state.loading)
}

private const val OPEN_SWIPE_DP = 40f // ミニプレーヤーを、これだけ上へ払ったら再生画面を開く（PWA と同じ）

// 画面の下の小さなプレーヤー。曲が無いときは出さない
@Composable
internal fun MiniPlayer(model: AppModel, controller: MediaController?, state: PlaybackState, modifier: Modifier = Modifier) {
    val item = state.item ?: return
    val density = LocalDensity.current.density
    var up by remember { mutableFloatStateOf(0f) }
    // 横へ払うと曲送り、上へ払うと再生画面を開く
    TrackSwipeArea(
        controller,
        modifier.fillMaxWidth().draggable(
            rememberDraggableState { up -= it },
            Orientation.Vertical,
            onDragStarted = { up = 0f },
            onDragStopped = { if (up >= OPEN_SWIPE_DP * density) model.playerOpen = true },
        ),
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surfaceContainer,
            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        ) {
            Row(
                Modifier.clickable(onClickLabel = "再生画面を開く") { model.playerOpen = true }.padding(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TrackLabel(model, item, state)
                TrackTransportButton(controller, state, forward = false)
                PlayPauseButton(controller, state, 44.dp)
                TrackTransportButton(controller, state, forward = true)
            }
        }
    }
}

// 小さなジャケットと、曲名・アーティスト。再生できないときは、アーティストの代わりに知らせる
@Composable
private fun RowScope.TrackLabel(model: AppModel, item: MediaItem, state: PlaybackState) {
    Cover(artworkOf(model, item, 160), Modifier.size(46.dp))
    Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
        Text(item.title(), style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            when {
                state.error != null -> "再生できませんでした"
                state.reconnecting -> "再接続しています…"
                else -> item.mediaMetadata.artist?.toString().orEmpty()
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (state.error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

// 再生中の曲のジャケット。曲の一覧にあれば、画面の大きさに合う画像を頼む
private fun artworkOf(model: AppModel, item: MediaItem, size: Int): String? =
    Covers.of(model.baseUrl, model.byId[item.mediaId], size) ?: item.mediaMetadata.artworkUri?.toString()

@Composable
internal fun PlaybackScreen(
    model: AppModel,
    controller: MediaController?,
    state: PlaybackState,
    drag: Modifier, // 指で下げて閉じる操作。一覧や歌詞をスクロールする所では使わない
    modifier: Modifier = Modifier,
) {
    var showQueue by rememberSaveable { mutableStateOf(false) }
    val item = state.item
    val context = LocalContext.current
    val lyrics = rememberLyrics(model, item?.let { model.byId[it.mediaId] })
    val panel = showQueue || model.lyricsOpen // ジャケットの代わりに、再生キューか歌詞を見せている
    val closePanel = {
        showQueue = false
        model.lyricsOpen = false
    }
    androidx.activity.compose.BackHandler(enabled = panel) { closePanel() }

    Column(modifier.fillMaxSize()) {
        Row(drag.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { if (panel) closePanel() else model.playerOpen = false }) {
                Icon(MujicaIcons.Down, if (showQueue) "再生キューを閉じる" else if (panel) "歌詞を閉じる" else "再生画面を閉じる")
            }
            if (panel && !showQueue && item != null) TrackLabel(model, item, state) else Text(
                if (showQueue) "再生キュー" else "",
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleMedium,
            )
            // 対応端末では、システムの小窓でイヤホンやスピーカーを切り替える
            if (Build.VERSION.SDK_INT >= 34 && item != null) {
                IconButton(onClick = { MediaRouter2.getInstance(context).showSystemOutputSwitcher() }) {
                    Icon(MujicaIcons.Speaker, "出力先")
                }
            }
        }
        if (item == null || controller == null) {
            EmptyState("再生していません", "曲を選ぶと再生します")
            return@Column
        }
        if (showQueue) {
            Queue(model, controller, state, Modifier.weight(1f))
            Controls(model, controller, state, Modifier.padding(bottom = 12.dp))
        } else if (model.lyricsOpen) {
            LyricsPanel(model, controller, state, lyrics, Modifier.weight(1f))
        } else {
            TrackSwipeArea(controller, Modifier.weight(1f).fillMaxWidth().then(drag)) {
                NowPlaying(model, controller, state, item, lyrics, Modifier.fillMaxSize()) { showQueue = true }
            }
        }
    }
}

// 歌詞と、再生の操作。横向きでは、操作を右に置いて歌詞の高さを残す
@Composable
private fun LyricsPanel(model: AppModel, controller: MediaController, state: PlaybackState, lyrics: Lyrics?, modifier: Modifier) {
    val controls = @Composable {
        PlaybackSeekBar(controller, state)
        Controls(model, controller, state, Modifier.padding(bottom = 12.dp))
    }
    BoxWithConstraints(modifier.fillMaxWidth()) {
        if (maxWidth > maxHeight) {
            Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                LyricsText(lyrics, controller, Modifier.weight(1f).fillMaxHeight())
                Column(Modifier.weight(1f)) { controls() }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                LyricsText(lyrics, controller, Modifier.weight(1f))
                controls()
            }
        }
    }
}

@Composable
private fun NowPlaying(
    model: AppModel,
    controller: MediaController,
    state: PlaybackState,
    item: MediaItem,
    lyrics: Lyrics?,
    modifier: Modifier,
    openQueue: () -> Unit,
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        // 横向きや背の低い画面では、ジャケットを左に、操作を右に置く
        val wide = maxWidth > maxHeight
        val art: Dp = if (wide) min(maxHeight - 24.dp, maxWidth * 0.42f) else min(maxWidth - 48.dp, maxHeight * 0.48f)
        val cover = @Composable {
            Cover(artworkOf(model, item, 960), Modifier.sizeIn(maxWidth = art, maxHeight = art).aspectRatio(1f), corner = 12.dp, description = "ジャケット")
        }
        val details = @Composable { detailModifier: Modifier ->
            Column(detailModifier, horizontalAlignment = Alignment.CenterHorizontally) {
                TrackDetails(model, controller, state, item, lyrics, wide, openQueue)
            }
        }
        if (wide) {
            Row(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                SeekTapArea(controller) { cover() }
                Spacer(Modifier.width(16.dp))
                details(Modifier.weight(1f).verticalScroll(rememberScrollState()))
            }
        } else {
            // 操作の高さを先に取り、残りをジャケットに使う。それでも入らない画面では、操作をスクロールできる
            Column(
                Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                SeekTapArea(controller, Modifier.weight(1f, fill = false).fillMaxWidth()) { cover() }
                details(Modifier.fillMaxWidth().padding(top = 20.dp).verticalScroll(rememberScrollState()))
            }
        }
    }
}

@Composable
private fun TrackDetails(
    model: AppModel,
    controller: MediaController,
    state: PlaybackState,
    item: MediaItem,
    lyrics: Lyrics?,
    compact: Boolean, // 背の低い横画面。間を詰めて、1 画面に収める
    openQueue: () -> Unit,
) {
    val actions = LocalActions.current
    val track = model.byId[item.mediaId]
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    SeekTapArea(controller, Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                item.title(),
                Modifier.padding(horizontal = 24.dp),
                style = MaterialTheme.typography.titleLarge,
                textAlign = TextAlign.Center,
                maxLines = if (compact) 1 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            item.mediaMetadata.artist?.toString()?.takeIf(String::isNotBlank)?.let { artist ->
                Text(
                    artist,
                    Modifier
                        .clickable(enabled = track != null, onClickLabel = "アーティストを開く") {
                            track?.let { model.open(Screen.ArtistPage(artistNamesOf(it).first())) }
                        }
                        .padding(horizontal = 24.dp, vertical = if (compact) 0.dp else 4.dp),
                    style = if (compact) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.bodyLarge,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            item.mediaMetadata.albumTitle?.toString()?.takeIf(String::isNotBlank)?.let { album ->
                Text(
                    album,
                    Modifier
                        .clickable(enabled = track != null, onClickLabel = "アルバムを開く") {
                            track?.let { model.open(Screen.AlbumPage(it.albumKey)) }
                        }
                        .padding(horizontal = 24.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = muted,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
    if (state.reconnecting) {
        Text("再接続しています…", Modifier.padding(horizontal = 24.dp, vertical = 8.dp), style = MaterialTheme.typography.bodySmall)
    }
    state.error?.let { error ->
        Text(
            if (error.errorCode in 2000..2999) "音声を読み込めませんでした。接続を確認して、もう一度お試しください。" else "再生できませんでした。",
            Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            textAlign = TextAlign.Center,
        )
    }
    if (track != null && track.deviceUri == null) {
        if (compact) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                MarkButtons(model, track)
                TrackStars(model, track)
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) { MarkButtons(model, track) }
            TrackStars(model, track)
        }
    }
    PlaybackSeekBar(controller, state)
    Controls(model, controller, state)
    Row(Modifier.padding(vertical = if (compact) 0.dp else 8.dp), horizontalArrangement = Arrangement.spacedBy(48.dp)) {
        IconButton(onClick = openQueue) { Icon(MujicaIcons.Queue, "再生キュー", tint = muted) }
        if (lyrics != null) {
            // 歌詞の無い曲だと分かったら、押せなくする
            IconButton(
                onClick = { model.lyricsOpen = true },
                enabled = lyrics.result?.let { it.isFailure || it.getOrNull() != null } ?: true,
                colors = IconButtonDefaults.iconButtonColors(contentColor = muted),
            ) { Icon(MujicaIcons.Lyrics, "歌詞") }
        }
        if (track != null && track.deviceUri == null && model.baseUrl.isNotBlank()) {
            IconButton(onClick = { actions.pickPlaylist(listOf(track)) }) { Icon(MujicaIcons.Add, "プレイリストに追加", tint = muted) }
        }
    }
}

// シャッフル・曲送り・再生・リピート
@Composable
private fun Controls(model: AppModel, controller: MediaController, state: PlaybackState, modifier: Modifier = Modifier) {
    val accent = MaterialTheme.colorScheme.primary
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        modifier.fillMaxWidth().padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.SpaceEvenly,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = {
            controller.toggleShuffle { id -> model.byId[id]?.let { model.isMarked(TrackMark.DISLIKE, it) } == true }
        }, enabled = state.canShuffle) {
            OnDot(state.shuffled) {
                Icon(MujicaIcons.Shuffle, if (state.shuffled) "シャッフル：オン" else "シャッフル：オフ", tint = if (state.shuffled) accent else muted)
            }
        }
        TrackTransportButton(controller, state, forward = false, modifier = Modifier.size(56.dp), iconSize = 34.dp)
        PlayPauseButton(controller, state, 68.dp)
        TrackTransportButton(controller, state, forward = true, modifier = Modifier.size(56.dp), iconSize = 34.dp)
        IconButton(
            onClick = {
                controller.repeatMode = when (state.repeatMode) {
                    Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
                    Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
                    else -> Player.REPEAT_MODE_OFF
                }
            },
            enabled = state.canRepeat,
        ) {
            OnDot(state.repeatMode != Player.REPEAT_MODE_OFF) {
                Icon(
                    if (state.repeatMode == Player.REPEAT_MODE_ONE) MujicaIcons.RepeatOne else MujicaIcons.Repeat,
                    when (state.repeatMode) {
                        Player.REPEAT_MODE_ONE -> "リピート：1 曲"
                        Player.REPEAT_MODE_ALL -> "リピート：すべて"
                        else -> "リピート：オフ"
                    },
                    tint = if (state.repeatMode == Player.REPEAT_MODE_OFF) muted else accent,
                )
            }
        }
    }
}

// オンのときは、色だけに頼らず、下に点を付ける
@Composable
private fun OnDot(on: Boolean, icon: @Composable () -> Unit) {
    val color = MaterialTheme.colorScheme.primary
    Box(
        Modifier.size(40.dp).drawBehind { if (on) drawCircle(color, 2.dp.toPx(), Offset(size.width / 2, size.height - 3.dp.toPx())) },
        contentAlignment = Alignment.Center,
    ) { icon() }
}

// 再生する順の一覧。再生中の曲は残し、手で並べ替えるのはシャッフルがオフのとき
@Composable
private fun Queue(model: AppModel, controller: MediaController, state: PlaybackState, modifier: Modifier) {
    val current = state.queue.indexOfFirst { it.index == state.index }
    val list = rememberLazyListState(current.coerceAtLeast(0))
    val context = LocalContext.current
    // 誤って消しても、元の場所に戻せるようにする
    fun remove(index: Int, item: MediaItem, upcomingOnly: Boolean) {
        if (!controller.removeQueuedTrack(index, item, upcomingOnly)) return
        model.notify("「${item.title()}」をキューから削除しました", model.byId[item.mediaId]?.let { track ->
            {
                val extras = item.mediaMetadata.extras
                controller.addMediaItem(
                    index.coerceAtMost(controller.mediaItemCount),
                    mediaItem(
                        context.applicationContext, model.baseUrl, track,
                        queued = extras?.getBoolean(QUEUED_BY_USER) == true,
                        next = extras?.getBoolean(QUEUED_NEXT) == true,
                        allSongs = extras?.getBoolean(QUEUED_ALL_SONGS) == true,
                    ),
                )
            }
        })
    }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val sorting = rememberQueueDrag(state.queue, current, list) { from, to ->
        val (index, item) = state.queue[from]
        controller.moveQueuedTrack(index, item, state.queue[to].index)
    }
    LazyColumn(modifier.fillMaxWidth(), state = list, contentPadding = PaddingValues(bottom = 8.dp)) {
        itemsIndexed(sorting.order, key = { _, entry -> entry.index }) { position, entry ->
            val (index, queued) = entry
            val playing = index == state.index
            val row: @Composable (Modifier) -> Unit = { rowModifier ->
                Row(
                    rowModifier
                        .fillMaxWidth()
                        .heightIn(min = 60.dp)
                        .background(if (playing) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f) else Color.Transparent)
                        .clickable(enabled = controller.isCommandAvailable(Player.COMMAND_SEEK_TO_MEDIA_ITEM), onClickLabel = "この曲を再生") {
                            if (controller.mediaItemCount > index && controller.getMediaItemAt(index) == queued) {
                                controller.seekToDefaultPosition(index)
                                if (controller.playerError != null) controller.prepare()
                                controller.play()
                            }
                        }
                        .padding(start = 16.dp, end = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Cover(artworkOf(model, queued, 160), Modifier.size(44.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 8.dp)) {
                        Text(
                            queued.title(),
                            color = if (playing) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            queued.mediaMetadata.artist?.toString().orEmpty(),
                            style = MaterialTheme.typography.bodySmall,
                            color = muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    if (state.canEditQueue && !playing) {
                        IconButton(
                            onClick = { remove(index, queued, false) },
                            modifier = Modifier.size(40.dp),
                        ) { Icon(MujicaIcons.Close, "キューから削除") }
                        if (!state.shuffled) QueueGrip(sorting, entry, queued.title())
                    }
                }
            }
            Box(Modifier.queueDragged(sorting, entry)) {
                // 次に再生する曲だけを左に払って取り除ける。今の曲・過去の曲は既存の操作に任せる。
                if (state.canEditQueue && current >= 0 && position > current) {
                    key(controller, index, queued) {
                        SwipeToRemoveQueuedTrack(
                            onRemove = { remove(index, queued, true) },
                            content = row,
                        )
                    }
                } else {
                    row(Modifier)
                }
            }
        }
    }
}

// 横に払ったときだけ削除の色を見せる。短い払いでは元に戻り、縦スクロールはいつも通り行える。
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SwipeToRemoveQueuedTrack(onRemove: () -> Unit, content: @Composable (Modifier) -> Unit) {
    val dismiss = rememberSwipeToDismissBoxState()
    LaunchedEffect(dismiss.currentValue) {
        if (dismiss.currentValue == SwipeToDismissBoxValue.EndToStart) {
            onRemove()
            // 削除の反映は再生セッションに任せ、表示の行に払いの状態を残さない。
            dismiss.reset()
        }
    }
    val swiping = dismiss.dismissDirection != SwipeToDismissBoxValue.Settled
    SwipeToDismissBox(
        state = dismiss,
        enableDismissFromStartToEnd = false,
        backgroundContent = {
            if (swiping) {
                Box(
                    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.error).padding(end = 20.dp),
                    contentAlignment = Alignment.CenterEnd,
                ) {
                    Icon(MujicaIcons.Close, null, tint = MaterialTheme.colorScheme.onError)
                }
            }
        },
    ) {
        content(if (swiping) Modifier.background(MaterialTheme.colorScheme.surface) else Modifier)
    }
}

// 曲送りや別の端末の操作が払いと重なっても、現在の曲や違う行を削除しない。
private fun Player.removeQueuedTrack(index: Int, item: MediaItem, upcomingOnly: Boolean): Boolean {
    if (!isCommandAvailable(Player.COMMAND_CHANGE_MEDIA_ITEMS) || currentMediaItemIndex == index ||
        index !in 0 until mediaItemCount || getMediaItemAt(index) != item
    ) return false
    if (upcomingOnly) {
        val queue = playbackQueue()
        val current = queue.indexOfFirst { it.index == currentMediaItemIndex }
        val target = queue.indexOfFirst { it.index == index }
        if (current < 0 || target <= current) return false
    }
    removeMediaItem(index)
    return true
}

private fun Player.moveQueuedTrack(index: Int, item: MediaItem, destination: Int) {
    if (shuffleModeEnabled || index !in 0 until mediaItemCount || destination !in 0 until mediaItemCount ||
        index == destination || currentMediaItemIndex == index || currentMediaItemIndex == destination || getMediaItemAt(index) != item
    ) return
    moveMediaItem(index, destination)
}

@Composable
private fun PlayPauseButton(controller: MediaController?, state: PlaybackState, size: Dp) {
    val playing = state.playWhenReady && state.error == null
    Box(Modifier.size(size), contentAlignment = Alignment.Center) {
        // 読み込んでいる間は、ボタンの周りに輪を回す
        if (state.loading) {
            CircularProgressIndicator(Modifier.requiredSize(size + 8.dp).semantics { contentDescription = "読み込み中" }, strokeWidth = 2.dp)
        }
        FilledIconButton(
            onClick = {
                controller?.let {
                    if (it.playWhenReady && it.playerError == null && it.playbackState != Player.STATE_ENDED) {
                        it.pause()
                    } else {
                        if (it.playerError != null) it.prepare()
                        if (it.playbackState == Player.STATE_ENDED) it.seekToDefaultPosition()
                        it.play()
                    }
                }
            },
            enabled = controller?.isCommandAvailable(Player.COMMAND_PLAY_PAUSE) == true,
            modifier = Modifier.size(size),
            shape = CircleShape,
        ) {
            Icon(if (playing) MujicaIcons.Pause else MujicaIcons.Play, if (playing) "一時停止" else "再生", Modifier.size(size * 0.5f))
        }
    }
}

@Composable
private fun PlaybackSeekBar(controller: MediaController, state: PlaybackState) {
    var position by remember(controller) { mutableLongStateOf(0L) }
    var duration by remember(controller) { mutableLongStateOf(0L) }
    var pendingSeek by remember(controller, state.index, state.item) { mutableStateOf<Float?>(null) }
    LaunchedEffect(controller, state.index, state.item) {
        // バックグラウンドでは既存の再生サービスが進み、詳細画面を開いている間だけ表示を更新する。
        while (true) {
            position = controller.currentPosition.coerceAtLeast(0L)
            duration = controller.duration.coerceAtLeast(0L)
            delay(250)
        }
    }
    val progress = if (duration > 0) (position.toDouble() / duration).toFloat().coerceIn(0f, 1f) else 0f
    val shown = pendingSeek ?: progress
    Slider(
        value = shown,
        onValueChange = { pendingSeek = it },
        onValueChangeFinished = {
            pendingSeek?.let { fraction ->
                val latestDuration = controller.duration
                if (latestDuration > 0 && controller.currentMediaItemIndex == state.index &&
                    controller.currentMediaItem == state.item &&
                    controller.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                ) {
                    val target = (fraction.toDouble() * latestDuration).toLong()
                    controller.seekTo(target)
                    position = target
                }
            }
            pendingSeek = null
        },
        enabled = state.canSeek && duration > 0,
        modifier = Modifier.padding(horizontal = 20.dp).semantics { contentDescription = "再生位置" },
    )
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(clockTime((shown.toDouble() * duration).toLong()), style = MaterialTheme.typography.bodySmall)
        Text(clockTime(duration), style = MaterialTheme.typography.bodySmall)
    }
}

private fun MediaItem.title(): String = mediaMetadata.title?.toString()?.takeIf(String::isNotBlank) ?: mediaId

