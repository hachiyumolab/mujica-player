package com.hachiyumolab.mujica

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal data class PlaybackRequest(val tracks: List<Track>, val index: Int, val allSongs: Boolean = false) {
    companion object {
        // 参照切れを除いても、タップした行の位置を保つ。同じ曲が複数ある場合も行で判断する。
        fun from(tracks: List<Track>, selected: Int, savedIds: Set<String>, allSongs: Boolean = false): PlaybackRequest? {
            if (selected !in tracks.indices) return null
            val playable = tracks.withIndex().filter { (_, track) -> !track.sourceMissing || track.id in savedIds }
            val index = playable.indexOfFirst { it.index == selected }
            if (index == -1) return null
            return PlaybackRequest(playable.map { it.value }, index, allSongs)
        }
    }
}

internal data class RestoredPlayback(val tracks: List<Track>, val index: Int, val position: Long, val allSongs: Set<Int>)

internal data class ResumeQueue(
    val ids: List<String>,
    val index: Int,
    val position: Long,
    val allSongs: Set<Int> = emptySet(), // 全曲の一覧から自動で入った曲の位置。手で追加した曲は含めない。
) {
    // 一部だけ復元して元のキューを上書きしない。
    fun resolve(available: Map<String, Track>): RestoredPlayback? {
        val tracks = ids.map { available[it] ?: return null }
        val current = tracks.getOrNull(index) ?: return null
        val maxPosition = current.durationMs.takeIf { it > 0 } ?: Long.MAX_VALUE
        return RestoredPlayback(tracks, index, position.coerceIn(0L, maxPosition), allSongs)
    }

    // 通知やイヤホンの「再生」では、見つからない曲があっても、残りの曲で続きを流す
    fun resolveAvailable(available: Map<String, Track>): RestoredPlayback? {
        val kept = ids.indices.filter { ids[it] in available }
        if (kept.isEmpty()) return null
        val current = kept.indexOf(index)
        return ResumeQueue(
            kept.map(ids::get),
            if (current >= 0) current else kept.count { it < index } % kept.size,
            if (current >= 0) position else 0L,
            kept.indices.filter { kept[it] in allSongs }.toSet(),
        ).resolve(available)
    }

    fun encode(): String = JSONObject()
        .put("ids", JSONArray(ids))
        .put("index", index)
        .put("position", position)
        .put("allSongs", JSONArray(allSongs.toList()))
        .toString()

    companion object {
        fun decode(text: String): ResumeQueue? {
            return try {
                val snapshot = JSONObject(text)
                val ids = snapshot.getJSONArray("ids")
                val index = snapshot.getInt("index")
                if (index !in 0 until ids.length()) return null
                val tracks = List(ids.length()) { ids.opt(it) as? String ?: return null }
                if (tracks.any(String::isBlank)) return null
                val allSongs = snapshot.optJSONArray("allSongs")?.let { items ->
                    (0 until items.length()).mapNotNull { items.optInt(it, -1).takeIf { i -> i in tracks.indices } }.toSet()
                }.orEmpty()
                ResumeQueue(tracks, index, snapshot.getLong("position").coerceAtLeast(0L), allSongs)
            } catch (_: JSONException) {
                null
            }
        }
    }
}

// 今の曲を残し、削除する曲のまとまりを末尾から返す。前の曲の削除で後ろの番号がずれないようにする。
internal fun shuffleRemovalRanges(count: Int, current: Int, exclude: (Int) -> Boolean): List<IntRange> = buildList {
    var end = count
    for (index in count - 1 downTo -1) {
        if (index >= 0 && index != current && exclude(index)) continue
        if (index + 1 < end) add(index + 1 until end)
        end = index
    }
}
