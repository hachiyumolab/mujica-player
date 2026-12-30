package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// 曲の一覧の上に、アルバムやアーティストを横に並べた棚。「すべて表示」で、折り返した一覧に開く

internal val SHELF_TILE = 128.dp

internal class Shelf(val title: String, val tiles: List<ShelfTile>)

internal class ShelfTile(val title: String, val subtitle: String, val cover: Track?, val tracks: List<Track>, val page: Screen, val round: Boolean = false)

internal fun albumTile(album: Album, subtitle: String) = ShelfTile(album.title, subtitle, album.cover, album.tracks, Screen.AlbumPage(album.key))

internal fun LazyListScope.shelf(model: AppModel, screen: Screen, shelf: Shelf, columns: Int) {
    val key = screen to shelf.title
    val open = key in model.openShelves
    item(key = "shelf:${shelf.title}") {
        SectionTitle(shelf.title) {
            if (shelf.tiles.size > columns) TextButton(onClick = { model.toggleShelf(key) }) { Text(if (open) "折りたたむ" else "すべて表示") }
        }
    }
    if (open) items(shelf.tiles.chunked(columns)) { row ->
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            row.forEach { ShelfTileView(model, it, Modifier.weight(1f)) }
            repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
        }
    } else item(key = "row:${shelf.title}") {
        LazyRow(state = model.listState(key), contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            items(shelf.tiles) { ShelfTileView(model, it, Modifier.width(SHELF_TILE)) }
        }
    }
}

@Composable
private fun ShelfTileView(model: AppModel, tile: ShelfTile, modifier: Modifier) {
    val actions = LocalActions.current
    val cover = Covers.of(model.baseUrl, tile.cover, 480)
    Tile(
        tile.title, tile.subtitle, cover, { model.open(tile.page) }, modifier,
        art = if (tile.round) ({ Cover(cover, it, corner = SHELF_TILE) }) else null,
        menu = { groupMenu(actions, tile.tracks) },
    )
}
