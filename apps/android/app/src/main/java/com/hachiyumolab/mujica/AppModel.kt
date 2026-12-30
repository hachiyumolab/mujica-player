package com.hachiyumolab.mujica

import java.io.Serializable
import androidx.lifecycle.SavedStateHandle
import android.os.Bundle
import android.app.Application
import android.net.Uri
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.coroutineContext
import java.io.FileNotFoundException
import java.io.IOException
import java.time.LocalDate

// 画面の行き先
internal sealed interface Screen : Serializable {
    data object Home : Screen
    data object Library : Screen
    data object Search : Screen
    data object Settings : Screen
    data class AlbumPage(val key: AlbumKey) : Screen
    data class ArtistPage(val name: String) : Screen
    data class GenrePage(val name: String) : Screen
    data class PlaylistPage(val id: String) : Screen
    data class MarkPage(val kind: TrackMark) : Screen
    data object SeasonPage : Screen
    data class AddSongs(val playlistId: String) : Screen // プレイリストに入れる曲を選ぶ
}

internal enum class HomeTab(val label: String) { PICKS("おすすめ"), REFLECTION("振り返り") }

internal enum class LibraryTab(val label: String) {
    PLAYLISTS("プレイリスト"), ARTISTS("アーティスト"), ALBUMS("アルバム"), GENRES("ジャンル"), SONGS("曲"), DEVICE("端末の曲")
}

// 失敗の理由を、画面に出せる言葉にする。日本語でない例外の文は、そのまま見せない
internal fun friendlyError(error: Throwable): String =
    error.message?.takeIf { text -> text.any { it in '\u3040'..'\u30ff' || it in '\u4e00'..'\u9fff' } }
        ?: if (error is IOException && error !is FileNotFoundException) "サーバーに接続できません" else "エラーが発生しました"

// 画面の下に短く出すお知らせ。undo があれば「元に戻す」を付ける
internal class Notice(val message: String, val undo: (() -> Unit)?)

// アプリの状態と操作。画面を回転させても、別の画面に移っても、ここに残る。
internal class AppModel(application: Application, state: SavedStateHandle) : AndroidViewModel(application) {
    private val context get() = getApplication<Application>()

    var baseUrl by mutableStateOf(ConnectionSettings.baseUrl(application))
        private set
    var deviceMode by mutableStateOf(ConnectionSettings.deviceMode(application))
        private set
    val needsConnection: Boolean get() = baseUrl.isBlank() && !deviceMode

    private var catalog by mutableStateOf<List<Track>>(emptyList())
    var saved by mutableStateOf<List<Track>>(emptyList())
        private set
    var loading by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<String?>(null)
        private set
    var playlists by mutableStateOf(PlaylistCache.read(application, ConnectionSettings.baseUrl(application)))
        private set

    // サーバーに接続していなければ、端末にある曲がライブラリになる
    private val split by derivedStateOf { splitMissing(catalog, savedIds) }
    val library: List<Track> by derivedStateOf { if (baseUrl.isBlank()) saved else split.first }
    val missing: List<Track> get() = split.second // ファイルが見つからない曲。設定の「データ」にだけ出す
    val savedIds: Set<String> by derivedStateOf { saved.mapTo(HashSet()) { it.id } }
    val byId: Map<String, Track> by derivedStateOf { saved.associateBy { it.id } + split.first.associateBy { it.id } }
    private val byHash by derivedStateOf { byId.values.filter { !it.contentHash.isNullOrBlank() }.associateBy { it.contentHash } }
    val albums: List<Album> by derivedStateOf { albumsOf(library) }
    val artists: List<TrackGroup> by derivedStateOf { artistsOf(albums) }
    val genres: List<TrackGroup> by derivedStateOf { genresOf(albums) }

    private val syncWake = Channel<Unit>(Channel.CONFLATED)
    var marks by mutableStateOf(newMarks(ConnectionSettings.baseUrl(application)))
        private set
    var syncFailed by mutableStateOf(false)
        private set

