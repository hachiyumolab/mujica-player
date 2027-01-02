package com.hachiyumolab.mujica

import androidx.compose.ui.draw.alpha
import androidx.compose.material3.LocalContentColor
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.KeyboardActions
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player

// 画面のあちこちで使う操作。再生サービスへの指示と、曲を選んで開く小窓をまとめる。
internal class Actions(
    val context: Context,
    val model: AppModel,
    val player: () -> Player?,
    val currentId: () -> String?,
    val askPlay: (PlaybackRequest) -> Unit,
    val pickPlaylist: (List<Track>) -> Unit,
    val pickSeason: (Track) -> Unit,
    val pickGenres: (List<Track>) -> Unit,
) {
    // 一覧の曲を押したとき。利用者がキューに曲を足していれば、置き換える前に聞く
    fun play(tracks: List<Track>, index: Int, shuffle: Boolean = false, allSongs: Boolean = false) {
        val player = player() ?: return
        if (model.offline && !shuffle && tracks.getOrNull(index)?.let(model::unreachable) == true) {
            model.notify("オフラインのため、この曲は再生できません。ダウンロードした曲は再生できます。")
            return
        }
        val usable = model.savedIds
        val start = if (shuffle) tracks.indexOfFirst { !it.sourceMissing || it.id in usable } else index
        val request = PlaybackRequest.from(tracks, start, usable, allSongs)
        if (request == null) {
            model.notify("ファイルが見つからないため、再生できません")
        } else if (!shuffle && player.hasQueuedByUser()) {
            askPlay(request)
        } else {
            player.playList(context, model.baseUrl, request.tracks, request.index, shuffle, request.allSongs)
        }
    }

    fun addToQueue(tracks: List<Track>, next: Boolean) {
        val player = player() ?: return
        val playable = tracks.filter { !it.sourceMissing || it.id in model.savedIds }
        if (playable.isEmpty()) {
            model.notify("ファイルが見つからないため、再生できません")
            return
        }
        player.addToQueue(context, model.baseUrl, playable, next)
        val subject = if (playable.size == 1) "「${playable[0].displayTitle}」を" else "${playable.size} 曲を"
        model.notify(if (next) "${subject}次に再生します" else "${subject}キューに追加しました")
    }
}

internal val LocalActions = staticCompositionLocalOf<Actions> { error("Actions がありません") }

