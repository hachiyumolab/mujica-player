package com.hachiyumolab.mujica

// プレイリストの曲の並び（曲の ID の並び）を組み替える。通信はしないので、そのままテストできる。
object PlaylistOrder {

    // a と b の位置を入れ替える。どちらかが並びに無いときは、並びをそのまま返す。
    // 同じ ID が複数あるときは、最初に出てくる位置を入れ替える。
    fun swap(ids: List<String>, a: String, b: String): List<String> {
        val i = ids.indexOf(a)
        val j = ids.indexOf(b)
        if (i < 0 || j < 0 || i == j) return ids
        return ids.toMutableList().also {
            it[i] = b
            it[j] = a
        }
    }

    // 外した曲を、外す前（before）に直前にあった曲の後ろへ戻す。直前の曲がどれも無ければ、先頭に入れる。
    fun restore(ids: List<String>, before: List<String>, id: String): List<String> {
        if (id in ids || id !in before) return ids
        val previous = before.take(before.indexOf(id)).lastOrNull { it in ids }
        val at = previous?.let { ids.indexOf(it) + 1 } ?: 0
        return ids.take(at) + id + ids.drop(at)
    }
}
