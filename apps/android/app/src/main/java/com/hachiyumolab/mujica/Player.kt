package com.hachiyumolab.mujica

import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player

// 再生キューの作り方と、キューへの足し方。

// 利用者が「次に再生」「キューに追加」で足した曲の目印
internal const val QUEUED_BY_USER = "mujica.queue.user"
// そのうち、「次に再生」で足した曲の目印（シャッフル中の順番を決めるため）
internal const val QUEUED_NEXT = "mujica.queue.next"
// 全曲の一覧から自動でキューに入った曲の目印。手で足した曲には付けない。
internal const val QUEUED_ALL_SONGS = "mujica.queue.all_songs"

// 保存済みの音声を優先し、通知と再生画面に同じ曲情報を渡す。
internal fun mediaItem(
    context: Context,
    baseUrl: String,
    track: Track,
    queued: Boolean = false,
    next: Boolean = false,
    allSongs: Boolean = false,
): MediaItem {
    val artwork = Covers.of(baseUrl, track, 480)?.takeIf { it.startsWith("http") }
    return MediaItem.Builder()
        .setMediaId(track.id)
        .setUri(track.deviceUri ?: OfflineStore.sourceFor(context, baseUrl, track))
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(track.displayTitle)
                .setArtist(track.displayArtist)
                .setAlbumTitle(track.album)
                .setArtworkUri(artwork?.let(Uri::parse))
                .setExtras(Bundle().apply {
                    putString(HISTORY_SCOPE, if (track.deviceUri == null) baseUrl.ifBlank { DEVICE_MUSIC_SCOPE } else DEVICE_MUSIC_SCOPE)
                    putString(HISTORY_ALBUM_ARTIST, track.albumArtist ?: track.artist)
                    putString(HISTORY_CONTENT_HASH, track.contentHash)
                    putBoolean(QUEUED_BY_USER, queued)
                    putBoolean(QUEUED_NEXT, next)
                    putBoolean(QUEUED_ALL_SONGS, allSongs)
                })
                .build(),
        )
        .build()
}

internal fun RestoredPlayback.mediaItems(context: Context, baseUrl: String): List<MediaItem> =
    tracks.mapIndexed { index, track -> mediaItem(context, baseUrl, track, allSongs = index in allSongs) }

// 表示中の一覧を、選んだ曲を開始位置にして再生する。
internal fun Player.playList(
    context: Context,
    baseUrl: String,
    list: List<Track>,
    index: Int,
    shuffle: Boolean = false,
    allSongs: Boolean = false,
) {
    if (list.isEmpty()) return
    shuffleModeEnabled = shuffle
    val start = if (shuffle) list.indices.random() else index.coerceIn(0, list.lastIndex)
    setMediaItems(list.map { mediaItem(context, baseUrl, it, allSongs = allSongs) }, start, 0L)
    prepare()
    play()
}

// 全曲のキューに対してシャッフルをオンにする時だけ、自動で入ったイマイチの曲を除く。
// Media3 ではキューから除くため、オフに戻した時には除外済みの曲を追加し直さない。
internal fun Player.toggleShuffle(disliked: (String) -> Boolean) {
    val enable = !shuffleModeEnabled
    if (enable && currentMediaItemIndex in 0 until mediaItemCount && isCommandAvailable(Player.COMMAND_CHANGE_MEDIA_ITEMS)) {
        val ranges = shuffleRemovalRanges(mediaItemCount, currentMediaItemIndex) { index ->
            val item = getMediaItemAt(index)
            val extras = item.mediaMetadata.extras
            extras != null && extras.getBoolean(QUEUED_ALL_SONGS) && !extras.getBoolean(QUEUED_BY_USER) && disliked(item.mediaId)
        }
        for (range in ranges) removeMediaItems(range.first, range.last + 1)
    }
    shuffleModeEnabled = enable
}

// これから再生する中に、利用者が足した曲があるか（あれば、置き換える前に確かめる）
internal fun Player.hasQueuedByUser(): Boolean {
    if (mediaItemCount == 0) return false
    fun after(index: Int) = currentTimeline.getNextWindowIndex(index, Player.REPEAT_MODE_OFF, shuffleModeEnabled).takeIf { it != C.INDEX_UNSET }
    return generateSequence(after(currentMediaItemIndex), ::after)
        .any { getMediaItemAt(it).mediaMetadata.extras?.getBoolean(QUEUED_BY_USER) == true }
}

internal val MediaItem.onDevice: Boolean get() = localConfiguration?.uri?.scheme?.startsWith("http") == false

// 今の曲より後ろにあって、通信しなくても聴ける最初の曲
internal fun Player.nextOnDevice(): Int? {
    fun after(index: Int) = currentTimeline.getNextWindowIndex(index, Player.REPEAT_MODE_OFF, shuffleModeEnabled).takeIf { it != C.INDEX_UNSET }
    return generateSequence(after(currentMediaItemIndex), ::after)
        .firstOrNull { getMediaItemAt(it).onDevice }
}

internal fun Player.addToQueue(context: Context, baseUrl: String, tracks: List<Track>, next: Boolean) {
    if (tracks.isEmpty()) return
    val items = tracks.map { mediaItem(context, baseUrl, it, queued = true, next = next) }
    val empty = mediaItemCount == 0
    if (next && !empty) addMediaItems((currentMediaItemIndex + 1).coerceIn(0, mediaItemCount), items) else addMediaItems(items)
    if (empty) {
        prepare()
        play()
    }
}
