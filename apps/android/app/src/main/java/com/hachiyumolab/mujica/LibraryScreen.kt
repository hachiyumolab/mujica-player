package com.hachiyumolab.mujica

import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.foundation.layout.Box
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun LibraryScreen(model: AppModel, modifier: Modifier = Modifier, open: (Screen) -> Unit = model::open) {
    val actions = LocalActions.current
    Column(modifier.fillMaxSize()) {
        ScreenHeader("ライブラリ") {
            if (model.baseUrl.isNotBlank()) {
                IconButton(onClick = { model.refresh() }, enabled = !model.loading) { Icon(MujicaIcons.Refresh, "再読み込み") }
            }
            IconButton(onClick = { model.open(Screen.Settings) }) { Icon(MujicaIcons.Settings, "設定") }
        }
        Chips(LibraryTab.entries, model.libraryTab, { it.label }, Modifier.padding(bottom = 8.dp)) { model.libraryTab = it }
        ConnectionNotice(model)
        val body = Modifier.weight(1f)
        val tab = model.libraryTab
        // 一覧の位置はタブごとに覚える
        val key = "${Screen.Library}:$tab"
        when {
            tab == LibraryTab.PLAYLISTS -> Playlists(model, key, body, open)
            tab == LibraryTab.DEVICE -> DeviceTracks(model, key, body)
            model.library.isEmpty() -> LibraryPlaceholder(model, body)
            tab == LibraryTab.ALBUMS -> LazyVerticalGrid(
                GridCells.Adaptive(150.dp),
                body,
                state = model.gridState(key),
                contentPadding = PaddingValues(12.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(model.albums, key = { it.key.toString() }) { album ->
                    Tile(
                        album.title, album.artist, Covers.of(model.baseUrl, album.cover, 480), { open(Screen.AlbumPage(album.key)) },
                        menu = { groupMenu(actions, album.tracks) },
                    )
                }
            }
            tab == LibraryTab.ARTISTS -> Box(body) {
                val state = model.listState(key)
                LazyColumn(Modifier.fillMaxSize(), state = state) {
                    items(model.artists, key = { it.name }) { group ->
                        GroupRow(group.name, "${group.tracks.size} 曲", Covers.of(model.baseUrl, group.cover, 160), group.tracks, round = true) {
                            open(Screen.ArtistPage(group.name))
                        }
                    }
                }
                FastScroller(state)
            }
            tab == LibraryTab.GENRES -> LazyColumn(body, state = model.listState(key)) {
                items(model.genres, key = { it.name }) { group ->
                    GroupRow(group.name, "${group.tracks.size} 曲", Covers.of(model.baseUrl, group.cover, 160), group.tracks) {
                        open(Screen.GenrePage(group.name))
                    }
                }
            }
            else -> Songs(model, model.library, key, body)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Songs(model: AppModel, tracks: List<Track>, key: String, modifier: Modifier) {
    val actions = LocalActions.current
    val marks = model.marks
    val filter = model.songFilter
    val allSongs = !filter.active
    val sort = model.songSort
    val descending = model.songSortDescending
    val shown = remember(tracks, filter, sort, descending, marks, marks.revision) {
        val found = if (allSongs) tracks else tracks.filter { filter.matches(marks.of(it), marks.stars(it)) }
        sortTracks(found, sort, descending, marks::stars)
    }
    val state = model.listState(key)
    val scope = rememberCoroutineScope()
    // 全曲をシャッフルするときは、イマイチの曲を流さない。絞り込んでいれば、見えている曲をそのまま流す
    val shuffled = remember(shown, marks.revision) {
        if (allSongs) shown.filterNot { marks.contains(TrackMark.DISLIKE, it) } else shown
    }
    var filtering by rememberSaveable { mutableStateOf(false) }
    if (filtering) SongFilterSheet(filter, shown.size, { model.songFilter = it }) { filtering = false }
    val clear = { model.songFilter = SongFilter() }
    Box(modifier) {
        LazyColumn(Modifier.fillMaxSize(), state = state) {
            item {
                SectionTitle("${shown.size} 曲") {
                    TextButton(onClick = { actions.play(shuffled, 0, shuffle = true, allSongs = allSongs) }, enabled = shuffled.isNotEmpty()) {
                        IconLabel(MujicaIcons.Shuffle, "シャッフルして再生")
                    }
                    OverflowButton(
                        if (sort == SongSort.DEFAULT) "並べ替え" else "並べ替え：${sort.label}（${sort.direction(descending)}）",
                        icon = MujicaIcons.Sort,
                        tint = if (sort == SongSort.DEFAULT) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.primary,
                    ) {
                        SongSort.entries.map { option ->
                            val chosen = option == sort
                            val direction = if (chosen && option != SongSort.DEFAULT) "（${option.direction(descending)}）" else ""
                            MenuEntry(option.label + direction, checked = chosen) {
                                model.sortSongs(option)
                                scope.launch { state.scrollToItem(0) } // 並びが変わるので、先頭から見せる
                            }
                        }
                    }
                    IconButton(onClick = { filtering = true }) {
                        if (allSongs) Icon(MujicaIcons.FilterOutline, "絞り込み", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        else Icon(MujicaIcons.Filter, "絞り込み", tint = MaterialTheme.colorScheme.primary)
                    }
                }
                if (!allSongs) {
                    InputChip(
                        selected = true,
                        onClick = clear,
                        label = { Text(filter.label) },
                        trailingIcon = { Icon(MujicaIcons.Close, "絞り込みを解除", Modifier.size(18.dp)) },
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    if (shown.isEmpty()) EmptyState("見つかりませんでした", icon = MujicaIcons.Filter) {
                        OutlinedButton(onClick = clear) { Text("絞り込みを解除") }
                    }
                }
            }
            itemsIndexed(shown, key = { _, track -> track.id }) { index, track ->
                TrackRow(track, onClick = { actions.play(shown, index, allSongs = allSongs) })
            }
        }
        FastScroller(state)
    }
}

@Composable
private fun Playlists(model: AppModel, key: String, modifier: Modifier, open: (Screen) -> Unit) {
    val actions = LocalActions.current
    var creating by rememberSaveable { mutableStateOf(false) }
    var renamingId by rememberSaveable { mutableStateOf<String?>(null) }
    var deletingId by rememberSaveable { mutableStateOf<String?>(null) }
    val renaming = model.playlists.firstOrNull { it.id == renamingId }
    val deleting = model.playlists.firstOrNull { it.id == deletingId }
    if (creating) NameDialog("新しいプレイリスト", "", "作成", { creating = false }) { model.createPlaylist(it); creating = false }
    renaming?.let { target ->
        NameDialog("名前を変更", target.name, "保存", { renamingId = null }) { model.renamePlaylist(target.id, it); renamingId = null }
    }
    deleting?.let { target ->
        ConfirmDialog("プレイリストを削除しますか？", "「${target.name}」を削除します。曲はライブラリに残ります。", "削除", danger = true, { deletingId = null }) {
            model.deletePlaylist(target)
        }
    }
    model.marks.revision // 印を変えたら、件数を数え直す
    LazyVerticalGrid(
        GridCells.Adaptive(150.dp),
        modifier,
        state = model.gridState(key),
        contentPadding = PaddingValues(12.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(listOf(TrackMark.FAVORITE, TrackMark.STAR), key = { it.name }) { kind ->
            Tile(kind.label, "${model.marked(kind).size} 曲", null, { open(Screen.MarkPage(kind)) }, art = { MarkArt(kind, it) }, menu = { groupMenu(actions, model.marked(kind)) })
        }
        if (model.baseUrl.isBlank()) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                EmptyState("プレイリストはサーバーに接続すると使えます") {
                    OutlinedButton(onClick = { model.open(Screen.Settings) }) { Text("接続先を設定") }
                }
            }
            return@LazyVerticalGrid
        }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("マイプレイリスト", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                TextButton(onClick = { creating = true }) { IconLabel(MujicaIcons.Add, "新規作成") }
            }
        }
        if (model.playlists.isEmpty()) {
            item(span = { GridItemSpan(maxLineSpan) }) { EmptyState("プレイリストがありません", icon = MujicaIcons.Queue) }
        }
        itemsIndexed(model.playlists, key = { _, item -> item.id }) { index, item ->
            val cover = coverTrack(item.trackIds.mapNotNull { model.byId[it] })
            val hidden = model.missing.mapTo(HashSet()) { it.id }
            Tile(
                item.name,
                "${item.trackIds.count { it !in hidden }} 曲",
                Covers.of(model.baseUrl, cover, 480),
                { open(Screen.PlaylistPage(item.id)) },
                placeholder = MujicaIcons.Queue,
                menuButton = true,
                menu = {
                    val previous = model.playlists.getOrNull(index - 1)
                    val next = model.playlists.getOrNull(index + 1)
                    groupMenu(actions, item.trackIds.distinct().mapNotNull { model.byId[it] }) + listOf(
                        MenuEntry("前に移動", enabled = previous != null && !model.movingPlaylist) {
                            previous?.let { model.movePlaylist(item.id, it.id) }
                        },
                        MenuEntry("後ろに移動", enabled = next != null && !model.movingPlaylist) {
                            next?.let { model.movePlaylist(item.id, it.id) }
                        },
                        MenuEntry("名前を変更") { renamingId = item.id },
                        MenuEntry("削除", danger = true) { deletingId = item.id },
                    )
                },
            )
        }
    }
}

@Composable
internal fun AddDeviceMusicButton(model: AppModel) {
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { model.addDeviceMusic(it) }
    Button(onClick = { picker.launch(arrayOf("audio/*")) }) { IconLabel(MujicaIcons.Add, "端末の曲を追加") }
}

// 端末にある曲：端末から追加した曲と、サーバーから保存した曲
@Composable
private fun DeviceTracks(model: AppModel, key: String, modifier: Modifier) {
    val actions = LocalActions.current
    val tracks = model.saved
    var confirmUpload by remember { mutableStateOf(false) }
    val local = tracks.filter { it.deviceUri != null }
    if (confirmUpload) {
        ConfirmDialog(
            "${local.size} 曲をサーバーにアップロードしますか？",
            "アップロードした曲は、ほかの端末でも再生できます。",
            "アップロード",
            onDismiss = { confirmUpload = false },
        ) { model.upload(local.map { android.net.Uri.parse(it.deviceUri) }) }
    }
    LazyColumn(modifier, state = model.listState(key)) {
        item {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AddDeviceMusicButton(model)
                if (model.baseUrl.isNotBlank() && local.isNotEmpty()) {
                    OutlinedButton(onClick = { confirmUpload = true }, enabled = model.uploadProgress == null) { Text("アップロード") }
                }
            }
        }
        if (tracks.isEmpty()) {
            item { EmptyState("端末の曲はありません", "端末の音声ファイルを追加するか、サーバーの曲をダウンロードすると、ここに並びます。") }
        } else {
            item { SectionTitle("${tracks.size} 曲") }
            itemsIndexed(tracks, key = { _, track -> track.id }) { index, track ->
                TrackRow(track, onClick = { actions.play(tracks, index) })
            }
        }
    }
}