    private fun newMarks(endpoint: String) = TrackMarks(context, endpoint) { syncWake.trySend(Unit) }

    // ---- 画面の行き来 ----
    // 開いていたページは、下の帯のタブごとに残す
    private val stacks = listOf(Screen.Home, Screen.Library, Screen.Search).associateWith { mutableStateListOf<Screen>(it) }
    var root by mutableStateOf<Screen>(Screen.Home)
        private set
    val stack: MutableList<Screen> get() = stacks.getValue(root)
    val screen: Screen get() = stack.last()
    var homeTab by mutableStateOf(HomeTab.PICKS)
    var libraryTab by mutableStateOf(LibraryTab.PLAYLISTS)
    var query by mutableStateOf("")
    var songFilter by mutableStateOf(SongFilter())
    private val preferences = application.getSharedPreferences("mujica", Application.MODE_PRIVATE)
    var songSort by mutableStateOf(SongSort.entries.firstOrNull { it.name == preferences.getString("songs.sort", null) } ?: SongSort.DEFAULT)
        private set
    var songSortDescending by mutableStateOf(preferences.getBoolean("songs.sort.descending", false))
        private set

    // 選んである並び順をもう一度選ぶと、向きが逆になる
    fun sortSongs(sort: SongSort) {
        songSortDescending = if (sort == songSort) !songSortDescending else sort.descFirst
        songSort = sort
        preferences.edit().putString("songs.sort", sort.name).putBoolean("songs.sort.descending", songSortDescending).apply()
    }
    var playerOpen by mutableStateOf(false)
    var lyricsOpen by mutableStateOf(false) // 再生画面で、ジャケットの代わりに歌詞を見せているか
    var picking by mutableStateOf<List<Track>?>(null) // 「プレイリストに追加」で選んでいる曲

    // アプリが裏で終わったあとに戻っても、同じページから続けられるようにする
    init {
        state.get<Bundle>("pages")?.let { saved ->
            saved.classLoader = AppModel::class.java.classLoader
            // 更新の前に保存した内容は読めないことがある。そのときは最初の画面から始める
            runCatching {
                @Suppress("DEPRECATION", "UNCHECKED_CAST")
                val pages = saved.getSerializable("stacks") as List<List<Screen>>
                val opened = pages.first { it.first().toString() == saved.getString("root") }.first()
                pages.forEach { page -> stacks.getValue(page.first()).apply { clear(); addAll(page) } }
                root = opened
                homeTab = HomeTab.valueOf(saved.getString("homeTab")!!)
                libraryTab = LibraryTab.valueOf(saved.getString("libraryTab")!!)
                query = saved.getString("query")!!
            }
        }
        state.setSavedStateProvider("pages") {
            Bundle().apply {
                putSerializable("stacks", ArrayList(stacks.values.map { ArrayList(it) }))
                putString("root", root.toString())
                putString("homeTab", homeTab.name)
                putString("libraryTab", libraryTab.name)
                putString("query", query)
            }
        }
    }

    // 一覧の位置は画面ごとに覚えて、戻ったときに同じ場所を見せる
    private val listStates = HashMap<Any, LazyListState>()
    private val gridStates = HashMap<Any, LazyGridState>()
    private var positionReset by mutableStateOf(0) // 位置を捨てたら、画面を描き直す
    fun listState(key: Any): LazyListState = positionReset.let { listStates.getOrPut(key) { LazyListState() } }
    fun gridState(key: Any): LazyGridState = positionReset.let { gridStates.getOrPut(key) { LazyGridState() } }

    var openShelves by mutableStateOf(emptySet<Any>()) // 「すべて表示」で開いた棚
        private set
    fun toggleShelf(key: Any) { openShelves = if (key in openShelves) openShelves - key else openShelves + key }

    fun open(next: Screen) {
        playerOpen = false
        if (screen == next) return
        listStates.remove(next)
        stack.add(next)
    }

