package com.hachiyumolab.mujica

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

// 「曲」の絞り込みの条件。選んだものすべてに当てはまる曲だけを見せる
internal data class SongFilter(
    val marks: Set<TrackMark> = emptySet(),
    val stars: Int = 0, // 0 はスターで絞り込まない
    val exact: Boolean = false, // その数のみか、その数以上か
) {
    val active: Boolean get() = marks.isNotEmpty() || stars > 0

    // ボタンに出す、今の条件
    val label: String
        get() = (TrackMark.entries.filter { it in marks }.map { it.label } + listOfNotNull(starLabel(exact).takeIf { stars > 0 })).joinToString("・")

    fun starLabel(exact: Boolean) = "スター$stars${if (exact) "のみ" else "以上"}"

    fun matches(marked: Set<TrackMark>, starred: Int) =
        marked.containsAll(marks) && (stars == 0 || if (exact) starred == stars else starred >= stars)

    // いいねとイマイチは、両方が付く曲は無いので、選び直すと切り替わる
    fun toggle(mark: TrackMark) = copy(marks = if (mark in marks) marks - mark else marks - exclusiveMarks(mark).toSet() + mark)

    fun choose(count: Int) = copy(stars = if (count == stars) 0 else count)
}

// 絞り込みのパネル。選ぶと後ろの一覧がすぐに変わり、続けて選べるように、選んでも閉じない
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun SongFilterSheet(filter: SongFilter, count: Int, onChange: (SongFilter) -> Unit, onDismiss: () -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    // 余白を 0 にして、通知の帯と操作の帯の下まで暗くする（中身の余白は navigationBarsPadding で空ける）
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet, windowInsets = WindowInsets(0)) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 16.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("絞り込み", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                TextButton(onClick = { onChange(SongFilter()) }, enabled = filter.active) { Text("リセット") }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (mark in TrackMark.entries) {
                    MarkChoice(mark, mark in filter.marks, Modifier.weight(1f)) { onChange(filter.toggle(mark)) }
                }
            }
            // 幅が足りないときや文字が大きいときは、2 段にする
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                StarButtons(filter.stars, { "スター$it" }) { onChange(filter.choose(it)) }
                SingleChoiceSegmentedButtonRow(Modifier.alpha(if (filter.stars > 0) 1f else 0.38f)) {
                    listOf(false, true).forEachIndexed { index, exact ->
                        SegmentedButton(
                            selected = filter.stars > 0 && filter.exact == exact,
                            onClick = { onChange(filter.copy(exact = exact)) },
                            shape = SegmentedButtonDefaults.itemShape(index, 2),
                            enabled = filter.stars > 0,
                            icon = {},
                            modifier = Modifier.semantics { if (filter.stars > 0) contentDescription = filter.starLabel(exact) },
                        ) { Text(if (exact) "のみ" else "以上") }
                    }
                }
            }
            Button(
                onClick = { scope.launch { sheet.hide() }.invokeOnCompletion { onDismiss() } },
                enabled = count > 0,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(if (count > 0) "$count 曲を表示" else "見つかりませんでした") }
        }
    }
}

@Composable
private fun MarkChoice(mark: TrackMark, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val color = LocalMarkColors.current.of(mark)
    Surface(
        onClick = onClick,
        modifier = modifier.semantics { toggleableState = ToggleableState(selected) },
        shape = MaterialTheme.shapes.medium,
        color = if (selected) color.copy(alpha = 0.18f) else MaterialTheme.colorScheme.surfaceContainerHighest,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Column(Modifier.padding(vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(MujicaIcons.trackMark(mark, selected), null, tint = if (selected) color else MaterialTheme.colorScheme.onSurfaceVariant)
            Text(mark.label, style = MaterialTheme.typography.labelMedium)
        }
    }
}
