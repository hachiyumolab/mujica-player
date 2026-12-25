package com.hachiyumolab.mujica

import android.content.Intent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

@Composable
internal fun HomeScreen(model: AppModel, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize()) {
        ScreenHeader("Muj¡c@", leading = {
            // アプリのアイコンと同じ、黒い地に人物と音符の印
            Box(Modifier.padding(end = 10.dp).size(34.dp).clip(RoundedCornerShape(9.dp)).background(colorResource(R.color.mujica_icon_background))) {
                Image(painterResource(R.drawable.ic_launcher_foreground), null, Modifier.fillMaxSize())
            }
        }) {
            IconButton(onClick = { model.open(Screen.Settings) }) { Icon(MujicaIcons.Settings, "設定") }
        }
        Chips(HomeTab.entries, model.homeTab, { it.label }, Modifier.padding(bottom = 8.dp)) { model.homeTab = it }
        ConnectionNotice(model)
        when (model.homeTab) {
            HomeTab.PICKS -> Picks(model, Modifier.weight(1f))
            HomeTab.REFLECTION -> {
                val actions = LocalActions.current
                ListeningReflection(model, Modifier.weight(1f)) { entries, index ->
                    // ほかの一覧と同じように、続きの順位の曲もキューに入れる
                    val songs = entries.map(model::resolve)
                    val song = songs[index]
                    if (song != null) actions.play(songs.filterNotNull(), songs.take(index).count { it != null })
                    else model.notify("この曲はライブラリにありません")
                }
            }
        }
    }
}

// サーバーに接続できないときの知らせ（前に読んだ一覧は、そのまま見せる）
@Composable
internal fun ConnectionNotice(model: AppModel) {
    if (model.loadError == null || model.library.isEmpty()) return
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer).padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "サーバーに接続できません。この端末にある曲は再生できます。",
            Modifier.weight(1f).padding(vertical = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onErrorContainer,
        )
        TextButton(onClick = { model.refresh() }) { Text("再試行") }
    }
}

// 曲がまだ無いときの表示（読み込み中・接続できない・端末だけで使っている）
@Composable
internal fun LibraryPlaceholder(model: AppModel, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        when {
            model.loading -> CircularProgressIndicator(Modifier.padding(top = 64.dp))
            model.loadError != null -> EmptyState(model.loadError!!, "接続先とネットワークを確認してください。") {
                Button(onClick = { model.refresh() }) { Text("再読み込み") }
                TextButton(onClick = { model.open(Screen.Settings) }) { Text("接続先を確認") }
            }
            model.baseUrl.isBlank() -> EmptyState("まだ曲がありません", "端末にある音声ファイルを追加すると、ここに並びます。") {
                AddDeviceMusicButton(model)
            }
            model.missing.isNotEmpty() -> EmptyState(
                "ライブラリに曲がありません",
                "${model.missing.size} 曲のファイルが見つかりません。音楽フォルダのあるドライブが接続されているか確認してください。",
            )
            else -> EmptyState("まだ曲がありません", "サーバーに曲を追加すると、ここに並びます。")
        }
    }
}

@Composable
private fun Picks(model: AppModel, modifier: Modifier) {
    val rhythmAvailable = model.baseUrl.isNotBlank() && !model.loading && model.loadError == null
    if (model.library.isEmpty()) {
        Column(modifier) {
            if (rhythmAvailable) RhythmGameCard()
            LibraryPlaceholder(model, Modifier.weight(1f))
        }
        return
    }
    val albums = model.albums
    val newest = remember(albums) { newestAlbums(albums) }
    val history = rememberRecentTracks(model.baseUrl.ifBlank { DEVICE_MUSIC_SCOPE })
    val recent = remember(history, model.byId) { history.mapNotNull(model::resolve).map { it.albumKey }.distinct() }
    val recentAlbums = remember(recent, albums) { recent.mapNotNull { key -> albums.firstOrNull { it.key == key } }.take(12) }

    LazyColumn(modifier, state = model.listState(Screen.Home), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { FavoritesCard(model) }
        if (rhythmAvailable) item { RhythmGameCard() }
        model.season?.let { pick -> item { SeasonCard(model, pick) } }
        item { AlbumShelf(model, "最近追加したアルバム", newest) }
        if (recentAlbums.isNotEmpty()) item { AlbumShelf(model, "最近聴いたアルバム", recentAlbums) }
    }
}

