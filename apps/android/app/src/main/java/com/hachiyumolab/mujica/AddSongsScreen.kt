package com.hachiyumolab.mujica

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// プレイリストに曲を追加する画面。ライブラリの曲を検索して選び、「完了」でまとめて追加する
@Composable
internal fun AddSongsScreen(model: AppModel, screen: Screen.AddSongs, modifier: Modifier = Modifier) {
    val playlist = model.playlists.firstOrNull { it.id == screen.playlistId }
    var picked by rememberSaveable { mutableStateOf(listOf<String>()) } // 選んだ順に追加する
    var query by rememberSaveable { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val close: () -> Unit = { model.stack.remove(screen) }
    // 選んだあとは、うっかり戻って選び直しにならないように確かめる
    val cancel = { if (picked.isEmpty()) close() else leaving = true }
    BackHandler(enabled = picked.isNotEmpty()) { if (!saving) cancel() }
    if (leaving) {
        ConfirmDialog("追加せずに閉じますか？", "選んだ ${picked.size} 曲は追加されません。", "閉じる", onDismiss = { leaving = false }, onConfirm = close)
    }

    val inside = remember(playlist) { playlist?.trackIds.orEmpty().toSet() }
    LaunchedEffect(query.isBlank()) { if (query.isNotBlank()) model.loadReadings() }
    val found = remember(query, model.library, model.readingsReady) { if (query.isBlank()) model.library else searchTracks(model.library, query) }
    // 言葉を変えたら、結果の先頭から見せる
    val list = remember(query) { LazyListState() }

    Column(modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = cancel, enabled = !saving) { Icon(MujicaIcons.Close, "キャンセル") }
            // 検索で行が隠れても、選んだ数が分かるようにする
            Text(if (picked.isEmpty()) "曲を追加" else "${picked.size} 曲を選択中", Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
            TextButton(
                onClick = {
                    if (picked.isEmpty() || playlist == null) return@TextButton close()
                    saving = true
                    model.addToPlaylist(playlist, picked) { added -> if (added) close() else saving = false }
                },
                enabled = !saving,
            ) { Text("完了") }
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("曲名・アーティスト・アルバムで検索") },
            leadingIcon = { Icon(MujicaIcons.Search, null) },
            trailingIcon = if (query.isEmpty()) null else {
                { IconButton(onClick = { query = "" }) { Icon(MujicaIcons.Close, "入力を消去") } }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        if (found.isEmpty()) EmptyState("該当する曲がありません", icon = MujicaIcons.Search)
        LazyColumn(Modifier.weight(1f).padding(top = 8.dp), state = list) {
            items(found, key = { it.id }) { track ->
                val added = track.id in inside
                PickRow(model, track, added || track.id in picked, enabled = !added && !saving) { on ->
                    picked = if (on) picked + track.id else picked - track.id
                }
            }
        }
    }
}

@Composable
private fun PickRow(model: AppModel, track: Track, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp)
            .toggleable(on, enabled = enabled, role = Role.Checkbox, onValueChange = onChange)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Cover(Covers.of(model.baseUrl, track, 160), Modifier.size(46.dp))
        Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 8.dp)) {
            Text(track.displayTitle, color = if (enabled) MaterialTheme.colorScheme.onSurface else muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(track.displayArtist, style = MaterialTheme.typography.bodySmall, color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(if (on) MujicaIcons.Check else MujicaIcons.Add, null, tint = if (on && enabled) MaterialTheme.colorScheme.primary else muted)
    }
}