    // 2 列のときに一覧から開く。右のページは積まずに入れ替える
    fun show(next: Screen) {
        if (screen != next) stack.subList(1, stack.size).clear()
        open(next)
    }

    fun openRoot(root: Screen) {
        // 同じタブをもう一度押したら、最初の画面に戻る。最初の画面なら、一覧の先頭に戻る
        if (this.root == root) {
            if (stack.size > 1) {
                stack.subList(1, stack.size).clear()
            } else {
                val shown = listOf(root, "$root:$libraryTab", "$root:reflection")
                shown.forEach { listStates.remove(it); gridStates.remove(it) }
                positionReset++
            }
        }
        playerOpen = false
        this.root = root
    }

    fun back(): Boolean {
        if (playerOpen) {
            playerOpen = false
        } else if (stack.size > 1) {
            stack.removeAt(stack.lastIndex)
        } else if (root != Screen.Home) {
            root = Screen.Home
        } else {
            return false
        }
        return true
    }

    // ---- お知らせ ----
    private val noticeChannel = Channel<Notice>(Channel.BUFFERED)
    val notices = noticeChannel.receiveAsFlow()
    fun notify(message: String, undo: (() -> Unit)? = null) {
        noticeChannel.trySend(Notice(message, undo))
    }

    // サーバーで消したものを元に戻す。失敗したら、もう一度押せるようにして知らせる
    private fun undoing(restore: suspend () -> Unit): () -> Unit = {
        viewModelScope.launch {
            try {
                restore()
                notify("元に戻しました")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("元に戻せませんでした：${friendlyError(e)}", undoing(restore))
            }
        }
    }

    // ---- 読み込み ----
    private var loadJob: Job? = null
    private var loadedAt = 0L

    init {
        reloadSaved()
        refresh()
    }

    fun reloadSaved() {
        viewModelScope.launch {
            saved = OfflineStore.savedTracks(context) + DeviceMusic.list(context)
        }
    }

    fun refresh() {
        val endpoint = baseUrl
        loadJob?.cancel()
        if (endpoint.isBlank()) {
            loading = false
            loadError = null
            return
        }
        loadJob = viewModelScope.launch {
            loading = true
            if (catalog.isEmpty()) catalog = withContext(Dispatchers.IO) { CatalogCache.read(context, endpoint) }
            try {
                val fresh = MujicaApi.listAllTracks(endpoint)
                catalog = fresh
                loadError = null
                loadedAt = System.currentTimeMillis()
                withContext(Dispatchers.IO) { CatalogCache.save(context, endpoint, fresh) }
                refreshPlaylists(endpoint)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                loadError = friendlyError(e)
            } finally {
                // 後から始めた読み込みがあれば、その表示はそのままにする
                if (loadJob === coroutineContext[Job]) loading = false
            }
        }
    }

    // ---- 画面を表示している間の同期 ----
    private var foregroundJob: Job? = null

    fun onForeground() {
        today = LocalDate.now()
        Downloads.onScreen = ::notify
        Downloads.resume(context)
        if (foregroundJob?.isActive == true) return
        if (System.currentTimeMillis() - loadedAt > 60_000 && loadJob?.isActive != true) refresh()
        foregroundJob = viewModelScope.launch {
            launch { syncListeningLoop() }
            launch {
                while (true) {
                    delay(30_000)
                    val endpoint = baseUrl
                    if (endpoint.isBlank()) continue
                    // サーバーにつながるようになったら、読めなかった曲の一覧を取り直す
                    runCatching { refreshPlaylists(endpoint) }.onSuccess { if (loadError != null) refresh() }
                }
            }
        }
    }

    fun onBackground() {
        Downloads.onScreen = null
        foregroundJob?.cancel()
        foregroundJob = null
    }

