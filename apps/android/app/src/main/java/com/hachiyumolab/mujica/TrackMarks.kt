package com.hachiyumolab.mujica

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray
import org.json.JSONObject

internal enum class TrackMark(val wireKey: String, val legacyKey: String, val label: String) {
    FAVORITE("like", "favorite", "いいね"),
    DISLIKE("dislike", "dislike", "イマイチ"),
    STAR("star", "star", "お気に入り"),

    fun actionLabel(selected: Boolean) = if (selected) "${label}を外す" else if (this == STAR) "お気に入りにする" else "${label}を付ける"
}

// 旧版でいいねとお気に入りの両方が付いていた曲は、お気に入りとして表示する。
// イマイチとの競合は操作時刻で決める。同時刻はお気に入り、イマイチ、いいねの順にする。
internal fun resolveTrackMark(likeAt: Long?, dislikeAt: Long?, starAt: Long?): TrackMark? {
    if (starAt != null && (dislikeAt == null || maxOf(starAt, likeAt ?: Long.MIN_VALUE) >= dislikeAt)) return TrackMark.STAR
    if (dislikeAt != null && (likeAt == null || dislikeAt >= likeAt)) return TrackMark.DISLIKE
    return TrackMark.FAVORITE.takeIf { likeAt != null }
}

// 同じ曲の ID・音源ハッシュに付いた評価を、一つの操作時刻で更新する。
internal fun ratingChanges(keys: List<String>, selected: TrackMark?, memory: JSONObject, at: Long): List<ListeningRecord> =
    TrackMark.entries.flatMap { kind ->
        keys.map { key ->
            val value = if (kind == selected && key == keys.first()) memory else null
            ListeningRecord(kind.wireKey, key, value, at)
        }
    }

private data class MarkState(val record: ListeningRecord, val dirty: Boolean)

internal class TrackMarks(context: Context, baseUrl: String, private val onChanged: () -> Unit) {
    private val preferences = context.getSharedPreferences("track_marks", Context.MODE_PRIVATE)
    private val scope = baseUrl.trim().trimEnd('/')
    private val storage = "sync:$scope"
    private val records = readRecords()
    private val legacy = TrackMark.entries.associateWith { kind ->
        preferences.getStringSet(legacyKey(kind), emptySet()).orEmpty().toMutableSet()
    }

    var revision by mutableStateOf(0)
        private set

    private fun legacyKey(kind: TrackMark) = "${kind.legacyKey}:$scope"
    private fun recordKey(kind: String, key: String) = kind to key

    private fun readRecords(): MutableMap<Pair<String, String>, MarkState> {
        val stored = preferences.getString(storage, null) ?: return mutableMapOf()
        return runCatching {
            val array = JSONArray(stored)
            (0 until array.length()).associate { index ->
                val item = array.getJSONObject(index)
                val record = ListeningRecord.decode(item)
                recordKey(record.kind, record.key) to MarkState(record, item.getBoolean("dirty"))
            }.toMutableMap()
        }.getOrElse { mutableMapOf() }
    }

    private fun persist() {
        val saved = JSONArray(records.values.map { it.record.encode().put("dirty", it.dirty) })
        val editor = preferences.edit().putString(storage, saved.toString())
        legacy.forEach { (kind, keys) -> editor.putStringSet(legacyKey(kind), keys.toSet()) }
        editor.apply()
        revision++
    }

    private fun trackKeys(track: Track) =
        listOfNotNull(track.contentHash?.takeIf(String::isNotBlank)?.let { "hash:$it" }, "id:${track.id}")

    // 同じ音源の ID とハッシュのうち、新しい解除を古い印で打ち消さない。
    private fun activeAt(kind: TrackMark, keys: List<String>): Long? {
        var added: Long? = null
        var removed: Long? = null
        for (key in keys) {
            val record = records[recordKey(kind.wireKey, key)]?.record
            if (record == null) {
                if (key in legacy.getValue(kind)) added = maxOf(added ?: 0L, 0L)
            } else if (record.value == null) {
                removed = maxOf(removed ?: Long.MIN_VALUE, record.at)
            } else {
                added = maxOf(added ?: Long.MIN_VALUE, record.at)
            }
        }
        return added?.takeIf { it >= (removed ?: Long.MIN_VALUE) }
    }