// ジャケット。無いとき・読めないときは、記号を出す
@Composable
internal fun Cover(
    source: String?,
    modifier: Modifier = Modifier,
    corner: Dp = 6.dp,
    placeholder: ImageVector = MujicaIcons.Note,
    description: String? = null,
) {
    val context = LocalContext.current
    var bitmap by remember(source) { mutableStateOf(Covers.preview(source)) }
    LaunchedEffect(source) {
        if (source != null && Covers.cached(source) == null) Covers.load(context, source)?.let { bitmap = it }
    }
    Box(
        modifier = modifier.clip(RoundedCornerShape(corner)).background(MaterialTheme.colorScheme.surfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        val image = bitmap
        if (image == null) {
            Icon(placeholder, description, Modifier.fillMaxSize(0.46f), MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Image(image.asImageBitmap(), description, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
    }
}

// 画面の見出し。戻れる画面では、左に戻るボタンを出す
@Composable
internal fun ScreenHeader(
    title: String,
    onBack: (() -> Unit)? = null,
    leading: (@Composable () -> Unit)? = null,
    actions: @Composable () -> Unit = {},
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = if (onBack != null) 4.dp else 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) IconButton(onClick = onBack) { Icon(MujicaIcons.Back, "戻る") }
        leading?.invoke()
        Text(
            title,
            Modifier.weight(1f),
            style = MaterialTheme.typography.headlineSmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        actions()
    }
}

// 横に並ぶ切り替え。選んだものが画面の外にあれば、見える位置まで動かす
@Composable
internal fun <T> Chips(
    options: List<T>,
    selected: T,
    label: (T) -> String,
    modifier: Modifier = Modifier,
    inset: Dp = 16.dp,
    onSelect: (T) -> Unit,
) {
    val state = rememberLazyListState()
    LaunchedEffect(selected) {
        val index = options.indexOf(selected)
        val visible = state.layoutInfo.visibleItemsInfo
        val item = visible.firstOrNull { it.index == index }
        if (index >= 0 && (item == null || item.offset < 0 || item.offset + item.size > state.layoutInfo.viewportEndOffset - state.layoutInfo.afterContentPadding)) {
            state.animateScrollToItem((index - 1).coerceAtLeast(0))
        }
    }
    LazyRow(
        modifier = modifier.fillMaxWidth(),
        state = state,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(horizontal = inset),
    ) {
        items(options) { option ->
            val on = option == selected
            Surface(
                shape = CircleShape,
                color = if (on) MaterialTheme.colorScheme.inverseSurface else MaterialTheme.colorScheme.surfaceContainerHigh,
                contentColor = if (on) MaterialTheme.colorScheme.inverseOnSurface else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.semantics { this.selected = on },
                onClick = { onSelect(option) },
            ) {
                Text(label(option), Modifier.padding(horizontal = 16.dp, vertical = 9.dp), style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
internal fun SectionTitle(text: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        action?.invoke()
    }
}

// 何も無いときの案内
@Composable
internal fun EmptyState(
    title: String,
    description: String? = null,
    icon: ImageVector = MujicaIcons.Note,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    Column(
        modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(icon, null, Modifier.size(40.dp), MaterialTheme.colorScheme.onSurfaceVariant)
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        description?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        action?.invoke()
    }
}

// content があれば、文字の代わりに出す（曲の評価のボタン。続けて選べるように、押しても閉じない）
internal data class MenuEntry(
    val label: String,
    val enabled: Boolean = true,
    val danger: Boolean = false,
    val checked: Boolean = false, // いくつかの中から選ぶメニューで、選んであるもの
    val content: (@Composable () -> Unit)? = null,
    val onClick: () -> Unit = {},
)

// 「⋯」のボタンと、開くメニュー
@Composable
internal fun OverflowButton(
    description: String,
    modifier: Modifier = Modifier,
    icon: ImageVector = MujicaIcons.More,
    tint: Color = LocalContentColor.current,
    entries: () -> List<MenuEntry>,
) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        IconButton(onClick = { open = true }) { Icon(icon, description, tint = tint) }
        if (open) EntryMenu(entries()) { open = false }
    }
}

@Composable
private fun EntryMenu(entries: List<MenuEntry>, onDismiss: () -> Unit) {
    DropdownMenu(expanded = true, onDismissRequest = onDismiss) {
        entries.forEach { entry ->
            if (entry.content != null) entry.content.invoke() else DropdownMenuItem(
                text = {
                    Text(entry.label, color = if (entry.danger) MaterialTheme.colorScheme.error else Color.Unspecified)
                },
                enabled = entry.enabled,
                trailingIcon = if (entry.checked) ({ Icon(MujicaIcons.Check, "選択中", tint = MaterialTheme.colorScheme.primary) }) else null,
                onClick = {
                    onDismiss()
                    entry.onClick()
                },
            )
        }
    }
}

@Composable
private fun RatingMenuRow(model: AppModel, track: Track) {
    Column {
        Row { MarkButtons(model, track) }
        Box(Modifier.padding(start = 3.dp)) { TrackStars(model, track) } // 上の記号と、左端をそろえる
        HorizontalDivider(Modifier.padding(vertical = 4.dp), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

// 曲の「⋯」に出す操作。extra は、プレイリストの中などでだけ足すもの
internal fun trackMenu(actions: Actions, track: Track, extra: List<MenuEntry> = emptyList()): List<MenuEntry> {
    val model = actions.model
    val server = model.baseUrl.isNotBlank()
    val device = track.deviceUri != null
    val saved = track.id in model.savedIds
    return buildList {
        if (!device) add(MenuEntry("評価", content = { RatingMenuRow(model, track) }))
        add(MenuEntry("次に再生") { actions.addToQueue(listOf(track), next = true) })
        add(MenuEntry("キューに追加") { actions.addToQueue(listOf(track), next = false) })
        if (!device) {
            if (server) add(MenuEntry("プレイリストに追加…") { actions.pickPlaylist(listOf(track)) })
            add(MenuEntry("季節の曲に追加…") { actions.pickSeason(track) })
        }
        addAll(genreEntries(actions, listOf(track)))
        addAll(extra)
        val screen = model.screen
        if (screen !is Screen.AlbumPage && !track.album.isNullOrBlank()) {
            add(MenuEntry("アルバムを開く") { model.open(Screen.AlbumPage(track.albumKey)) })
        }
        if (screen !is Screen.ArtistPage && !track.artist.isNullOrBlank()) {
            add(MenuEntry("アーティストを開く") { model.open(Screen.ArtistPage(artistNamesOf(track).first())) })
        }
        when {
            device -> {
                if (server) add(MenuEntry("サーバーにアップロード") { model.upload(listOf(android.net.Uri.parse(track.deviceUri))) })
                add(MenuEntry("一覧から削除") { model.removeSaved(listOf(track)) })
            }
            saved -> add(MenuEntry("ダウンロードを削除") { model.removeSaved(listOf(track)) })
            server -> add(MenuEntry("ダウンロード", enabled = !track.sourceMissing && track.id !in model.savingIds) { model.save(listOf(track)) })
        }
    }
}

// 一覧の全部の曲に対する操作
internal fun collectionMenu(actions: Actions, tracks: List<Track>): List<MenuEntry> {
    if (tracks.isEmpty()) return emptyList()
    val model = actions.model
    val server = model.baseUrl.isNotBlank()
    val remote = tracks.filter { it.deviceUri == null }
    val unsaved = remote.count { it.id !in model.savedIds && !it.sourceMissing }
    val kept = remote.filter { it.id in model.savedIds }
    return buildList {
        add(MenuEntry("次に再生") { actions.addToQueue(tracks, next = true) })
        add(MenuEntry("キューに追加") { actions.addToQueue(tracks, next = false) })
        if (server && remote.isNotEmpty()) add(MenuEntry("プレイリストに追加…") { actions.pickPlaylist(remote) })
        if (server && unsaved > 0) add(MenuEntry("ダウンロード（$unsaved 曲）") { model.save(remote) })
        if (kept.isNotEmpty()) add(MenuEntry("ダウンロードを削除（${kept.size} 曲）") { model.removeSaved(kept) })
        addAll(genreEntries(actions, tracks))
    }
}

private fun genreEntries(actions: Actions, tracks: List<Track>): List<MenuEntry> {
    val editable = actions.model.genreEditable(tracks)
    return if (editable.isEmpty()) emptyList()
    else listOf(MenuEntry("ジャンルを編集…", enabled = !actions.model.editingGenres) { actions.pickGenres(editable) })
}

// 一覧の札や行を長押ししたときのメニュー
internal fun groupMenu(actions: Actions, tracks: List<Track>): List<MenuEntry> =
    if (tracks.isEmpty()) emptyList() else listOf(
        MenuEntry("再生") { actions.play(tracks, 0) },
        MenuEntry("シャッフル") { actions.play(tracks, 0, shuffle = true) },
    ) + collectionMenu(actions, tracks)

// 一曲分の行。左はジャケット（アルバムの中では曲番号）。長押しでもメニューを開く
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun TrackRow(
    track: Track,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    number: Int? = null,
    showNumber: Boolean = false,
    subtitle: String? = null,
    extra: List<MenuEntry> = emptyList(),
    trailing: String? = null,
) {
    val actions = LocalActions.current
    val model = actions.model
    val current = actions.currentId() == track.id
    var menu by remember { mutableStateOf(false) }
    val accent = MaterialTheme.colorScheme.primary
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val left = listOf(
        RowAction("次に再生") { actions.addToQueue(listOf(track), next = true) },
        RowAction("キューに追加") { actions.addToQueue(listOf(track), next = false) },
    )
    val right = if (track.deviceUri == null && model.baseUrl.isNotBlank()) listOf(RowAction("プレイリストに追加") { actions.pickPlaylist(listOf(track)) }) else emptyList()
    RowSwipeArea(left, right) {
        Row(
            modifier
                .fillMaxWidth()
                .heightIn(min = 60.dp)
                .background(if (current) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f) else Color.Transparent)
                // つながらないときは、ダウンロードしていない曲を薄くする
                .alpha(if (model.unreachable(track)) 0.45f else 1f)
                .combinedClickable(role = Role.Button, onClickLabel = "再生", onLongClick = { menu = true }, onClick = onClick)
                .padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (showNumber) {
                Box(Modifier.width(32.dp), contentAlignment = Alignment.CenterStart) {
                    if (current) Icon(MujicaIcons.Note, "再生中", Modifier.size(18.dp), accent)
                    else Text(number?.toString() ?: "・", style = MaterialTheme.typography.bodyMedium, color = muted)
                }
            } else {
                Cover(Covers.of(model.baseUrl, track, 160), Modifier.size(46.dp))
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                Text(
                    track.displayTitle,
                    style = MaterialTheme.typography.bodyLarge,
                    color = when {
                        current -> accent
                        else -> MaterialTheme.colorScheme.onSurface
                    },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (track.id in model.savedIds && track.deviceUri == null) {
                        Icon(MujicaIcons.Saved, "ダウンロード済み", Modifier.size(14.dp), accent)
                        Spacer(Modifier.width(4.dp))
                    }
                    Text(
                        subtitle ?: track.displayArtist,
                        style = MaterialTheme.typography.bodySmall,
                        color = muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (track.deviceUri == null) {
                // 「いいね」や「お気に入り」のページでは、全部の行に付く同じ印を出さない
                val page = (model.screen as? Screen.MarkPage)?.kind
                for (kind in model.marksOf(track).filter { it != page }) {
                    Icon(MujicaIcons.trackMark(kind), kind.label, Modifier.padding(start = 6.dp).size(16.dp), LocalMarkColors.current.of(kind))
                }
            }
            trailing?.let { Text(it, Modifier.padding(start = 8.dp), style = MaterialTheme.typography.bodySmall, color = muted) }
            Box {
                IconButton(onClick = { menu = true }) { Icon(MujicaIcons.More, "「${track.displayTitle}」の操作", tint = muted) }
                if (menu) EntryMenu(trackMenu(actions, track, extra)) { menu = false }
            }
        }
    }
}

// アーティストやジャンルなど、名前と件数の行
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun GroupRow(title: String, subtitle: String, cover: String?, tracks: List<Track>, round: Boolean = false, onClick: () -> Unit) {
    val actions = LocalActions.current
    var open by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp)
            .combinedClickable(onLongClickLabel = "メニューを開く", onLongClick = { open = true }, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Cover(cover, Modifier.size(48.dp), corner = if (round) 24.dp else 6.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
    }
    if (open) Box { EntryMenu(groupMenu(actions, tracks)) { open = false } }
}

// ジャケットと名前を縦に並べた札（アルバム・プレイリスト）。長押しでもメニューを開く
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Tile(
    title: String,
    subtitle: String,
    cover: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    placeholder: ImageVector = MujicaIcons.Note,
    art: (@Composable (Modifier) -> Unit)? = null,
    menuButton: Boolean = false,
    menu: () -> List<MenuEntry> = { emptyList() },
) {
    var open by remember { mutableStateOf(false) }
    Column(
        modifier.clip(MaterialTheme.shapes.medium)
            .combinedClickable(onLongClickLabel = "メニューを開く", onLongClick = { open = true }, onClick = onClick)
            .padding(4.dp),
    ) {
        // 曲の無い一覧では、開くものが無い
        if (open) Box { menu().ifEmpty { open = false; null }?.let { EntryMenu(it) { open = false } } }
        val square = Modifier.fillMaxWidth().aspectRatio(1f)
        if (art != null) art(square) else Cover(cover, square, corner = 10.dp, placeholder = placeholder)
        Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (menuButton) OverflowButton("「$title」の操作", entries = menu)
        }
    }
}

// 名前を入力する小窓
@Composable
internal fun NameDialog(title: String, initial: String, confirm: String, onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    // 元の名前は全部選んでおき、そのまま打てば置き換わるようにする
    var name by rememberSaveable(stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(initial, TextRange(0, initial.length))) }
    val valid = name.text.trim().length in 1..200
    val focus = remember { FocusRequester() }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                name,
                { name = it },
                Modifier.focusRequester(focus),
                label = { Text("プレイリスト名") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (valid) onConfirm(name.text.trim()) }),
            )
            LaunchedEffect(focus) { focus.requestFocus() }
        },
        confirmButton = { TextButton(onClick = { onConfirm(name.text.trim()) }, enabled = valid) { Text(confirm) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}

@Composable
internal fun ConfirmDialog(
    title: String,
    message: String,
    confirm: String,
    danger: Boolean = false,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(message) },
        confirmButton = {
            // 先に実行してから閉じる（閉じると、呼び出し側が選んでいた内容を捨てることがある）
            TextButton(onClick = { onConfirm(); onDismiss() }) {
                Text(confirm, color = if (danger) MaterialTheme.colorScheme.error else Color.Unspecified)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}

// 曲を足すプレイリストを選ぶ小窓。ここから新しく作ることもできる
@Composable
internal fun PlaylistPicker(model: AppModel, tracks: List<Track>, onDismiss: () -> Unit) {
    var creating by rememberSaveable { mutableStateOf(false) }
    if (creating) {
        NameDialog("新しいプレイリスト", "", "作成", onDismiss) { name ->
            model.createPlaylist(name, tracks.map { it.id })
            onDismiss()
        }
        return
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("プレイリストに追加") },
        text = {
            LazyColumn(Modifier.heightIn(max = 360.dp)) {
                item {
                    Row(
                        Modifier.fillMaxWidth().clickable { creating = true }.padding(vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(MujicaIcons.Add, null, Modifier.size(20.dp), MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(12.dp))
                        Text("新しいプレイリスト", color = MaterialTheme.colorScheme.primary)
                    }
                    HorizontalDivider()
                }
                items(model.playlists, key = { it.id }) { playlist ->
                    Text(
                        playlist.name,
                        Modifier.fillMaxWidth().clickable {
                            model.addToPlaylist(playlist, tracks.map { it.id })
                            onDismiss()
                        }.padding(vertical = 14.dp),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}

// アプリのアイコン。背景を含む正方形のまま置く（角丸は原版と同じ 9/42）
@Composable
internal fun AppMark(size: Dp) = Image(painterResource(R.drawable.ic_mujica), null, Modifier.size(size).clip(RoundedCornerShape(size * 9 / 42)))

// アイコンと名前の横組みロゴ。文字の高さとすき間は、アイコンの一辺 224 に対して 135 と 48
@Composable
internal fun AppLogo(height: Dp) = Row(verticalAlignment = Alignment.CenterVertically) {
    AppMark(height)
    Spacer(Modifier.width(height * 48 / 224))
    Wordmark(height * 135 / 224)
}

// 縦組みロゴ。文字の高さとすき間は、アイコンの一辺 260 に対して 110 と 40
@Composable
internal fun AppLogoVertical(mark: Dp) = Column(horizontalAlignment = Alignment.CenterHorizontally) {
    AppMark(mark)
    Gap(mark * 40 / 260)
    Wordmark(mark * 110 / 260)
}

// 名前のロゴ。色は背景の明暗だけで決まり、スキンでは変えない
@Composable
private fun Wordmark(height: Dp) = Image(
    painterResource(R.drawable.ic_mujica_wordmark), "Muj¡c@", Modifier.size(height * 640 / 180, height),
    colorFilter = ColorFilter.tint(colorResource(if (LocalSkinDark.current) R.color.mujica_wordmark_on_dark else R.color.mujica_wordmark_on_light)),
)

@Composable
internal fun Gap(height: Dp) = Spacer(Modifier.height(height))

@Composable
internal fun IconLabel(icon: ImageVector, text: String, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, maxLines = 1)
    }
}
