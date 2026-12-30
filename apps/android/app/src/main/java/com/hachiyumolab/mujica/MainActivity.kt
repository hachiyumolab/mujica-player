package com.hachiyumolab.mujica

import androidx.compose.material3.LinearProgressIndicator
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.rememberLauncherForActivityResult
import android.os.Build
import android.Manifest
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRail
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.VerticalDivider
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import android.content.Intent
import android.content.ComponentName
import androidx.compose.ui.graphics.Color
import android.os.Bundle
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val model by viewModels<AppModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 通知の帯の下まで描いて、スキンの地の模様が途切れないようにする
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val preferences = Preferences(applicationContext)
        if (savedInstanceState == null) openPlayer(intent)
        setContent {
            val dark = when (preferences.appearance) {
                "dark" -> true
                "light" -> false
                else -> isSystemInDarkTheme()
            }
            // 歌詞を見ている間は、明るい配色でも画面全体を暗くする
            val lyrics = model.playerOpen && model.lyricsOpen
            val dim by animateFloatAsState(if (lyrics) 0.6f else 0f, label = "歌詞の後ろの暗さ")
            MujicaTheme(preferences.skin, dark || lyrics) {
                val barColor = MaterialTheme.colorScheme.background.toArgb()
                SideEffect {
                    window.statusBarColor = android.graphics.Color.TRANSPARENT
                    window.navigationBarColor = if (lyrics) android.graphics.Color.TRANSPARENT else barColor
                    WindowCompat.getInsetsController(window, window.decorView).apply {
                        isAppearanceLightStatusBars = !dark && !lyrics
                        isAppearanceLightNavigationBars = !dark && !lyrics
                    }
                }
                Surface(modifier = Modifier.fillMaxSize()) {
                    Box {
                        SkinBackdrop(Modifier.matchParentSize())
                        PlaybackPulse(preferences.pulse, preferences.strength, Modifier.matchParentSize())
                        if (dim > 0f) Box(Modifier.matchParentSize().background(MaterialTheme.colorScheme.scrim.copy(alpha = dim)))
                        MujicaApp(model, preferences)
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openPlayer(intent)
    }

    // 通知やロック画面の曲名を押して開いたときは、再生画面を見せる
    private fun openPlayer(intent: Intent) {
        if (intent.getBooleanExtra(OPEN_PLAYER, false)) model.playerOpen = true
    }

    override fun onStart() {
        super.onStart()
        model.onForeground()
    }

    override fun onStop() {
        model.onBackground()
        super.onStop()
    }
}

@Composable
private fun MujicaApp(model: AppModel, preferences: Preferences) {
    val context = LocalContext.current.applicationContext
    val controller = rememberPlaybackController()
    val playback = rememberPlaybackState(controller)
    val currentController by rememberUpdatedState(controller)
    val currentId by rememberUpdatedState(playback.item?.mediaId)
    var pending by remember { mutableStateOf<PlaybackRequest?>(null) }
    var seasonTrack by remember { mutableStateOf<Track?>(null) }
    var genreTracks by remember { mutableStateOf<List<Track>?>(null) }
    val actions = remember(model) {
        Actions(context, model, { currentController }, { currentId }, { pending = it }, { model.picking = it }, { seasonTrack = it }, { genreTracks = it })
    }

    // 接続先を変えたら、前のサーバーの曲は止める
    val stopPlayback = {
        controller?.stop()
        controller?.clearMediaItems()
        Unit
    }

    // 曲が見つかるまで、前回のキューの復元は待つ。復元したら一時停止のままにする
    LaunchedEffect(controller, model.baseUrl, model.library, model.saved) {
        val player = controller ?: return@LaunchedEffect
        if (player.mediaItemCount != 0) return@LaunchedEffect
        val snapshot = PlaybackResume.read(context, model.baseUrl.ifBlank { DEVICE_MUSIC_SCOPE }) ?: return@LaunchedEffect
        val available = model.byId.filterValues { !it.sourceMissing || it.id in model.savedIds }
        val queue = snapshot.resolve(available) ?: return@LaunchedEffect
        player.pause()
        player.setMediaItems(queue.mediaItems(context, model.baseUrl), queue.index, queue.position)
        player.prepare()
    }

    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    LaunchedEffect(model) {
        model.notices.collect { notice ->
            // 前のお知らせは消して、新しいものをすぐ出す
            snackbar.currentSnackbarData?.dismiss()
            val duration = if (notice.undo != null || notice.message.length > 30) SnackbarDuration.Long else SnackbarDuration.Short
            scope.launch {
                val result = snackbar.showSnackbar(notice.message, notice.undo?.let { "元に戻す" }, duration = duration)
                if (result == SnackbarResult.ActionPerformed) notice.undo?.invoke()
            }
        }
    }

    androidx.compose.runtime.CompositionLocalProvider(LocalActions provides actions) {
        pending?.let { request -> PlayChoiceDialog(actions, request) { pending = null } }
        model.picking?.let { tracks -> PlaylistPicker(model, tracks) { model.picking = null } }
        seasonTrack?.let { track -> SeasonPicker(model, track) { seasonTrack = null } }
        genreTracks?.let { tracks -> GenrePicker(model, tracks) { genreTracks = null } }

        val screen = model.screen
        BackHandler(enabled = !model.needsConnection && (model.playerOpen || model.stack.size > 1 || model.root != Screen.Home)) {
            model.back()
        }

        // 通知の帯・操作の帯・キーボードに重ならない範囲に、画面を置く
        val bars = !model.needsConnection && screen !is Screen.AddSongs
        val config = LocalConfiguration.current
        val short = config.screenHeightDp < 500 // スマホの横向きなど
        val rail = config.screenWidthDp >= 840 && !short // タブレットでは、下の帯の代わりに左にメニューを置く
        // タブレットでは、ライブラリと検索から開いたページを、一覧の右に並べる
        val paned = rail && bars && !model.needsConnection && model.root != Screen.Home &&
            screen != model.root && screen != Screen.Settings
        // 文字を入力している間は、下の帯をしまって入力欄を広く使う
        val typing = rememberKeyboardVisible()
        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
            PlayerSheet(
                open = model.playerOpen && !model.needsConnection,
                onClose = { model.playerOpen = false },
                behind = {
                    Row(Modifier.fillMaxSize()) {
                        if (rail && bars) SideRail(model)
                        Box(Modifier.weight(1f), contentAlignment = Alignment.TopCenter) {
                            // 広い画面でも、曲名と右端のボタンが離れすぎないようにする
                            Column(Modifier.fillMaxHeight().widthIn(max = if (paned) LIST_PANE + 960.dp else 960.dp)) {
                                val body = Modifier.weight(1f)
                                when {
                                    model.needsConnection -> WelcomeScreen(model, body)
                                    paned -> Row(body) {
                                        val list = Modifier.width(LIST_PANE)
                                        if (model.root == Screen.Library) LibraryScreen(model, list, model::show)
                                        else SearchScreen(model, list, model::show)
                                        VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                        DetailScreen(model, screen, Modifier.weight(1f))
                                    }
                                    screen == Screen.Home -> HomeScreen(model, body)
                                    screen == Screen.Library -> LibraryScreen(model, body)
                                    screen == Screen.Search -> SearchScreen(model, body)
                                    screen == Screen.Settings -> SettingsScreen(model, preferences, stopPlayback, body)
                                    screen is Screen.AddSongs -> AddSongsScreen(model, screen, body)
                                    else -> DetailScreen(model, screen, body)
                                }
                                if (bars) model.downloading?.let { DownloadBar(model, it) }
                                if (bars && !typing) {
                                    // 横向きなど背の低い画面では、1 段にまとめて一覧を広く見せる
                                    if (short) {
                                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            if (playback.item != null) MiniPlayer(model, controller, playback, Modifier.weight(1f))
                                            BottomBar(model, Modifier.weight(1f), divider = false)
                                        }
                                    } else {
                                        MiniPlayer(model, controller, playback)
                                        if (!rail) BottomBar(model)
                                    }
                                }
                            }
                        }
                    }
                },
                sheet = { drag -> PlaybackScreen(model, controller, playback, drag, Modifier.fillMaxSize()) },
            )
            val aboveBars = if (short || rail) 72.dp else 128.dp
            // 再生画面では、再生のボタンに重ならないように上に出す
            if (model.playerOpen) SnackbarHost(snackbar, Modifier.align(Alignment.TopCenter).padding(top = 56.dp))
            else SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = if (bars) aboveBars else 8.dp))
        }
    }
}