    private suspend fun syncListeningLoop() {
        while (true) {
            val endpoint = baseUrl
            if (endpoint.isNotBlank()) {
                try {
                    syncListening(context, endpoint, marks, byId.values + missing)
                    syncFailed = false
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    syncFailed = true
                }
            }
            withTimeoutOrNull(20_000L) { syncWake.receive() }
        }
    }

    fun toggleMark(kind: TrackMark, track: Track) = marks.toggle(kind, track)
    fun isMarked(kind: TrackMark, track: Track) = marks.contains(kind, track)
    fun marksOf(track: Track) = marks.of(track)
    fun marked(kind: TrackMark): List<Track> = marks.select(kind, byId.values)

    // ---- 季節の曲 ----
    var season by mutableStateOf<SeasonPick?>(null) // 今の時期に合う曲。足りなければ null
        private set
    private var today by mutableStateOf(LocalDate.now())
    val seasonDictionary by lazy {
        SeasonDictionary(context.assets.open("seasons.json").bufferedReader().use { it.readText() })
    }

    // ---- 検索の読み ----
    var readingsReady by mutableStateOf(false) // 読みの表を読み込んだか。一致するものが変わるので、検索の結果を作り直す
        private set

    // 読みの表は大きいので、最初に検索したときに、画面とは別のスレッドで読み込む
    suspend fun loadReadings() {
        if (readingsReady) return
        withContext(Dispatchers.Default) {
            fun lines(name: String) = context.assets.open("$name.txt").bufferedReader().readLines().asSequence()
            readingTables = readingTables ?: ReadingTables(lines("kanji"), lines("english"), lines("sounds"))
            searchTracks(library, "ああ") // 曲名の読みを先に調べておき、入力中の画面を待たせない
        }
        readingsReady = true
    }

    // 曲・評価・調整・日付のどれかが変わったら選び直す。曲が多いと時間がかかるので、画面とは別のスレッドで選ぶ
    private suspend fun followSeason() = snapshotFlow {
        val marks = marks
        Triple(library.filterNot { marks.contains(TrackMark.DISLIKE, it) }, marks.seasonRecords(), today)
    }.collectLatest { (candidates, records, day) ->
        season = withContext(Dispatchers.Default) {
            seasonDictionary.pick(candidates, day) { season, track -> records.seasonMode(season, track) }
        }
    }

    init {
        viewModelScope.launch { followSeason() }
    }

    // 「季節の曲に追加」の小窓で「決定」を押したとき。choices は、チェックを変えた季節だけ
    fun setSeasons(track: Track, choices: Map<String, Boolean>) {
        if (choices.isEmpty()) return
        choices.forEach { (season, on) -> marks.setSeason(season, track, if (on) SEASON_ADD else null) }
        val (season, on) = choices.entries.first()
        notify(
            if (choices.size > 1) "季節の曲を変更しました"
            else "「${track.displayTitle}」を「${SEASON_TITLES.getValue(season)}」${if (on) "に追加しました" else "から外しました"}",
        )
    }

    // 手で足した曲は足したのを取り消し、自動で入った曲は「外した」と記録する
    fun leaveSeason(track: Track) {
        val pick = season ?: return
        val marks = marks
        val manual = track.id in pick.manual
        marks.setSeason(pick.season, track, if (manual) null else SEASON_HIDE)
        notify("「${track.displayTitle}」を季節の曲から外しました") {
            marks.setSeason(pick.season, track, if (manual) SEASON_ADD else null)
        }
    }

    // 曲 ID が変わっても、同じ音源なら見つけられるようにする
    fun resolve(entry: PlaybackHistoryEntry): Track? = byId[entry.trackId] ?: entry.contentHash?.let { byHash[it] }

    // ---- 接続先 ----
    var connecting by mutableStateOf(false)
        private set
    var connectError by mutableStateOf<String?>(null)

