package com.renpocket.studio

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.View
import android.webkit.MimeTypeMap
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var store: ProjectStore
    private lateinit var runtimeHelper: CloudAndRuntimeHelper
    private lateinit var apkBuilder: LocalApkBuilder
    private lateinit var desktopPacker: DesktopPacker
    private lateinit var bridge: RenPocketBridge

    private var pendingProjectId: String? = null
    private var pendingIsAudio: Boolean = false
    private var pendingAssetKind: String = "image"
    private var pendingExportFile: File? = null
    private var pendingPkcs12Password: String = ""

    private val pickMediaLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val id = pendingProjectId ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        try {
            val fallbackName = when (pendingAssetKind) {
                "audio" -> "track.mp3"
                "font" -> "font.ttf"
                "video" -> "clip.mp4"
                else -> "image.png"
            }
            val name = queryFileName(uri) ?: fallbackName
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IOException("Не удалось прочитать выбранный файл")
            val rel = store.saveImportedAsset(id, name, bytes, pendingAssetKind)
            bridge.emitEvent("mediaImported", JSONObject().apply {
                put("projectId", id)
                put("path", rel)
                put("kind", pendingAssetKind)
                put("isAudio", pendingAssetKind == "audio")
            })
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка импорта: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private val pickIconLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val id = pendingProjectId ?: return@registerForActivityResult
        if (uri == null) return@registerForActivityResult
        try {
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IOException("Не удалось прочитать изображение иконки")
            store.saveProjectIcon(id, bytes)
            bridge.emitEvent("iconUpdated", JSONObject().put("projectId", id))
            Toast.makeText(this, "Иконка проекта обновлена", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка иконки: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }



    private val importPkcs12Launcher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IOException("Не удалось прочитать keystore")
            val fp = AlignedZipAndSigner.importPkcs12Keystore(File(filesDir, "signing"), bytes, pendingPkcs12Password)
            pendingPkcs12Password = ""
            bridge.emitEvent("signingKeyImported", JSONObject().put("fingerprint", fp))
            Toast.makeText(this, "Keystore PKCS#12 импортирован", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            pendingPkcs12Password = ""
            Toast.makeText(this, "Ошибка keystore: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private val importSigningKeyLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IOException("Не удалось прочитать ZIP ключа")
            val fp = AlignedZipAndSigner.importIdentityZip(File(filesDir, "signing"), bytes)
            bridge.emitEvent("signingKeyImported", JSONObject().put("fingerprint", fp))
            Toast.makeText(this, "Ключ подписи импортирован", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка импорта ключа: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private val importProjectZipLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IOException("Не удалось прочитать ZIP проекта")
            val meta = store.importProjectZip(bytes)
            bridge.emitEvent("projectImported", JSONObject().put("project", meta))
            Toast.makeText(this, "Проект импортирован: ${meta.optString("title")}", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка импорта проекта: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private val saveExportLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("*/*")
    ) { uri ->
        val src = pendingExportFile ?: return@registerForActivityResult
        pendingExportFile = null
        if (uri == null) return@registerForActivityResult
        try {
            contentResolver.openOutputStream(uri)?.use { out ->
                src.inputStream().use { inp -> inp.copyTo(out) }
            } ?: throw IOException("Не удалось открыть файл для записи")
            Toast.makeText(this, "Сохранено: ${src.name}", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка сохранения: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applySystemBars(isDark = false)

        if (!Python.isStarted()) {
            try { Python.start(AndroidPlatform(applicationContext)) } catch (_: Throwable) {}
        }
        store = ProjectStore(this)
        store.ensureDemoProject()
        runtimeHelper = CloudAndRuntimeHelper(this)
        apkBuilder = LocalApkBuilder(this, store, runtimeHelper)
        desktopPacker = DesktopPacker(store, runtimeHelper)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#ebebeb"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            overScrollMode = View.OVER_SCROLL_NEVER
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.scheme == "https" && uri.host == STUDIO_HOST) {
                        return interceptStudioRequest(uri)
                    }
                    return null
                }
            }
        }

        bridge = RenPocketBridge(this, webView, store, apkBuilder, desktopPacker, runtimeHelper)
        webView.addJavascriptInterface(bridge, "RenPocketNative")

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.RenPocketIDE && window.RenPocketIDE.handleBack && window.RenPocketIDE.handleBack();") { res ->
                    if (res != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })

        if (savedInstanceState == null) {
            webView.loadUrl("https://$STUDIO_HOST/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    private fun interceptStudioRequest(uri: Uri): WebResourceResponse {
        val rawPath = uri.path?.removePrefix("/")?.ifEmpty { "index.html" } ?: "index.html"
        if (rawPath.contains("..") || rawPath.contains("\\")) {
            return textResp(403, "Forbidden")
        }

        // Маршрут живого предпросмотра и медиафайлов проектов (same-origin, без CORS!)
        if (rawPath.startsWith("__preview/")) {
            val rest = rawPath.removePrefix("__preview/")
            val slash = rest.indexOf('/')
            if (slash <= 0) return textResp(404, "Bad preview URL")
            val projectId = rest.substring(0, slash)
            val subPath = rest.substring(slash + 1).ifEmpty { "player.html" }
            return servePreviewFile(projectId, subPath)
        }

        return serveAsset("studio/$rawPath", rawPath)
    }

    private fun servePreviewFile(projectId: String, subPath: String): WebResourceResponse {
        if (subPath.contains("..") || subPath.contains("\\")) return textResp(403, "Forbidden")
        return when (subPath) {
            "player.html", "index.html" -> serveAsset("player/renpocket_player.html", "index.html")
            "renpocket_player.css" -> serveAsset("player/renpocket_player.css", "renpocket_player.css")
            "renpocket_engine.js" -> serveAsset("player/renpocket_engine.js", "renpocket_engine.js")
            "project.json" -> try {
                val json = store.buildRuntimeProjectJson(projectId, "/__preview/$projectId/")
                    .toString()
                    .toByteArray(Charsets.UTF_8)
                WebResourceResponse(
                    "application/json",
                    "UTF-8",
                    200,
                    "OK",
                    mapOf("Cache-Control" to "no-store"),
                    ByteArrayInputStream(json)
                )
            } catch (e: Exception) {
                textResp(404, "Project not found: ${e.message}")
            }
            else -> {
                val dir = store.safeProjectDir(projectId) ?: return textResp(404, "Project not found")
                val target = File(dir, subPath)
                if (!target.exists() || !target.isFile) {
                    return textResp(404, "Missing: $subPath")
                }
                val mime = guessMime(subPath)
                val charset = if (isTextMime(mime)) "UTF-8" else null
                try {
                    WebResourceResponse(
                        mime,
                        charset,
                        200,
                        "OK",
                        mapOf("Cache-Control" to "no-cache"),
                        FileInputStream(target)
                    )
                } catch (_: Exception) {
                    textResp(500, "Read error")
                }
            }
        }
    }

    private fun serveAsset(assetPath: String, displayName: String): WebResourceResponse {
        return try {
            val stream = assets.open(assetPath)
            val mime = guessMime(displayName)
            val charset = if (isTextMime(mime)) "UTF-8" else null
            WebResourceResponse(
                mime,
                charset,
                200,
                "OK",
                mapOf("Cache-Control" to "no-cache"),
                stream
            )
        } catch (_: IOException) {
            textResp(404, "Asset not found: $assetPath")
        }
    }

    private fun textResp(code: Int, msg: String): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            code,
            if (code == 404) "Not Found" else "Error",
            emptyMap(),
            ByteArrayInputStream(msg.toByteArray(Charsets.UTF_8))
        )
    }

    private fun isTextMime(mime: String): Boolean {
        return mime.startsWith("text/") || mime == "application/javascript" || mime == "application/json"
    }

    private fun guessMime(path: String): String {
        val l = path.lowercase(Locale.US)
        return when {
            l.endsWith(".html") || l.endsWith(".htm") -> "text/html"
            l.endsWith(".js") || l.endsWith(".mjs") -> "application/javascript"
            l.endsWith(".css") -> "text/css"
            l.endsWith(".json") -> "application/json"
            l.endsWith(".rpy") || l.endsWith(".py") || l.endsWith(".txt") -> "text/plain"
            l.endsWith(".png") -> "image/png"
            l.endsWith(".jpg") || l.endsWith(".jpeg") -> "image/jpeg"
            l.endsWith(".webp") -> "image/webp"
            l.endsWith(".gif") -> "image/gif"
            l.endsWith(".svg") -> "image/svg+xml"
            l.endsWith(".mp3") -> "audio/mpeg"
            l.endsWith(".ogg") -> "audio/ogg"
            l.endsWith(".wav") -> "audio/wav"
            l.endsWith(".m4a") -> "audio/mp4"
            l.endsWith(".mp4") -> "video/mp4"
            l.endsWith(".webm") -> "video/webm"
            l.endsWith(".ttf") -> "font/ttf"
            l.endsWith(".otf") -> "font/otf"
            l.endsWith(".woff") -> "font/woff"
            l.endsWith(".woff2") -> "font/woff2"
            else -> "application/octet-stream"
        }
    }

    fun applySystemBars(isDark: Boolean) {
        val barColor = Color.parseColor(if (isDark) "#252526" else "#f5f5f5")
        val bgColor = Color.parseColor(if (isDark) "#1c1c1c" else "#ebebeb")
        window.statusBarColor = barColor
        window.navigationBarColor = barColor
        window.decorView.setBackgroundColor(bgColor)
        if (::webView.isInitialized) webView.setBackgroundColor(bgColor)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !isDark
        controller.isAppearanceLightNavigationBars = !isDark
    }

    fun openMediaPicker(projectId: String, isAudio: Boolean) {
        openAssetPicker(projectId, if (isAudio) "audio" else "image")
    }

    fun openAssetPicker(projectId: String, kind: String) {
        pendingProjectId = projectId
        pendingAssetKind = kind
        pendingIsAudio = (kind == "audio")
        val mime = when (kind) {
            "audio" -> arrayOf("audio/*")
            "video" -> arrayOf("video/*")
            "font" -> arrayOf("font/*", "application/x-font-ttf", "application/font-sfnt", "application/octet-stream", "*/*")
            else -> arrayOf("image/*")
        }
        pickMediaLauncher.launch(mime)
    }

    fun openImportPkcs12Picker(password: String) {
        pendingPkcs12Password = password
        importPkcs12Launcher.launch(arrayOf("application/x-pkcs12", "application/octet-stream", "*/*"))
    }

    fun openImportSigningKeyPicker() {
        importSigningKeyLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
    }

    fun openImportProjectZipPicker() {
        importProjectZipLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
    }

    fun openIconPicker(projectId: String) {
        pendingProjectId = projectId
        pickIconLauncher.launch(arrayOf("image/png", "image/jpeg", "image/webp"))
    }

    fun openSaveExportPicker(file: File) {
        pendingExportFile = file
        saveExportLauncher.launch(file.name)
    }

    fun shareFile(file: File) {
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val ext = file.extension.lowercase(Locale.US)
            val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(intent, "Поделиться ${file.name}"))
        } catch (e: Exception) {
            Toast.makeText(this, "Не удалось открыть меню отправки: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    fun installApkFile(file: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            Toast.makeText(this, "Разрешите установку APK для RenPocket Studio", Toast.LENGTH_LONG).show()
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName")
            )
            startActivity(settingsIntent)
            return
        }
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (e: Exception) {
            Toast.makeText(this, "Ошибка установки APK: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun queryFileName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Exception) {
            null
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        bridge.shutdown()
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val STUDIO_HOST = "studio.local"
    }
}
