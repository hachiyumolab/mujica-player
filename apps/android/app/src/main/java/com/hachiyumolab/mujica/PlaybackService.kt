package com.hachiyumolab.mujica

import android.app.NotificationManager
import android.content.BroadcastReceiver
import kotlinx.coroutines.withContext
import com.google.common.util.concurrent.SettableFuture
import androidx.media3.session.MediaButtonReceiver
import androidx.media3.session.DefaultMediaNotificationProvider
import android.content.Context
import android.content.Intent
import android.app.PendingIntent
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaLibraryService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.IOException

// 再生の本体。画面を消しても、別のアプリを使っていても、ここで再生を続ける（バックグラウンド再生）。
// ロック画面や通知の再生操作も、MediaSession を通じてこのサービスに届く。
// 通知やロック画面から開いたときに、再生画面を見せるための目印
internal const val OPEN_PLAYER = "mujica.open.player"

// アプリを閉じたあとに、通知やイヤホンの「再生」を受け取る。続きを流せる曲が無ければ、サービスを起こさない
@OptIn(UnstableApi::class)
class ResumeButtonReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val scope = ConnectionSettings.baseUrl(context).ifBlank { DEVICE_MUSIC_SCOPE }
        if (PlaybackResume.read(context, scope) != null) MediaButtonReceiver().onReceive(context, intent)
    }
}

class PlaybackService : MediaLibraryService() {

    private var session: MediaLibrarySession? = null
    private var resume: PlaybackResume? = null
    private var history: PlaybackHistoryRecorder? = null
    private var crossfade: PlaybackCrossfade? = null
    private val historyUploads = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var historyUploadJob: Job? = null

