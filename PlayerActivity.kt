package com.renpocket.game

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.window.OnBackInvokedDispatcher
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.chaquo.python.PyObject
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.util.Locale

class PlayerActivity : Activity() {

    private lateinit var webView: WebView
    private var pyHostModule: PyObject? = null
    private lateinit var gamePyDir: File

    private inner class PlayerBridge {
        @JavascriptInterface
        fun loadSaves(): String {
            return getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_SAVES, "{}") ?: "{}"
        }

        @JavascriptInterface
        fun saveSaves(json: String) {
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_SAVES, json)
                .apply()
        }

        @JavascriptInterface
        fun pyCall(reqJson: String): String {
            return try {
                val mod = pyHostModule ?: initPythonHost()
                if (mod == null) {
                    JSONObject().put("ok", false).put("error", "CPython не инициализирован").toString()
                } else {
                    val enriched = enrichGameDir(reqJson)
                    mod.callAttr("handle_request_json", "player", enriched).toString()
                }
            } catch (t: Throwable) {
                JSONObject()
                    .put("ok", false)
                    .put("error", "${t.message ?: t.javaClass.simpleName}")
                    .toString()
            }
        }

        @JavascriptInterface
        fun exitGame() {
            runOnUiThread { finish() }
        }
    }

    private fun enrichGameDir(reqJson: String): String {
        return try {
            val obj = JSONObject(reqJson)
            val op = obj.optString("op")
            if ((op == "reset" || op == "sync_meta") && !obj.has("gameDir")) {
                obj.put("gameDir", gamePyDir.absolutePath)
            }
            obj.toString()
        } catch (_: Exception) {
            reqJson
        }
    }

    private fun extractUserPythonModules() {
        gamePyDir = File(filesDir, "game_py").apply { mkdirs() }
        try {
            val names = assets.list("game") ?: return
            for (name in names) {
                if (!name.endsWith(".py") || name == "rnpk_py_host.py") continue
                assets.open("game/$name").use { inp ->
                    File(gamePyDir, name).outputStream().use { out -> inp.copyTo(out) }
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun initPythonHost(): PyObject? {
        return try {
            if (!Python.isStarted()) {
                Python.start(AndroidPlatform(applicationContext))
            }
            val mod = Python.getInstance().getModule("rnpk_py_host")
            pyHostModule = mod
            mod
        } catch (_: Throwable) {
            null
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.setBackgroundColor(Color.parseColor("#000000"))

        extractUserPythonModules()
        initPythonHost()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#000000"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            overScrollMode = View.OVER_SCROLL_NEVER
            addJavascriptInterface(PlayerBridge(), "RenPocketPlayerBridge")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.scheme == "https" && uri.host == VIRTUAL_HOST) {
                        return serveAsset(uri)
                    }
                    return null
                }
            }
        }

        setContentView(webView)
        enableImmersiveMode()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT
            ) {
                handleHardwareBack()
            }
        }

        if (savedInstanceState == null) {
            webView.loadUrl("https://$VIRTUAL_HOST/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    private var lastBackAt = 0L

    private fun handleHardwareBack() {
        webView.evaluateJavascript(
            "window.RenPocketEngine && window.RenPocketEngine.handleBack ? String(window.RenPocketEngine.handleBack()) : 'exit';"
        ) { res ->
            val clean = res?.trim('"') ?: "exit"
            if (clean == "handled") {
                return@evaluateJavascript
            }
            val now = System.currentTimeMillis()
            if (now - lastBackAt < 1800L) {
                finish()
            } else {
                lastBackAt = now
                webView.evaluateJavascript(
                    "window.RenPocketEngine && window.RenPocketEngine.showNotify && window.RenPocketEngine.showNotify('Нажмите «Назад» ещё раз для выхода');",
                    null
                )
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        handleHardwareBack()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            handleHardwareBack()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }


    private fun serveAsset(uri: Uri): WebResourceResponse {
        val rawPath = uri.path?.removePrefix("/")?.ifEmpty { "index.html" } ?: "index.html"
        if (rawPath.contains("..") || rawPath.contains("\\")) {
            return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        val assetPath = "game/$rawPath"
        return try {
            val stream = assets.open(assetPath)
            val mime = guessMime(rawPath)
            val charset = if (mime.startsWith("text/") || mime == "application/javascript" || mime == "application/json") "UTF-8" else null
            WebResourceResponse(mime, charset, 200, "OK", mapOf("Cache-Control" to "no-cache"), stream)
        } catch (_: IOException) {
            WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream("Not found: $rawPath".toByteArray()))
        }
    }

    private fun guessMime(path: String): String {
        val lower = path.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".rpy") || lower.endsWith(".py") || lower.endsWith(".txt") -> "text/plain"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".gif") -> "image/gif"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".mp3") -> "audio/mpeg"
            lower.endsWith(".ogg") -> "audio/ogg"
            lower.endsWith(".wav") -> "audio/wav"
            lower.endsWith(".m4a") -> "audio/mp4"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".ttf") -> "font/ttf"
            lower.endsWith(".otf") -> "font/otf"
            lower.endsWith(".mp4") -> "video/mp4"
            lower.endsWith(".webm") -> "video/webm"
            else -> "application/octet-stream"
        }
    }

    private fun enableImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let { ctl ->
                ctl.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                ctl.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            )
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enableImmersiveMode()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        webView.evaluateJavascript("window.RenPocketEngine && window.RenPocketEngine.onAppPause && window.RenPocketEngine.onAppPause();", null)
        webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.evaluateJavascript("window.RenPocketEngine && window.RenPocketEngine.onAppResume && window.RenPocketEngine.onAppResume();", null)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val VIRTUAL_HOST = "renpocket.local"
        private const val PREFS_NAME = "renpocket_game_saves"
        private const val KEY_SAVES = "saves_json"
    }
}
