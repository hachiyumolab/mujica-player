package com.hachiyumolab.mujica

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ShuffleOrder
import kotlin.random.Random

// シャッフルの順番。再生中の曲から始めて、残りの曲をすべて再生する。
// Media3 の標準の順番では、始めた曲より前に並んだ曲が再生されず、「次に再生」で足した曲も次に来ない。

// シャッフルで隣り合わせたくない度合い。同じアーティストが 2、同じアルバムが 1（情報の無い曲どうしは 0）
internal data class Spreadable(val artist: String? = null, val album: String? = null) {
    fun closeness(other: Spreadable) =
        (if (!artist.isNullOrEmpty() && artist == other.artist) 2 else 0) + (if (!album.isNullOrEmpty() && album == other.album) 1 else 0)
}

// 再生中の曲を先頭にし、残りをばらばらに並べる。同じアーティストやアルバムは、なるべく続けない（デスクトップの queue.ts と同じ決まり）。
internal fun shuffledFrom(current: Int, items: List<Spreadable>, random: Random = Random): List<Int> {
    fun near(a: Int, b: Int?) = if (b == null) 0 else items[a].closeness(items[b])
    val order = mutableListOf(current)
    val held = mutableListOf<Int>()
    for (i in (items.indices - current).shuffled(random)) (if (near(i, order.last()) > 0) held else order).add(i)
    // 抜き出した曲を、いちばん離せるすき間へ戻す。探し始める場所も乱数で決め、前のほうに集めない
    for (x in held) {
        val from = random.nextInt(order.size)
        var best = Int.MAX_VALUE
        var place = 0
        for (k in order.indices) {
            val at = (from + k) % order.size + 1 // 先頭（再生中の曲）の前には入れない
            val next = order.getOrNull(at)
            val cost = near(x, order[at - 1]) + near(x, next) - near(order[at - 1], next)
            if (cost < best) { best = cost; place = at }
            if (best <= 0) break
        }
        order.add(place, x)
    }
    return order
}

// at 番目に count 曲を足したあとの順番。after は直前に再生する曲（足す前の番号）で、無ければ最後に置く
internal fun insertIntoShuffle(order: List<Int>, at: Int, count: Int, after: Int?): List<Int> {
    val place = if (after == null) order.size else order.indexOf(after) + 1
    val shifted = order.map { if (it >= at) it + count else it }
    return shifted.take(place) + (at until at + count) + shifted.drop(place)
}

internal fun removeFromShuffle(order: List<Int>, from: Int, to: Int): List<Int> =
    order.filter { it !in from until to }.map { if (it >= to) it - (to - from) else it }

@OptIn(UnstableApi::class)
internal class PlaybackShuffle(private val player: ExoPlayer) : Player.Listener {
    // 次に足す曲を、再生中の曲のすぐあとに置くか
    var insertNext = false
    private var replaced = false // キューが丸ごと入れ替わったか

    init {
        player.setShuffleOrder(Order(emptyList()))
        player.addListener(this)
    }

    override fun onEvents(player: Player, events: Player.Events) {
        val turnedOn = events.contains(Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED)
        if (!player.shuffleModeEnabled || player.mediaItemCount == 0 || !(turnedOn || replaced)) return
        replaced = false
        val items = List(player.mediaItemCount) { index ->
            val data = player.getMediaItemAt(index).mediaMetadata
            Spreadable(data.artist?.toString().takeIf { it != UNKNOWN }, data.albumTitle?.toString())
        }
        this.player.setShuffleOrder(Order(shuffledFrom(player.currentMediaItemIndex, items)))
    }

    private inner class Order(private val order: List<Int>) : ShuffleOrder {
        override fun getLength() = order.size
        override fun getNextIndex(index: Int) = order.getOrElse(order.indexOf(index) + 1) { C.INDEX_UNSET }
        override fun getPreviousIndex(index: Int) = order.getOrElse(order.indexOf(index) - 1) { C.INDEX_UNSET }
        override fun getFirstIndex() = order.firstOrNull() ?: C.INDEX_UNSET
        override fun getLastIndex() = order.lastOrNull() ?: C.INDEX_UNSET
        override fun cloneAndClear() = Order(emptyList())
        override fun cloneAndRemove(indexFrom: Int, indexToExclusive: Int) = Order(removeFromShuffle(order, indexFrom, indexToExclusive))
        override fun cloneAndInsert(insertionIndex: Int, insertionCount: Int): ShuffleOrder {
            if (order.isEmpty()) replaced = true
            val after = if (insertNext && order.isNotEmpty()) player.currentMediaItemIndex else null
            return Order(insertIntoShuffle(order, insertionIndex, insertionCount, after))
        }
    }
}