    fun rating(track: Track): TrackMark? {
        revision // Compose に端末内の操作とサーバーからの反映を通知する。
        val keys = trackKeys(track)
        return resolveTrackMark(activeAt(TrackMark.FAVORITE, keys), activeAt(TrackMark.DISLIKE, keys), activeAt(TrackMark.STAR, keys))
    }

    fun contains(kind: TrackMark, track: Track): Boolean = rating(track) == kind

    fun toggle(kind: TrackMark, track: Track) {
        val keys = trackKeys(track)
        val selected = kind.takeUnless { rating(track) == kind }
        // 一つの評価を選んだら、ほかの評価を同じ時刻で解除する。
        // まだ受信していない別端末の古い印も、解除されたことが伝わるように記録する。
        val latest = TrackMark.entries.maxOf { mark ->
            keys.maxOf { key -> records[recordKey(mark.wireKey, key)]?.record?.at ?: 0L }
        }
        val at = maxOf(System.currentTimeMillis(), latest + 1)
        for (record in ratingChanges(keys, selected, track.syncMemory(), at)) {
            records[recordKey(record.kind, record.key)] = MarkState(record, true)
        }
        for (mark in TrackMark.entries) legacy.getValue(mark).removeAll(keys.toSet())
        persist()
        onChanged()
    }

    // 同期前からある印は、サーバー側で後から外された印を復活させないように時刻 0 で送る。
    fun migrate(catalog: Collection<Track>) {
        if (legacy.values.all { it.isEmpty() }) return
        var changed = false
        for (track in catalog) {
            for (kind in TrackMark.entries) {
                for (key in trackKeys(track)) {
                    if (!legacy.getValue(kind).remove(key)) continue
                    val id = recordKey(kind.wireKey, key)
                    records.putIfAbsent(id, MarkState(ListeningRecord(kind.wireKey, key, track.syncMemory(), 0L), true))
                    changed = true
                }
            }
        }
        if (changed) persist()
    }

    fun select(kind: TrackMark, catalog: Collection<Track>): List<Track> {
        val order = records[recordKey("order", kind.wireKey)]?.record?.value as? JSONArray
        val ranks = if (order == null) emptyMap() else buildMap {
            for (index in 0 until order.length()) (order.opt(index) as? String)?.let { put(it, index) }
        }
        return catalog.filter { contains(kind, it) }
            .distinctBy { trackKeys(it).first() }
            .sortedBy { track -> trackKeys(track).mapNotNull(ranks::get).minOrNull() ?: Int.MAX_VALUE }
    }

    fun pending(): List<ListeningRecord> = records.values.filter { it.dirty }.map { it.record }

    fun applyExchange(sent: List<ListeningRecord>, received: List<ListeningRecord>) {
        val acknowledgements = sent.associateBy { recordKey(it.kind, it.key) }
        var changed = false
        for (record in received) {
            if (record.kind != "order" && TrackMark.entries.none { it.wireKey == record.kind }) continue
            val id = recordKey(record.kind, record.key)
            val current = records[id]
            if (current?.dirty == true && current.record !== acknowledgements[id] && current.record.at > record.at) continue
            if (current != null && !current.dirty && current.record.at > record.at) continue
            records[id] = MarkState(record, false)
            changed = changed || current == null || current.dirty || current.record.at != record.at || current.record.value?.toString() != record.value?.toString()
        }
        for ((id, record) in acknowledgements) {
            val current = records[id] ?: continue
            if (current.dirty && current.record === record) {
                records[id] = current.copy(dirty = false)
                changed = true
            }
        }
        if (changed) persist()
    }
}