    // 接続を確かめてから保存する。接続先が変わったら onChanged を呼ぶ（再生中の曲を止めるため）
    fun connect(input: String, onChanged: () -> Unit, onDone: () -> Unit) {
        if (connecting) return
        val endpoint = normalizeServerUrl(input)
        if (endpoint.isEmpty()) {
            connectError = "サーバーの URL を入力してください"
            return
        }
        connecting = true
        connectError = null
        viewModelScope.launch {
            try {
                if (!MujicaApi.health(endpoint)) {
                    connectError = "Muj¡c@ のサーバーではありません。URL を確認してください。"
                    return@launch
                }
                ConnectionSettings.saveBaseUrl(context, endpoint)
                if (endpoint != baseUrl) {
                    onChanged()
                    switchServer(endpoint)
                } else {
                    refresh()
                }
                notify("接続しました")
                onDone()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                connectError = "接続できませんでした。URL とネットワークを確認してください。"
            } finally {
                connecting = false
            }
        }
    }

    private fun switchServer(endpoint: String) {
        loadJob?.cancel()
        baseUrl = endpoint
        catalog = emptyList()
        playlists = PlaylistCache.read(context, endpoint)
        marks = newMarks(endpoint)
        songFilter = SongFilter()
        jobs = emptyList()
        loading = false
        loadedAt = 0
        loadError = null
        stacks.values.forEach { pages -> pages.removeAll { it !in stacks && it !is Screen.Settings } }
        refresh()
        syncWake.trySend(Unit)
    }

    fun forgetServer(onChanged: () -> Unit) {
        ConnectionSettings.saveBaseUrl(context, "")
        useDeviceOnly()
        onChanged()
        switchServer("")
        notify("接続先を削除しました")
    }

    fun useDeviceOnly() {
        ConnectionSettings.useDeviceMode(context)
        deviceMode = true
        libraryTab = LibraryTab.DEVICE
    }

    // ---- ジャンルの編集 ----
    var editingGenres by mutableStateOf(false)
        private set

    // タグを書けるのは、サーバーにファイルがある曲だけ
    fun genreEditable(tracks: List<Track>): List<Track> =
        if (baseUrl.isBlank() || offline || loadError != null) emptyList()
        else tracks.filter { it.deviceUri == null && !it.sourceMissing }

