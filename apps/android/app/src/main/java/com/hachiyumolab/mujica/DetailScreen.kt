package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// アルバム・アーティスト・ジャンル・プレイリスト・印の中身。見出しと曲の一覧は、同じ形で見せる
@Composable
internal fun DetailScreen(model: AppModel, screen: Screen, modifier: Modifier = Modifier) {
    when (screen) {
        is Screen.AlbumPage -> {
            val album = model.albums.firstOrNull { it.key == screen.key }
            if (album == null) Gone(model, modifier) else Collection(
                model, screen, "アルバム", album.title, album.artist, album.tracks, modifier,
                art = { Cover(Covers.of(model.baseUrl, album.cover, 480), it, corner = 10.dp) },
                numbered = true,
            )
        }
        is Screen.ArtistPage -> {
            val group = model.artists.firstOrNull { it.name == screen.name }
            if (group == null) Gone(model, modifier) else Collection(
                model, screen, "アーティスト", group.name, null, group.tracks, modifier,
                shelves = remember(group, model.albums) {
                    val (own, guest) = albumsOfArtist(model.albums, group)
                    // 本人のアルバムには、同じ名前を並べずに、発売年を出す
                    listOf(
                        Shelf("アルバム", own.map { albumTile(it, it.year?.let { year -> "$year ・ ${it.tracks.size} 曲" } ?: "${it.tracks.size} 曲") }),
                        Shelf("参加作品", guest.map { albumTile(it, it.artist) }),
                    )
                },
                art = { Cover(Covers.of(model.baseUrl, group.cover, 480), it, corner = 56.dp) },
                subtitleOf = { it.album?.takeIf(String::isNotBlank) ?: it.displayArtist },
            )
        }
        is Screen.GenrePage -> {
            val group = model.genres.firstOrNull { it.name == screen.name }
            if (group == null) Gone(model, modifier) else Collection(
                model, screen, "ジャンル", group.name, null, group.tracks, modifier,
                shelves = remember(group, model.artists, model.albums) {
                    listOf(
                        Shelf("アーティスト", artistsWith(model.artists, group.tracks).map {
                            ShelfTile(it.name, "${it.tracks.size} 曲", it.cover, it.tracks, Screen.ArtistPage(it.name), round = true)
                        }),
                        Shelf("アルバム", albumsWith(model.albums, group.tracks).map { albumTile(it, it.artist) }),
                    )
                },
                art = { Cover(Covers.of(model.baseUrl, group.cover, 480), it, corner = 10.dp) },
            )
        }
        is Screen.MarkPage -> {
            model.marks.revision
            val tracks = model.marked(screen.kind)
            Collection(
                model, screen, "プレイリスト", screen.kind.label, null, tracks, modifier,
                art = { MarkArt(screen.kind, it) },
                empty = if (screen.kind == TrackMark.STAR) "お気に入りに追加した曲が、ここに表示されます。"
                else "${screen.kind.label}した曲が、ここに表示されます。",
            )
        }
        is Screen.SeasonPage -> {
            val pick = model.season
            if (pick == null) Gone(model, modifier, "まだ曲がありません", null) else Collection(
                model, screen, "季節の曲", pick.heading, null, pick.tracks, modifier,
                art = { Cover(Covers.of(model.baseUrl, coverTrack(pick.tracks), 480), it, corner = 10.dp) },
                rowMenu = { _, track -> listOf(MenuEntry("季節の曲から外す") { model.leaveSeason(track) }) },
            )
        }
        is Screen.PlaylistPage -> PlaylistDetail(model, screen, modifier)
        else -> Unit
    }
}

@Composable
private fun Gone(
    model: AppModel,
    modifier: Modifier,
    title: String = "見つかりません",
    description: String? = "移動または削除された可能性があります。",
) {
    Column(modifier.fillMaxSize()) {
        ScreenHeader("", onBack = { model.back() })
        if (model.loading) LibraryPlaceholder(model) else EmptyState(title, description)
    }
}

@Composable
private fun PlaylistDetail(model: AppModel, screen: Screen.PlaylistPage, modifier: Modifier) {
    val playlist = model.playlists.firstOrNull { it.id == screen.id }
    if (playlist == null) {
        Gone(model, modifier)
        return
    }
    var renaming by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    if (renaming) {
        NameDialog("名前を変更", playlist.name, "保存", { renaming = false }) { model.renamePlaylist(playlist.id, it); renaming = false }
    }
    if (deleting) {
        ConfirmDialog("プレイリストを削除しますか？", "「${playlist.name}」を削除します。曲はライブラリに残ります。", "削除", danger = true, { deleting = false }) {
            model.deletePlaylist(playlist)
        }
    }
    // 同じ曲が重なっていても 1 回だけ出す（行は曲の ID で見分けている）
    val ids = playlist.trackIds.distinct()
    val tracks = ids.mapNotNull { model.byId[it] }
    val missing = (ids - model.missing.mapTo(HashSet()) { it.id }).size - tracks.size
    val cover = coverTrack(tracks)
    Collection(
        model, screen, "プレイリスト", playlist.name, null, tracks, modifier,
        art = { Cover(Covers.of(model.baseUrl, cover, 480), it, corner = 10.dp, placeholder = MujicaIcons.Queue) },
        onAdd = { model.open(Screen.AddSongs(playlist.id)) },
        note = if (missing > 0 && !model.loading) "ライブラリにない $missing 曲は表示していません" else null,
        menu = listOf(
            MenuEntry("名前を変更") { renaming = true },
            MenuEntry("削除", danger = true) { deleting = true },
        ),
        rowMenu = { index, track ->
            val previous = tracks.getOrNull(index - 1)
            val next = tracks.getOrNull(index + 1)
            listOf(
                MenuEntry("上に移動", enabled = previous != null) { previous?.let { model.moveInPlaylist(playlist.id, track.id, it.id) } },
                MenuEntry("下に移動", enabled = next != null) { next?.let { model.moveInPlaylist(playlist.id, track.id, it.id) } },
                MenuEntry("プレイリストから削除") { model.removeFromPlaylist(playlist, track) },
            )
        },
    )
}