@Composable
private fun HomeCard(content: @Composable () -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), shape = MaterialTheme.shapes.large) {
        Box(Modifier.padding(16.dp)) { content() }
    }
}

@Composable
private fun RhythmGameCard() {
    val context = LocalContext.current
    val actions = LocalActions.current
    val player = actions.player()
    HomeCard {
        Row(
            Modifier.fillMaxWidth().clickable(enabled = player != null) {
                // 曲の再生位置とキューを残し、ゲームの音だけを鳴らす。
                val currentPlayer = actions.player() ?: return@clickable
                currentPlayer.pause()
                context.startActivity(Intent(context, RhythmGameActivity::class.java))
            },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                MujicaIcons.Note,
                contentDescription = null,
                modifier = Modifier.size(40.dp),
                tint = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(RIZM, style = MaterialTheme.typography.titleLarge)
                Text(
                    "曲に合わせてノーツを叩くリズムゲームです",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun FavoritesCard(model: AppModel) {
    val actions = LocalActions.current
    model.marks.revision // お気に入りを変えたら、件数を数え直す
    val favorites = model.marked(TrackMark.STAR)
    HomeCard {
        Row(
            Modifier.fillMaxWidth().clickable { model.open(Screen.MarkPage(TrackMark.STAR)) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MarkArt(TrackMark.STAR, Modifier.size(80.dp))
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text("お気に入り", style = MaterialTheme.typography.titleLarge)
                Text(
                    if (favorites.isEmpty()) "まだ曲がありません" else "${favorites.size} 曲",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (favorites.isNotEmpty()) {
                Button(onClick = { actions.play(favorites, 0) }) { IconLabel(MujicaIcons.Play, "再生") }
            } else {
                OutlinedButton(onClick = { model.openRoot(Screen.Search) }) { Text("曲を探す") }
            }
        }
    }
}

// 今の時期に合う曲。選び方は Seasons.kt にあり、PWA のホームと同じ曲が同じ順で並ぶ
@Composable
private fun SeasonCard(model: AppModel, pick: SeasonPick) {
    val actions = LocalActions.current
    val title = SEASON_TITLES.getValue(pick.season)
    HomeCard {
        Column {
            Row(
                Modifier.fillMaxWidth().clickable(onClickLabel = "「$title」を開く") { model.open(Screen.SeasonPage) },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Cover(Covers.of(model.baseUrl, coverTrack(pick.tracks), 480), Modifier.size(112.dp), corner = 10.dp)
                Spacer(Modifier.width(16.dp))
                Column(Modifier.weight(1f)) {
                    Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    Text("${pick.tracks.size} 曲", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Row(Modifier.padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { actions.play(pick.tracks, 0) }) { IconLabel(MujicaIcons.Play, "再生") }
                OutlinedButton(onClick = { model.open(Screen.SeasonPage) }) { Text("すべて表示") }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            // 先頭の 4 曲。押すと、その曲から流す
            pick.tracks.take(4).withIndex().chunked(2).forEach { row ->
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    row.forEach { (index, track) ->
                        Row(
                            Modifier.weight(1f).clickable(onClickLabel = "再生") { actions.play(pick.tracks, index) }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Cover(Covers.of(model.baseUrl, track, 160), Modifier.size(40.dp))
                            Column(Modifier.padding(start = 8.dp)) {
                                Text(track.displayTitle, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(track.displayArtist, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    if (row.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun AlbumShelf(model: AppModel, title: String, albums: List<Album>) {
    val actions = LocalActions.current
    Column(Modifier.padding(top = 8.dp)) {
        SectionTitle(title)
        LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            items(albums, key = { it.key.toString() }) { album ->
                Tile(
                    album.title,
                    album.artist,
                    Covers.of(model.baseUrl, album.cover, 480),
                    onClick = { model.open(Screen.AlbumPage(album.key)) },
                    modifier = Modifier.width(144.dp),
                    menu = { groupMenu(actions, album.tracks) },
                )
            }
        }
    }
}

// 曲の評価を表す、色の付いた四角い絵
@Composable
internal fun MarkArt(kind: TrackMark, modifier: Modifier = Modifier) {
    val colors = LocalMarkColors.current
    val color = colors.of(kind)
    Box(modifier.clip(RoundedCornerShape(10.dp)).background(color.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
        Icon(MujicaIcons.trackMark(kind), null, Modifier.fillMaxSize(0.46f), color)
    }
}
