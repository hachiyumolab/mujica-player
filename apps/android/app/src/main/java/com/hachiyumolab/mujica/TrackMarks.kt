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
    STAR("star", "star", "お気に入り");

    fun actionLabel(selected: Boolean) = if (selected) "${label}を外す" else if (this == STAR) "お気に入りにする" else "${label}を付ける"
}

// いいねとイマイチは、どちらか一方だけ付く。お気に入りは、どちらとも一緒に付けられる。
internal fun exclusiveMarks(kind: TrackMark): List<TrackMark> =
    if (kind == TrackMark.STAR) listOf(kind) else listOf(TrackMark.FAVORITE, TrackMark.DISLIKE)

// 付いている印。いいねとイマイチの競合は操作時刻で決め、同時刻はイマイチにする。
internal fun resolveTrackMarks(likeAt: Long?, dislikeAt: Long?, starAt: Long?): Set<TrackMark> = buildSet {
    if (dislikeAt != null && (likeAt == null || dislikeAt >= likeAt)) add(TrackMark.DISLIKE)
    else if (likeAt != null) add(TrackMark.FAVORITE)
    if (starAt != null) add(TrackMark.STAR)
}

// 同じ曲の ID・音源ハッシュに付いた印と、一緒には付かない印を、一つの操作時刻で更新する。
internal fun markChanges(keys: List<String>, kind: TrackMark, on: Boolean, memory: JSONObject, at: Long): List<ListeningRecord> =
    exclusiveMarks(kind).flatMap { mark ->
        keys.map { key -> ListeningRecord(mark.wireKey, key, if (on && mark == kind && key == keys.first()) memory else null, at) }
    }

// スターと季節の調整は、一曲（季節の調整は、季節ごとに一曲）に一つの値を持つ記録
private const val RATING = "rating"
private const val SEASON = "season"
private val SYNCED_KINDS = TrackMark.entries.mapTo(hashSetOf("order", RATING, SEASON)) { it.wireKey }
internal const val MAX_STARS = 5

// 同じ曲を指すキー。音源のハッシュがあれば先頭にし、新しい記録はそのキーで残す（PWA と同じ）
internal fun trackKeys(track: Track): List<String> =
    listOfNotNull(track.contentHash?.takeIf(String::isNotBlank)?.let { "hash:$it" }, "id:${track.id}")

// 同じ曲の記録が ID とハッシュの両方に残っていたら、新しいほうを使う。消した記録と同時刻なら、値を残す
internal fun newestValue(records: List<ListeningRecord>): JSONObject? =
    records.maxWithOrNull(compareBy({ it.at }, { it.value != null }))?.value as? JSONObject

// 値を先頭のキーに書く。ほかのキーに残っていた値は消す
internal fun valueChanges(kind: String, keys: List<String>, value: JSONObject?, at: Long, holds: (String) -> Boolean): List<ListeningRecord> =
    keys.filterIndexed { index, key -> index == 0 || holds(key) }
        .map { key -> ListeningRecord(kind, key, value.takeIf { key == keys.first() }, at) }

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

    fun of(track: Track): Set<TrackMark> {
        revision // Compose に端末内の操作とサーバーからの反映を通知する。
        val keys = trackKeys(track)
        return resolveTrackMarks(activeAt(TrackMark.FAVORITE, keys), activeAt(TrackMark.DISLIKE, keys), activeAt(TrackMark.STAR, keys))
    }

    fun contains(kind: TrackMark, track: Track): Boolean = kind in of(track)

    fun toggle(kind: TrackMark, track: Track) {
        val keys = trackKeys(track)
        val on = !contains(kind, track)
        val marks = exclusiveMarks(kind)
        // いいねとイマイチは、片方を付けたら、もう片方を同じ時刻で解除する。
        // まだ受信していない別端末の古い印も、解除されたことが伝わるように記録する。
        val latest = marks.maxOf { mark ->
            keys.maxOf { key -> records[recordKey(mark.wireKey, key)]?.record?.at ?: 0L }
        }
        val at = maxOf(System.currentTimeMillis(), latest + 1)
        for (record in markChanges(keys, kind, on, track.syncMemory(), at)) {
            records[recordKey(record.kind, record.key)] = MarkState(record, true)
        }
        for (mark in marks) legacy.getValue(mark).removeAll(keys.toSet())
        persist()
        onChanged()
    }

    private fun latest(kind: String, keys: List<String>): JSONObject? =
        newestValue(keys.mapNotNull { records[recordKey(kind, it)]?.record })

    private fun write(kind: String, keys: List<String>, value: JSONObject?) {
        fun current(key: String) = records[recordKey(kind, key)]?.record
        val at = maxOf(System.currentTimeMillis(), keys.maxOf { current(it)?.at ?: 0L } + 1)
        for (record in valueChanges(kind, keys, value, at) { current(it)?.value != null }) {
            records[recordKey(kind, record.key)] = MarkState(record, true)
        }
        persist()
        onChanged()
    }

    // 付いているスターの数（0 は付いていない）
    fun stars(track: Track): Int {
        revision
        return latest(RATING, trackKeys(track))?.optInt("stars")?.coerceIn(0, MAX_STARS) ?: 0
    }

    // 付いている数をもう一度選ぶと外れる
    fun setStars(track: Track, stars: Int) = write(
        RATING, trackKeys(track),
        if (stars == stars(track)) null else JSONObject().put("track", track.syncMemory()).put("stars", stars),
    )

    // 季節の曲に足した曲・外した曲。別のスレッドでも読めるように、写しを渡す
    fun seasonRecords(): Map<String, ListeningRecord> {
        revision
        return records.filterKeys { it.first == SEASON }.map { (id, state) -> id.second to state.record }.toMap()
    }

    // 季節の曲に足す・外す。mode が null なら、調整をやめて自動に戻す
    fun setSeason(season: String, track: Track, mode: String?) = write(
        SEASON, trackKeys(track).map { "$season|$it" },
        mode?.let { JSONObject().put("season", season).put("mode", it).put("track", track.syncMemory()) },
    )

    fun clearSeasons(keys: List<String>) = keys.forEach { write(SEASON, listOf(it), null) }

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
            if (record.kind !in SYNCED_KINDS) continue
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