    private val historyUploadListener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
                PlaybackAudioSettings.updatePlaying(player.isPlaying)
            }
            if (events.contains(Player.EVENT_IS_PLAYING_CHANGED) || events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)) {
                scheduleHistoryUpload(player)
            }
        }
    }

    private fun scheduleHistoryUpload(player: Player) {
        historyUploadJob?.cancel()
        val baseUrl = player.currentMediaItem?.mediaMetadata?.extras?.getString(HISTORY_SCOPE)
            ?.takeIf { it.isNotBlank() && it == ConnectionSettings.baseUrl(this) } ?: return
        historyUploadJob = historyUploads.launch {
            // 履歴の記録を先に書き込ませ、停止時にも最後の変更を一度送る。
            delay(1_000)
            do {
                if (baseUrl != ConnectionSettings.baseUrl(this@PlaybackService)) break
                try {
                    uploadPendingPlaybackHistory(this@PlaybackService, baseUrl)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // 通信できない間は未送信の記録を残し、再生中か次に画面を開いたときに再試行する。
                }
                if (!player.isPlaying) break
                delay(20_000)
            } while (player.isPlaying)
        }
    }

    // 音量補正などの音声処理を差し込むため、Media3 の試験的な API（独自の Renderer）を使う
    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        // 音声の種類を「音楽」にして、通話などほかの音との取り合いを正しく扱う
        PlaybackAudioSettings.load(this)
        NetworkStatus.watch(this)
        val player = ExoPlayer.Builder(this, PlaybackRenderers(this))
            .setMediaSourceFactory(DefaultMediaSourceFactory(this).setLoadErrorHandlingPolicy(PlaybackRetry))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            // イヤホンを抜いたときは自動で止める
            .setHandleAudioBecomingNoisy(true)
            // 音が途切れている間に端末が眠ると、つなぎ直せなくなる
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player.addAnalyticsListener(object : AnalyticsListener {
            override fun onLoadError(
                eventTime: AnalyticsListener.EventTime,
                loadEventInfo: LoadEventInfo,
                mediaLoadData: MediaLoadData,
                error: IOException,
                wasCanceled: Boolean,
            ) {
                // 前の曲の失敗が遅れて届いたときに、端末にある曲を飛ばさない
                if (player.playbackState != Player.STATE_BUFFERING || player.currentMediaItem?.onDevice == true) return
                // 圏外なら、端末にある次の曲へ進む。1 曲も無ければ、つながるまで待つ
                val next = if (NetworkStatus.offline.value) player.nextOnDevice() else null
                if (next != null) player.seekToDefaultPosition(next) else PlaybackRetry.reconnecting.value = true
            }

            override fun onPlaybackStateChanged(eventTime: AnalyticsListener.EventTime, state: Int) {
                PlaybackRetry.reconnecting.value = false
            }
        })
        history = PlaybackHistoryRecorder(this, player)
        player.addListener(historyUploadListener)
        resume = PlaybackResume(this, player)
        val shuffle = PlaybackShuffle(player)
        val mixer = PlaybackCrossfade(this, player)
        crossfade = mixer
        historyUploads.launch {
            PlaybackAudioSettings.crossfadeEnabled.collect(mixer::setEnabled)
        }
        // 通知やロック画面の再生情報を押すと、再生画面を開く
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(OPEN_PLAYER, true)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        setMediaNotificationProvider(DefaultMediaNotificationProvider(this).apply { setSmallIcon(R.drawable.ic_notification) })
        session = MediaLibrarySession.Builder(this, player, object : MediaLibrarySession.Callback {
                // 操作できるのは、このアプリと、端末の通知・イヤホン・車などの信頼された相手だけにする
                override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo) =
                    if (controller.isTrusted || controller.packageName == packageName) super.onConnect(session, controller)
                    else MediaSession.ConnectionResult.reject()

                override fun onPlaybackResumption(mediaSession: MediaSession, controller: MediaSession.ControllerInfo) =
                    SettableFuture.create<MediaSession.MediaItemsWithStartPosition>().also { result ->
                        historyUploads.launch {
                            val queue = runCatching { lastQueue() }.getOrNull()
                            if (queue != null) result.set(queue)
                            else result.setException(IllegalStateException("続きを再生できる曲がありません"))
                        }
                    }

                override fun onAddMediaItems(
                    mediaSession: MediaSession,
                    controller: MediaSession.ControllerInfo,
                    mediaItems: MutableList<MediaItem>,
                ) = super.onAddMediaItems(mediaSession, controller, mediaItems).also {
                    shuffle.insertNext = mediaItems.firstOrNull()?.mediaMetadata?.extras?.getBoolean(QUEUED_NEXT) == true
                }
            })
            .setSessionActivity(openApp)
            .build()
    }

    // 前に聴いていたキューと位置。画面が無くても、端末に残した一覧から作る
    @OptIn(UnstableApi::class)
    private suspend fun lastQueue(): MediaSession.MediaItemsWithStartPosition? {
        val baseUrl = ConnectionSettings.baseUrl(this)
        val snapshot = PlaybackResume.read(this, baseUrl.ifBlank { DEVICE_MUSIC_SCOPE }) ?: return null
        val saved = OfflineStore.savedTracks(this) + DeviceMusic.list(this)
        val catalog = withContext(Dispatchers.IO) { CatalogCache.read(this@PlaybackService, baseUrl) }
        val available = saved.associateBy { it.id } + catalog.filterNot { it.sourceMissing }.associateBy { it.id }
        val queue = snapshot.resolveAvailable(available) ?: return null
        return MediaSession.MediaItemsWithStartPosition(queue.mediaItems(this, baseUrl), queue.index, queue.position)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    // 再生していないときにタスクを消されたら、サービスも止める（残り続けないように）
    @OptIn(UnstableApi::class)
    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = session?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            // 通知を消すと、端末が「続きから再生」のカードに切り替える
            getSystemService(NotificationManager::class.java).cancel(DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID)
            stopSelf()
        }
    }

    override fun onDestroy() {
        historyUploads.cancel()
        PlaybackAudioSettings.updatePlaying(false)
        crossfade?.release()
        crossfade = null
        session?.player?.removeListener(historyUploadListener)
        resume?.release()
        resume = null
        history?.release()
        history = null
        session?.run {
            player.release()
            release()
        }
        session = null
        super.onDestroy()
    }
}
