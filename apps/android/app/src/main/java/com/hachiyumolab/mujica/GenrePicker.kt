package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.triStateToggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TriStateCheckbox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp

// 「ジャンルを編集」の小窓。1 つの欄でライブラリのジャンルを絞り込み、無い名前はそのまま追加する。「保存」で選んだ曲すべてに反映する
@Composable
internal fun GenrePicker(model: AppModel, tracks: List<Track>, onDismiss: () -> Unit) {
    val current = remember { tracks.map { genreNamesOf(it.genre) } }
    // 付いているジャンルを先に並べる。チェックを変えても、並びは動かさない
    val library = remember {
        val used = current.flatten().toSet()
        model.library.flatMap { genreNamesOf(it.genre) }.groupingBy { it }.eachCount()
            .entries.sortedByDescending { it.value }.map { it.key }.sortedByDescending { it in used }
    }
    var choices by remember { mutableStateOf(emptyMap<String, Boolean>()) }
    var added by remember { mutableStateOf(emptyList<String>()) } // ここで追加した、ライブラリに無いジャンル
    var query by remember { mutableStateOf("") }
    val names = added + library
    // 大文字・小文字と記号の違いは無視する（j-pop で JPop が見つかる）
    fun loose(text: String) = searchKey(text).filter(Char::isLetterOrDigit)
    val typed = genreNamesOf(query)
    val found = if (query.isBlank()) names else names.filter { loose(query) in loose(it) }
    fun has(name: String) = current.count { name in it }
    fun choose(name: String, on: Boolean) {
        choices = if (on == (has(name) == tracks.size) && (on || has(name) == 0)) choices - name else choices + (name to on)
    }
    fun add(targets: List<String>) {
        targets.forEach { choose(it, true) }
        added = targets.filter { it !in names } + added
        query = ""
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("ジャンルを編集") },
        text = {
            val focus = LocalFocusManager.current // 小窓の中で取る。外で取ると、小窓のキーボードは閉じない
            // 追加したら、キーボードを閉じて一覧を見せる
            fun addAndShow(targets: List<String>) { add(targets); focus.clearFocus() }
            Column {
                Text(
                    if (tracks.size == 1) tracks[0].displayTitle else "${tracks.size} 曲",
                    Modifier.padding(bottom = 8.dp), maxLines = 1,
                )
                OutlinedTextField(
                    query, { query = it.take(100) }, Modifier.fillMaxWidth(), singleLine = true,
                    placeholder = { Text("ジャンルを検索または追加") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        if (query.isBlank()) focus.clearFocus() else addAndShow(found.firstOrNull()?.let(::listOf) ?: typed)
                    }),
                )
                if (typed.any { it !in names }) TextButton(onClick = { addAndShow(typed) }) { Text("「${query.trim()}」を追加") }
                LazyColumn(Modifier.weight(1f, fill = false).heightIn(max = 320.dp)) {
                    items(found, key = { it }) { name ->
                        val state = choices[name]?.let { ToggleableState(it) } ?: when (has(name)) {
                            0 -> ToggleableState.Off
                            tracks.size -> ToggleableState.On
                            else -> ToggleableState.Indeterminate
                        }
                        Row(
                            Modifier.fillMaxWidth()
                                .triStateToggleable(state, role = Role.Checkbox) { choose(name, state != ToggleableState.On) }
                                .heightIn(min = 48.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            TriStateCheckbox(state, onClick = null)
                            Text(name, Modifier.padding(start = 12.dp))
                        }
                    }
                }
                Text("音楽ファイルのタグに保存されます。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(onClick = { model.editGenres(tracks, choices); onDismiss() }, enabled = choices.isNotEmpty()) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}
