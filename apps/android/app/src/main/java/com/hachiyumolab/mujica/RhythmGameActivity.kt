package com.hachiyumolab.mujica

import android.app.AlertDialog
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

// リズムゲームの名前。ホームのカードと、終了の確認に出す
internal const val RIZM = "Muj¡c@R¡ZM"

// サーバーの PWA で遊ぶ。譜面・判定・記録はブラウザー版と共通。
class RhythmGameActivity : ComponentActivity() {
    private var webView: WebView? = null
    private var closeDialog: AlertDialog? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val launchUrl = runCatching {
            MujicaApi.buildUrl(ConnectionSettings.baseUrl(this), "/rizm/", mapOf("from" to "android"))
        }.getOrNull()
        val origin = launchUrl?.let(Uri::parse)
        if (launchUrl == null || origin == null || origin.host.isNullOrBlank()) {
            finish()
            return
        }

        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }

        val browser = WebView(this).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url
                    // 終了の合図はゲーム本体のページからだけ受け付ける。
                    if (request.isForMainFrame && url.scheme == "mujica" && url.host == "close") {
                        finish()
                        return true
                    }
                    // 接続先のサーバー以外へ移動しない。
                    return !sameOrigin(origin, url)
                }
            }
        }
        webView = browser
        setContentView(browser)
        browser.loadUrl(launchUrl)

        // ゲームの進行中は、PWA 側の終了確認を先に出す。
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                browser.evaluateJavascript(
                    "window.dispatchEvent(new Event('mujica-rhythm-back', {cancelable:true}))",
                ) { result ->
                    // 読み込み失敗時や古いサーバーでも閉じられるようにする。
                    if (result != "false" && !isFinishing && !isDestroyed) confirmClose()
                }
            }
        })
    }

    private fun confirmClose() {
        if (closeDialog?.isShowing == true) return
        closeDialog = AlertDialog.Builder(this)
            .setMessage("$RIZM を終了しますか？")
            .setPositiveButton("終了") { _, _ -> finish() }
            .setNegativeButton("キャンセル", null)
            .show()
    }

    override fun onPause() {
        // 画面ロックやアプリの切り替え時にも、ゲームの時間と音を止める。
        webView?.evaluateJavascript("window.dispatchEvent(new Event('mujica-rhythm-pause'))", null)
        webView?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
    }

    override fun onDestroy() {
        closeDialog?.dismiss()
        webView?.let { browser ->
            browser.stopLoading()
            (browser.parent as? ViewGroup)?.removeView(browser)
            browser.destroy()
        }
        webView = null
        super.onDestroy()
    }

    private fun sameOrigin(a: Uri, b: Uri): Boolean {
        fun effectivePort(uri: Uri) = if (uri.port != -1) uri.port else if (uri.scheme == "https") 443 else 80
        return a.scheme.equals(b.scheme, ignoreCase = true) &&
            a.host.equals(b.host, ignoreCase = true) &&
            effectivePort(a) == effectivePort(b)
    }
}