    fun editGenres(tracks: List<Track>, choices: Map<String, Boolean>) {
        val changes = tracks.map { it to withGenres(it.genre, choices) }.filter { (track, to) -> to != track.genre.orEmpty() }
        if (changes.isEmpty() || editingGenres) return
        val endpoint = baseUrl
        viewModelScope.launch {
            editingGenres = true
            val done = mutableListOf<Pair<Track, String>>() // 変更後の曲と、変更前のジャンル
            var failure: Exception? = null
            try {
                // タグを書くと曲のハッシュが変わるので、未送信の評価は先に送っておく（送れなくても編集は進める）
                runCatching { syncListening(context, endpoint, marks, byId.values + missing) }
                for ((track, to) in changes) {
                    if (changes.size > 1) notify("ジャンルを変更しています（${done.size} / ${changes.size}）")
                    val updated = MujicaApi.editGenre(endpoint, track.id, to, track.genre.orEmpty())
                    done += updated to track.genre.orEmpty()
                    OfflineStore.update(context, updated)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failure = e
            } finally {
                editingGenres = false
            }
            reloadSaved()
            refresh()
            syncWake.trySend(Unit)
            val undo = if (done.isEmpty()) null else undoing {
                try {
                    done.forEach { (track, before) ->
                        OfflineStore.update(context, MujicaApi.editGenre(endpoint, track.id, before, track.genre.orEmpty()))
                    }
                } finally {
                    reloadSaved()
                    refresh()
                    syncWake.trySend(Unit)
                }
            }
            val error = failure
            notify(
                when {
                    error != null && done.isEmpty() -> "変更できませんでした：${friendlyError(error)}"
                    error != null -> "${done.size} 曲のジャンルを変更しました。${changes.size - done.size} 曲は変更できませんでした：${friendlyError(error)}"
                    done.size == 1 -> "ジャンルを変更しました"
                    else -> "${done.size} 曲のジャンルを変更しました"
                },
                undo,
            )
        }
    }

    // ---- ファイルが見つからない曲 ----
    var missingBusy by mutableStateOf(false)
        private set

    private fun editMissing(failure: String, work: suspend (String) -> Unit) {
        if (missingBusy) return
        missingBusy = true
        viewModelScope.launch {
            try {
                work(baseUrl)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("$failure：${friendlyError(e)}")
            } finally {
                missingBusy = false
            }
        }
    }

    fun findNewLocation(track: Track, onFound: (List<RelinkCandidate>) -> Unit) =
        editMissing("候補を検索できませんでした") { onFound(MujicaApi.relinkCandidates(it, track.id)) }

    fun relink(track: Track, path: String, onDone: () -> Unit) = editMissing("更新できませんでした") {
        MujicaApi.relinkTrack(it, track.id, path)
        notify("ファイルの場所を更新しました：$path")
        onDone()
        refresh()
    }

    fun removeMissing(tracks: List<Track>) = editMissing("ライブラリから外せませんでした") { endpoint ->
        try {
            tracks.forEach { MujicaApi.removeTrack(endpoint, it.id) }
            // プレイリストの中の位置も元どおりになるように、外したときと逆の順で戻す
            val removed = tracks.toMutableList()
            notify("${tracks.size} 曲をライブラリから外しました", undoing {
                try {
                    while (removed.isNotEmpty()) {
                        MujicaApi.restoreDeleted(endpoint, removed.last().id)
                        removed.removeAt(removed.lastIndex) // 途中で失敗したら、次は残りから戻す
                    }
                } finally {
                    refresh()
                }
            })
        } finally {
            refresh() // 途中で失敗しても、外せた曲は一覧に反映する
        }
    }

    // ---- 端末の曲と、端末への保存 ----
    var downloading by mutableStateOf<DownloadQueue?>(null)
        private set
    val savingIds: Set<String> by derivedStateOf { downloading?.tracks?.mapTo(HashSet()) { it.id }.orEmpty() }
    var offline by mutableStateOf(false) // 端末が圏外か
        private set

    // 今は再生できない曲か（サーバーにあり、ダウンロードしていない曲を、つながらないときに見分ける）
    fun unreachable(track: Track): Boolean =
        (offline || loadError != null) && track.deviceUri == null && track.id !in savedIds

    init {
        NetworkStatus.watch(application)
        viewModelScope.launch { NetworkStatus.offline.collect { offline = it } }
        viewModelScope.launch {
            Downloads.queue.collect { queue ->
                val finished = downloading?.saved != queue?.saved
                downloading = queue
                if (finished) saved = OfflineStore.savedTracks(context) + DeviceMusic.list(context)
            }
        }
    }

    fun save(tracks: List<Track>) {
        val endpoint = baseUrl
        val targets = tracks.distinctBy { it.id }.filter { it.deviceUri == null && it.id !in savedIds && it.id !in savingIds && !it.sourceMissing }
        if (targets.isEmpty()) return
        Downloads.add(context, endpoint, targets)
    }

    fun cancelDownloads() = Downloads.cancel(context)

    fun removeSaved(tracks: List<Track>) {
        viewModelScope.launch {
            try {
                tracks.filter { it.deviceUri == null && it.id in savedIds }.forEach { OfflineStore.remove(context, it.id) }
                tracks.filter { it.deviceUri != null }.forEach { DeviceMusic.remove(context, it) }
                saved = OfflineStore.savedTracks(context) + DeviceMusic.list(context)
                notify(if (tracks.all { it.deviceUri != null }) "一覧から削除しました" else "ダウンロードを削除しました")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("削除できませんでした")
            }
        }
    }

    fun addDeviceMusic(uris: List<Uri>) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            val (added, failed) = DeviceMusic.add(context, uris)
            saved = OfflineStore.savedTracks(context) + DeviceMusic.list(context)
            notify("$added 曲を追加しました" + if (failed > 0) "（$failed 曲は読み込めませんでした）" else "")
        }
    }

    // ---- アップロード ----
    var uploadProgress by mutableStateOf<String?>(null)
        private set

    fun upload(uris: List<Uri>, folder: String = "") {
        val endpoint = baseUrl
        if (uris.isEmpty() || endpoint.isBlank()) return
        if (uploadProgress != null) {
            notify("アップロードが終わってから、もう一度お試しください")
            return
        }
        uploadProgress = "アップロード中（1 / ${uris.size}）"
        viewModelScope.launch {
            var sent = 0
            var failure: String? = null
            try {
                for ((index, uri) in uris.withIndex()) {
                    uploadProgress = "アップロード中（${index + 1} / ${uris.size}）"
                    try {
                        val (name, size) = withContext(Dispatchers.IO) {
                            (UploadSource.displayName(context, uri) ?: "upload-$index") to UploadSource.size(context, uri)
                        }
                        MujicaApi.uploadTrack(endpoint, folder.trim().trim('/'), name, UriRequestBody(context, uri, size))
                        sent++
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: SecurityException) {
                        failure = "ファイルを読めません"
                    } catch (e: Exception) {
                        failure = friendlyError(e)
                    }
                }
            } finally {
                uploadProgress = null
            }
            notify(
                if (failure == null) "$sent 曲をアップロードしました"
                else "${uris.size - sent} 曲をアップロードできませんでした：$failure",
            )
            if (sent > 0) refresh()
        }
    }

    // ---- プレイリスト ----
    private val playlistLock = Mutex()
    var movingPlaylist by mutableStateOf(false)
        private set

    private fun applyPlaylists(endpoint: String, updated: List<Playlist>) {
        if (baseUrl != endpoint) return
        playlists = updated
        PlaylistCache.save(context, endpoint, updated)
    }

    private suspend fun refreshPlaylists(endpoint: String) = playlistLock.withLock {
        applyPlaylists(endpoint, MujicaApi.listPlaylists(endpoint))
    }

    private fun editPlaylists(failure: String, onResult: (Boolean) -> Unit = {}, work: suspend (String) -> Unit) {
        val endpoint = baseUrl
        if (endpoint.isBlank()) return
        viewModelScope.launch {
            try {
                playlistLock.withLock { work(endpoint) }
                onResult(true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("$failure：${friendlyError(e)}")
                onResult(false)
            }
        }
    }

    // 曲を選ばずに作ったときは、続けて曲を追加できるように、そのページを開く
    fun createPlaylist(name: String, trackIds: List<String> = emptyList()) = editPlaylists("作成できませんでした") { endpoint ->
        var created = MujicaApi.createPlaylist(endpoint, name)
        if (trackIds.isNotEmpty()) created = MujicaApi.setPlaylistTracks(endpoint, created.id, trackIds.distinct())
        applyPlaylists(endpoint, playlists + created)
        if (trackIds.isEmpty()) open(Screen.PlaylistPage(created.id))
        notify("「${created.name}」を作成しました")
    }

    fun renamePlaylist(id: String, name: String) = editPlaylists("名前を変更できませんでした") { endpoint ->
        val renamed = MujicaApi.renamePlaylist(endpoint, id, name)
        applyPlaylists(endpoint, playlists.map { if (it.id == id) renamed else it })
    }

    fun deletePlaylist(target: Playlist) = editPlaylists("削除できませんでした") { endpoint ->
        MujicaApi.deletePlaylist(endpoint, target.id)
        applyPlaylists(endpoint, playlists.filterNot { it.id == target.id })
        stacks.values.forEach { it.remove(Screen.PlaylistPage(target.id)) }
        notify("「${target.name}」を削除しました", undoing {
            MujicaApi.restoreDeleted(endpoint, target.id)
            refreshPlaylists(endpoint)
        })
    }

    private fun setTracks(
        id: String,
        onResult: (Boolean) -> Unit = {},
        done: (before: List<String>, after: List<String>) -> Unit = { _, _ -> },
        edit: (List<String>) -> List<String>,
    ) =
        editPlaylists("プレイリストを変更できませんでした", onResult) { endpoint ->
            val latest = MujicaApi.readPlaylist(endpoint, id)
            val ids = edit(latest.trackIds)
            val result = if (ids == latest.trackIds) latest else MujicaApi.setPlaylistTracks(endpoint, id, ids)
            applyPlaylists(endpoint, playlists.map { if (it.id == id) result else it })
            done(latest.trackIds, ids)
        }

    fun addToPlaylist(target: Playlist, trackIds: List<String>, onResult: (Boolean) -> Unit = {}) =
        setTracks(target.id, onResult, { before, after ->
            notify(
                if (after.size > before.size) "「${target.name}」に追加しました"
                else if (trackIds.size == 1) "この曲はすでに「${target.name}」に入っています"
                else "選んだ曲はすでに「${target.name}」に入っています",
            )
        }) { ids -> ids + trackIds.distinct().filterNot { it in ids } }

    fun removeFromPlaylist(target: Playlist, track: Track) = setTracks(target.id, done = { before, after ->
        if (after.size < before.size) notify("「${track.displayTitle}」を「${target.name}」から外しました") {
            // 外す前と同じ位置に戻す。そのあいだに足された曲は残す
            setTracks(target.id) { ids -> PlaylistOrder.restore(ids, before, track.id) }
        }
    }) { ids -> ids.filterNot { it == track.id } }

    fun moveInPlaylist(id: String, first: String, second: String) = setTracks(id) { ids -> PlaylistOrder.swap(ids, first, second) }

    fun movePlaylist(first: String, second: String) {
        if (movingPlaylist) return
        movingPlaylist = true
        val endpoint = baseUrl
        viewModelScope.launch {
            try {
                playlistLock.withLock {
                    val ids = MujicaApi.listPlaylists(endpoint).map(Playlist::id)
                    val moved = PlaylistOrder.swap(ids, first, second)
                    if (moved != ids) MujicaApi.reorderPlaylists(endpoint, moved)
                    applyPlaylists(endpoint, MujicaApi.listPlaylists(endpoint))
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("並び順を保存できませんでした：${friendlyError(e)}")
            } finally {
                movingPlaylist = false
            }
        }
    }

    // ---- フォルダの取り込み ----
    var jobs by mutableStateOf<List<ImportJob>>(emptyList())
        private set
    var jobsTick by mutableStateOf(0)
        private set

    // 取り込みが動いている間は、数秒ごとに読み直す
    suspend fun watchJobs() {
        val endpoint = baseUrl
        if (endpoint.isBlank()) return
        var wasActive = false
        while (true) {
            try {
                jobs = MujicaApi.listImportJobs(endpoint)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (!wasActive) return
                delay(3000) // 取り込み中に一度だけ通信できなくても、進み具合の表示を止めない
                continue
            }
            if (jobs.none { ImportJobs.isActive(it.status) }) break
            wasActive = true
            delay(3000)
        }
        if (wasActive) refresh()
    }

    fun startImport(path: String) {
        viewModelScope.launch {
            try {
                val job = MujicaApi.startImportJob(baseUrl, path.trim().trim('/'))
                jobs = listOf(job) + jobs.filterNot { it.id == job.id }
                notify("取り込みを開始しました")
                jobsTick++
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("取り込みを開始できませんでした：${friendlyError(e)}")
            }
        }
    }

    fun jobAction(job: ImportJob, action: String) {
        viewModelScope.launch {
            try {
                val updated = MujicaApi.importJobAction(baseUrl, job.id, action)
                jobs = jobs.map { if (it.id == updated.id) updated else it }
                jobsTick++
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notify("操作できませんでした：${friendlyError(e)}")
            }
        }
    }
}
