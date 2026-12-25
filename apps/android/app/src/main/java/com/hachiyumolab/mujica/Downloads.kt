package com.hachiyumolab.mujica

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import org.json.JSONException
import org.json.JSONObject

// 曲のダウンロード。アプリを閉じても続け、通知に進み具合と「中止」を出す

// 残りの曲と、済んだ数。残りが無くなったら終わり
internal data class DownloadQueue(
    val endpoint: String,
    val tracks: List<Track>,
    val total: Int = tracks.size,
    val failed: Int = 0,
    val failure: String? = null,
) {
    val finished: Int get() = total - tracks.size
    val saved: Int get() = finished - failed

    // 途中で足した曲は、同じ続きに入れる
    fun plus(added: List<Track>): DownloadQueue {
        val waiting = tracks.mapTo(HashSet()) { it.id }
        val fresh = added.filter { it.id !in waiting }
        return copy(tracks = tracks + fresh, total = total + fresh.size)
    }

    fun next(error: String?): DownloadQueue =
        copy(tracks = tracks.drop(1), failed = failed + if (error == null) 0 else 1, failure = error ?: failure)

    fun result(): String =
        if (failed == 0) "$saved 曲をダウンロードしました" else "$failed 曲をダウンロードできませんでした：$failure"

    fun encode(): String = JSONObject()
        .put("endpoint", endpoint).put("tracks", MujicaApi.tracksToJsonText(tracks))
        .put("total", total).put("failed", failed).put("failure", failure).toString()

    companion object {
        fun decode(text: String): DownloadQueue? = try {
            val saved = JSONObject(text)
            DownloadQueue(
                saved.getString("endpoint"), MujicaApi.parseTrackPage(saved.getString("tracks")).items,
                saved.getInt("total"), saved.getInt("failed"), if (saved.has("failure")) saved.getString("failure") else null,
            ).takeIf { it.tracks.isNotEmpty() }
        } catch (_: JSONException) {
            null
        }
    }
}

internal object Downloads {
    private val current = MutableStateFlow<DownloadQueue?>(null)
    val queue: StateFlow<DownloadQueue?> = current

    // 結果を画面で知らせる相手。アプリを開いていない間は無いので、通知で知らせる
    var onScreen: ((String) -> Unit)? = null

    private fun store(context: Context) = context.getSharedPreferences("downloads", Context.MODE_PRIVATE)

    // 画面のスレッドからだけ変える。アプリごと終わっても続けられるように、残りの曲を端末に覚える
    fun update(context: Context, queue: DownloadQueue?) {
        current.value = queue
        store(context).edit().putString("queue", queue?.takeIf { it.tracks.isNotEmpty() }?.encode()).apply()
    }

    fun add(context: Context, endpoint: String, tracks: List<Track>) {
        val running = current.value?.takeIf { it.endpoint == endpoint }
        update(context, running?.plus(tracks) ?: DownloadQueue(endpoint, tracks))
        ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java))
    }

    // 端末やアプリが途中で終わっていたら、残りから続ける
    fun resume(context: Context) {
        if (restore(context) != null) ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java))
    }

    fun restore(context: Context): DownloadQueue? {
        if (current.value == null) current.value = store(context).getString("queue", null)?.let(DownloadQueue::decode)
        return current.value
    }

    fun cancel(context: Context) {
        context.startService(Intent(context, DownloadService::class.java).setAction(DownloadService.CANCEL))
    }
}

class DownloadService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var job: Job? = null
    private val notifications get() = getSystemService(NotificationManager::class.java)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == CANCEL) {
            job?.cancel()
            finish("ダウンロードを中止しました", notify = false)
            return START_NOT_STICKY
        }
        notifications.createNotificationChannel(NotificationChannel(CHANNEL, "ダウンロード", NotificationManager.IMPORTANCE_LOW))
        val queue = Downloads.restore(this)
        try {
            ServiceCompat.startForeground(this, PROGRESS_ID, progress(queue), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } catch (_: IllegalStateException) {
            // アプリを開いていないと始められないことがある。残りは覚えてあるので、次に開いたときに続ける
            stopSelf()
            return START_NOT_STICKY
        }
        if (queue == null) finish(null, notify = false)
        else if (job?.isActive != true) job = scope.launch { run() }
        return START_STICKY
    }

    private suspend fun run() {
        while (true) {
            val queue = Downloads.queue.value ?: return
            val track = queue.tracks.firstOrNull() ?: return finish(queue.result(), notify = true)
            notifications.notify(PROGRESS_ID, progress(queue))
            val error = try {
                OfflineStore.save(this, queue.endpoint, track)
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                friendlyError(e)
            }
            // 保存している間に曲が足されていることがあるので、今の残りから先頭を外す
            Downloads.queue.value?.let { Downloads.update(this, it.next(error)) }
        }
    }

    private fun finish(message: String?, notify: Boolean) {
        Downloads.update(this, null)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        val onScreen = Downloads.onScreen
        if (message != null && onScreen != null) onScreen(message)
        else if (message != null && notify) notifications.notify(RESULT_ID, base(message).setAutoCancel(true).build())
        stopSelf()
    }

    private fun base(title: String) = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(title)
        .setContentIntent(
            PendingIntent.getActivity(
                this, 1, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ),
        )

    private fun progress(queue: DownloadQueue?): Notification = base("ダウンロード中").apply {
        setOngoing(true)
        setOnlyAlertOnce(true)
        if (queue != null) {
            setContentText("${queue.finished} / ${queue.total} 曲")
            setProgress(queue.total, queue.finished, false)
        }
        val cancel = Intent(this@DownloadService, DownloadService::class.java).setAction(CANCEL)
        addAction(0, "中止", PendingIntent.getService(this@DownloadService, 2, cancel, PendingIntent.FLAG_IMMUTABLE))
    }.build()

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val CANCEL = "mujica.download.cancel"
        private const val CHANNEL = "downloads"
        private const val PROGRESS_ID = 2001
        private const val RESULT_ID = 2002
    }
}