private val LIST_PANE = 360.dp // 2 列のときの、一覧の幅

// ソフトキーボードが出ているか
@Composable
private fun rememberKeyboardVisible(): Boolean {
    val view = LocalView.current
    var visible by remember { mutableStateOf(false) }
    DisposableEffect(view) {
        val listener = ViewTreeObserver.OnGlobalLayoutListener {
            visible = ViewCompat.getRootWindowInsets(view)?.isVisible(WindowInsetsCompat.Type.ime()) == true
        }
        view.viewTreeObserver.addOnGlobalLayoutListener(listener)
        onDispose { view.viewTreeObserver.removeOnGlobalLayoutListener(listener) }
    }
    return visible
}

// これから再生する曲を自分で足しているときは、置き換える前に聞く
@Composable
private fun PlayChoiceDialog(actions: Actions, request: PlaybackRequest, onDismiss: () -> Unit) {
    val track = request.tracks[request.index]
    @Composable
    fun choice(title: String, note: String, run: () -> Unit) {
        Column(Modifier.fillMaxWidth().clickable { run(); onDismiss() }.padding(vertical = 10.dp)) {
            Text(title, color = MaterialTheme.colorScheme.primary)
            Text(note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("選んだ曲を再生") },
        text = {
            Column {
                Text(track.displayTitle, Modifier.padding(bottom = 8.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                choice("今すぐ再生", "現在の再生キューを置き換えます") {
                    actions.player()?.playList(actions.context, actions.model.baseUrl, request.tracks, request.index, allSongs = request.allSongs)
                }
                choice("次に再生", "再生中の曲のあとに再生します") { actions.addToQueue(listOf(track), next = true) }
                choice("キューに追加", "再生キューの最後に追加します") { actions.addToQueue(listOf(track), next = false) }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("キャンセル") } },
    )
}

// ダウンロードの進み具合。どの画面でも、ミニプレーヤーの上に出す
@Composable
private fun DownloadBar(model: AppModel, queue: DownloadQueue) {
    // 通知を出せない設定でも、ダウンロードは続く。最初の 1 回だけ、通知を出してよいかを尋ねる
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) { if (Build.VERSION.SDK_INT >= 33) ask.launch(Manifest.permission.POST_NOTIFICATIONS) }
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("ダウンロード中　${queue.finished} / ${queue.total} 曲", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { model.cancelDownloads() }) { Text("中止") }
        }
        LinearProgressIndicator({ queue.finished.toFloat() / queue.total }, Modifier.fillMaxWidth().padding(end = 8.dp))
    }
}