@Composable
private fun Collection(
    model: AppModel,
    screen: Screen,
    kind: String,
    title: String,
    owner: String?,
    tracks: List<Track>,
    modifier: Modifier,
    art: @Composable (Modifier) -> Unit,
    numbered: Boolean = false,
    empty: String? = null,
    note: String? = null,
    onAdd: (() -> Unit)? = null, // 曲を追加する画面を開く（プレイリストだけ）
    menu: List<MenuEntry> = emptyList(),
    rowMenu: (Int, Track) -> List<MenuEntry> = { _, _ -> emptyList() },
    subtitleOf: ((Track) -> String)? = null,
    shelves: List<Shelf> = emptyList(), // 曲の上に並べる棚（アーティストとジャンルのページ）
) {
    val actions = LocalActions.current
    val summary = listOfNotNull(owner, "${tracks.size} 曲", if (tracks.isEmpty()) null else totalTime(tracks)).joinToString(" ・ ")
    val discs = if (numbered) tracks.map { it.discNumber ?: 1 }.distinct() else emptyList()
    val blank = tracks.isEmpty() && note == null // 何も無いときは、案内の中に「曲を追加」を出す
    Column(modifier.fillMaxSize()) {
        // 再生のボタンとは役割が違うので、一覧そのものへの操作は画面の右上にまとめる
        Row(Modifier.fillMaxWidth().padding(start = 4.dp, top = 4.dp, end = 4.dp)) {
            IconButton(onClick = { model.back() }) { Icon(MujicaIcons.Back, "戻る") }
            Spacer(Modifier.weight(1f))
            if (onAdd != null && !blank) IconButton(onClick = onAdd) { Icon(MujicaIcons.Add, "曲を追加") }
            if (tracks.isNotEmpty() || menu.isNotEmpty()) {
                OverflowButton("${kind}の操作") { collectionMenu(actions, tracks) + menu }
            }
        }
        val state = model.listState(screen)
        BoxWithConstraints(Modifier.weight(1f)) {
            val columns = (maxWidth / SHELF_TILE).toInt().coerceAtLeast(2)
            val shown = shelves.filter { it.tiles.isNotEmpty() }
            LazyColumn(Modifier.fillMaxSize(), state = state, contentPadding = PaddingValues(bottom = 24.dp)) {
                item {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        art(Modifier.size(112.dp))
                        Spacer(Modifier.width(16.dp))
                        Column(Modifier.weight(1f)) {
                            Text(kind, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
                            Text(summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Row(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Button(onClick = { actions.play(tracks, 0) }, enabled = tracks.isNotEmpty()) { IconLabel(MujicaIcons.Play, "再生") }
                        OutlinedButton(onClick = { actions.play(tracks, 0, shuffle = true) }, enabled = tracks.isNotEmpty()) {
                            IconLabel(MujicaIcons.Shuffle, "シャッフル")
                        }
                    }
                    note?.let {
                        Text(it, Modifier.padding(horizontal = 16.dp, vertical = 4.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (blank) EmptyState("まだ曲がありません", empty) {
                        onAdd?.let { Button(onClick = it) { IconLabel(MujicaIcons.Add, "曲を追加") } }
                    }
                }
                shown.forEach { shelf(model, screen, it, columns) }
                if (shown.isNotEmpty()) item { SectionTitle("曲") }
                itemsIndexed(tracks, key = { _, track -> track.id }) { index, track ->
                    val disc = track.discNumber ?: 1
                    if (discs.size > 1 && (index == 0 || (tracks[index - 1].discNumber ?: 1) != disc)) {
                        SectionTitle("ディスク $disc")
                    }
                    TrackRow(
                        track,
                        onClick = { actions.play(tracks, index) },
                        showNumber = numbered,
                        number = track.trackNumber,
                        subtitle = subtitleOf?.invoke(track),
                        extra = rowMenu(index, track),
                    )
                }
                if (tracks.isNotEmpty()) {
                    item {
                        Text(
                            "${tracks.size} 曲 ・ ${totalTime(tracks)}",
                            Modifier.fillMaxWidth().padding(top = 20.dp),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
            FastScroller(state)
        }
    }
}
