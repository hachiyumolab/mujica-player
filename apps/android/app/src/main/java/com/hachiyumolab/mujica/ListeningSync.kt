package com.hachiyumolab.mujica

import android.content.Context
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

internal data class ListeningRecord(val kind: String, val key: String, val value: Any?, val at: Long) {
    fun encode(): JSONObject = JSONObject()
        .put("kind", kind)
        .put("key", key)
        .put("value", value ?: JSONObject.NULL)
        .put("at", at)

    companion object {
        fun decode(json: JSONObject) = ListeningRecord(
            json.getString("kind"), json.getString("key"),
            json.opt("value").takeUnless { it == JSONObject.NULL }, json.getLong("at"),
        )
    }
}

internal data class ListeningPage(val sequence: Long, val more: Boolean, val changes: List<ListeningRecord>) {
    companion object {
        fun decode(text: String): ListeningPage {
            val json = JSONObject(text)
            val records = json.getJSONArray("changes")
            return ListeningPage(json.getLong("seq"), json.getBoolean("more"),
                List(records.length()) { ListeningRecord.decode(records.getJSONObject(it)) })
        }
    }
}

internal fun Track.syncMemory(): JSONObject = JSONObject()
    .put("id", id)
    .put("contentHash", contentHash)
    .put("title", displayTitle)
    .put("artist", artist.orEmpty())
    .put("album", album.orEmpty())
    .put("albumArtist", albumArtist)
    .put("genre", genre)

// 画面と再生サービスで同じ未送信記録を処理するため、送信と反映を直列に行う。
private val listeningExchange = Mutex()
private const val LISTENING_SYNC_PREFS = "listening_sync"
private const val LISTENING_BATCH_SIZE = 250

internal fun listeningRequest(cursor: Long, changes: List<ListeningRecord>): JSONObject =
    JSONObject().put("since", cursor)
        .put("accepts", JSONArray(listOf("dislike", "rating", "season")))
        .put("changes", JSONArray(changes.map(ListeningRecord::encode)))

// 受け取る種類（accepts）を増やしたら、この名前も変える。前の版が受け取らずに進めた位置を使わず、初めから同期し直すため。
internal fun listeningCursorKey(baseUrl: String) = "rating-season:$baseUrl"

// 画面の同期は履歴と印の両方を反映してから、全体の受信位置を進める。
internal suspend fun syncListening(context: Context, baseUrl: String, marks: TrackMarks, catalog: Collection<Track>) =
    listeningExchange.withLock {
        val preferences = context.getSharedPreferences(LISTENING_SYNC_PREFS, Context.MODE_PRIVATE)
        val cursorKey = listeningCursorKey(baseUrl)
        var cursor = preferences.getLong(cursorKey, 0)
        marks.migrate(catalog)
        while (true) {
            val markChanges = marks.pending().take(LISTENING_BATCH_SIZE)
            val historyChanges = PlaybackHistory.pending(context, baseUrl).take(LISTENING_BATCH_SIZE)
            val request = listeningRequest(cursor, markChanges + historyChanges)
            val page = MujicaApi.exchangeListening(baseUrl, request)
            PlaybackHistory.applyExchange(context, baseUrl, historyChanges, page.changes)
            marks.applyExchange(markChanges, page.changes)
            preferences.edit().putLong(cursorKey, page.sequence).apply()
            cursor = page.sequence
            if (!page.more && markChanges.size < LISTENING_BATCH_SIZE && historyChanges.size < LISTENING_BATCH_SIZE) break
        }
    }

// 再生サービスは送信した履歴への応答だけを反映する。ほかの変更は次の画面同期で受け取る。
internal suspend fun uploadPendingPlaybackHistory(context: Context, baseUrl: String) {
    listeningExchange.withLock {
        val pending = PlaybackHistory.pending(context, baseUrl).take(LISTENING_BATCH_SIZE)
        if (pending.isEmpty()) return@withLock
        val cursor = context.getSharedPreferences(LISTENING_SYNC_PREFS, Context.MODE_PRIVATE).getLong(listeningCursorKey(baseUrl), 0)
        val page = MujicaApi.exchangeListening(baseUrl, listeningRequest(cursor, pending))
        val sentIds = pending.mapTo(mutableSetOf()) { it.key }
        val replies = page.changes.filter { it.kind == "listen" && it.key in sentIds }
        PlaybackHistory.applyExchange(context, baseUrl, pending, replies)
    }
}