private val TABS = listOf(
    Triple(Screen.Home, "ホーム", MujicaIcons.Home),
    Triple(Screen.Library, "ライブラリ", MujicaIcons.Library),
    Triple(Screen.Search, "検索", MujicaIcons.Search),
)

// タブレットの左のメニュー
@Composable
private fun SideRail(model: AppModel) {
    NavigationRail(containerColor = Color.Transparent) {
        TABS.forEach { (target, label, icon) ->
            NavigationRailItem(
                selected = model.root == target,
                onClick = { model.openRoot(target) },
                icon = { Icon(icon, null) },
                label = { Text(label) },
            )
        }
    }
}

@Composable
private fun BottomBar(model: AppModel, modifier: Modifier = Modifier, divider: Boolean = true) {
    val root = model.root
    Surface(modifier, color = MaterialTheme.colorScheme.background) {
        Column {
            if (divider) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                TABS.forEach { (target, label, icon) ->
                    val selected = root == target
                    val color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 56.dp)
                            .clickable(role = Role.Tab) { model.openRoot(target) }
                            .semantics { this.selected = selected }
                            .padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Icon(icon, null, tint = color)
                        Text(label, style = MaterialTheme.typography.labelSmall, color = color)
                    }
                }
            }
        }
    }
}

// 再生サービスへの接続を作る。準備ができるまでは null。
@Composable
private fun rememberPlaybackController(): MediaController? {
    val context = LocalContext.current
    var controller by remember { mutableStateOf<MediaController?>(null) }
    DisposableEffect(context) {
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener({ controller = runCatching { future.get() }.getOrNull() }, ContextCompat.getMainExecutor(context))
        onDispose {
            MediaController.releaseFuture(future)
        }
    }
    return controller
}
