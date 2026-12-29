package com.renpocket.studio

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale
import java.util.zip.ZipInputStream

/**
 * Локальный офлайн-сборщик Android APK прямо на телефоне:
 * - берёт встроенный player_template.apk (или обновлённый шаблон из filesDir/runtime/),
 * - патчит AndroidManifest.xml (имя, package, versionName, versionCode, ориентация),
 * - подменяет иконку приложения,
 * - кладёт движок, скрипты и медиафайлы в assets/game/,
 * - оставляет resources.arsc без сжатия с выравниванием по 4 байта,
 * - подписывает схемами v1 + v2 + v3 постоянным RSA-2048 ключом пользователя.
 */
class LocalApkBuilder(
    private val context: Context,
    private val store: ProjectStore,
    private val runtimeHelper: CloudAndRuntimeHelper
) {

    fun buildApk(projectId: String, profile: String = "cpython", onProgress: (Int, String) -> Unit): File {
        val isLite = profile.lowercase(Locale.US) == "lite"
        onProgress(8, if (isLite) "Читаю проект (Lite JS-профиль)..." else "Читаю проект (CPython 3.11 профиль)...")
        val bundle = store.loadBundle(projectId)
        val title = bundle.meta.optString("title", bundle.id).trim().ifEmpty { bundle.id }
        val slug = store.sanitizeSlug(title).ifEmpty { bundle.id }
        val pkg = store.sanitizePackage(bundle.meta.optString("packageName", ""), slug)
        val verName = bundle.meta.optString("version", "1.0.0").ifEmpty { "1.0.0" }
        val verCode = bundle.meta.optInt("versionCode", 1).coerceAtLeast(1)
        val orientationInt = when (bundle.meta.optString("orientation", "landscape")) {
            "portrait" -> 1 // SCREEN_ORIENTATION_PORTRAIT
            "auto" -> -1    // SCREEN_ORIENTATION_UNSPECIFIED
            else -> 6       // SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }

        onProgress(20, "Открываю шаблон Android APK...")
        val templateBytes = runtimeHelper.openRuntimeBytes("player_template.apk")
            ?: throw IllegalStateException(
                "Не найден шаблон player_template.apk. Соберите приложение через GitHub Actions или загрузите шаблон во вкладке «Экспорт»."
            )

        val customIcon = File(bundle.dir, "icon.png").takeIf { it.exists() }?.let { iconFile ->
            normalizeIconPng(iconFile.readBytes())
        }

        val itemsMap = LinkedHashMap<String, AlignedZipAndSigner.ZipItem>()
        onProgress(35, "Патчу AndroidManifest.xml и иконку...")

        ZipInputStream(templateBytes.inputStream()).use { zis ->
            while (true) {
                val entry = zis.nextEntry ?: break
                val name = entry.name
                if (entry.isDirectory) continue

                val rawBytes = zis.readBytes()
                val upper = name.uppercase(Locale.US)
                if (upper.startsWith("META-INF/") && (upper.endsWith(".SF") || upper.endsWith(".RSA") || upper.endsWith(".DSA") || upper.endsWith(".EC") || upper == "META-INF/MANIFEST.MF")) {
                    continue
                }
                if (name.startsWith("assets/game/")) continue
                if (isLite) {
                    if (name.startsWith("assets/chaquopy/")) continue
                    val lowName = name.lowercase(Locale.US)
                    if (lowName.startsWith("lib/") && lowName.endsWith(".so") &&
                        (lowName.contains("libpython") || lowName.contains("libchaquopy") || lowName.contains("_chaquopy"))) {
                        continue
                    }
                }

                val finalBytes = when {
                    name == "AndroidManifest.xml" -> BinaryXmlPatcher.patchManifest(
                        axml = rawBytes,
                        newPackage = pkg,
                        newLabel = title,
                        newVersionName = verName,
                        newVersionCode = verCode,
                        screenOrientation = orientationInt
                    )
                    customIcon != null && name.startsWith("res/") && name.lowercase(Locale.US).endsWith(".png") &&
                        name.lowercase(Locale.US).substringAfterLast("/").startsWith("ic_launcher") -> {
                        customIcon
                    }
                    else -> rawBytes
                }

                val isUncompressed = name == "resources.arsc" || shouldStoreUncompressed(name)
                val align = when {
                    name == "resources.arsc" -> 4
                    name.endsWith(".so") -> 16384
                    isUncompressed -> 4
                    else -> 1
                }
                itemsMap[name] = AlignedZipAndSigner.ZipItem(
                    name = name,
                    data = finalBytes,
                    stored = isUncompressed,
                    alignBytes = align
                )
            }
        }

        if (!itemsMap.containsKey("AndroidManifest.xml") || !itemsMap.containsKey("resources.arsc")) {
            throw IllegalStateException("Шаблон player_template.apk повреждён: нет AndroidManifest.xml или resources.arsc")
        }

        onProgress(55, "Упаковываю движок, скрипты и ресурсы игры...")
        itemsMap["assets/game/index.html"] = AlignedZipAndSigner.ZipItem(
            "assets/game/index.html",
            store.loadPlayerTextAsset("renpocket_player.html").toByteArray(Charsets.UTF_8),
            stored = false
        )
        itemsMap["assets/game/renpocket_player.css"] = AlignedZipAndSigner.ZipItem(
            "assets/game/renpocket_player.css",
            store.loadPlayerTextAsset("renpocket_player.css").toByteArray(Charsets.UTF_8),
            stored = false
        )
        itemsMap["assets/game/renpocket_engine.js"] = AlignedZipAndSigner.ZipItem(
            "assets/game/renpocket_engine.js",
            store.loadPlayerTextAsset("renpocket_engine.js").toByteArray(Charsets.UTF_8),
            stored = false
        )
        val projectJson = store.buildRuntimeProjectJson(projectId, "./").toString(2).toByteArray(Charsets.UTF_8)
        itemsMap["assets/game/project.json"] = AlignedZipAndSigner.ZipItem(
            "assets/game/project.json",
            projectJson,
            stored = false
        )

        for ((scriptName, scriptContent) in bundle.scripts) {
            itemsMap["assets/game/$scriptName"] = AlignedZipAndSigner.ZipItem(
                "assets/game/$scriptName",
                scriptContent.toByteArray(Charsets.UTF_8),
                stored = false
            )
        }
        if (!isLite) {
            for ((pyName, pyContent) in bundle.pyModules) {
                itemsMap["assets/game/$pyName"] = AlignedZipAndSigner.ZipItem(
                    "assets/game/$pyName",
                    pyContent.toByteArray(Charsets.UTF_8),
                    stored = false
                )
            }
        }

        for (rel in bundle.mediaPaths) {
            val f = File(bundle.dir, rel)
            if (!f.exists()) continue
            val isMedia = shouldStoreUncompressed(rel)
            itemsMap["assets/game/$rel"] = AlignedZipAndSigner.ZipItem(
                name = "assets/game/$rel",
                data = f.readBytes(),
                stored = isMedia,
                alignBytes = if (isMedia) 4 else 1
            )
        }

        onProgress(76, "Загружаю ключ подписи RSA-2048...")
        val identity = AlignedZipAndSigner.loadOrCreateIdentity(File(context.filesDir, "signing"))
        val safeVer = verName.replace(Regex("[^0-9A-Za-z._-]"), "_")
        val suffix = if (isLite) "-lite" else ""
        val outApk = File(store.exportsRoot, "${slug}-v${safeVer}${suffix}.apk")

        onProgress(86, "Выравниваю resources.arsc и подписываю (v1 + v2 + v3)...")
        AlignedZipAndSigner.writeAndSignApk(
            entries = itemsMap.values.toList(),
            outputFile = outApk,
            identity = identity,
            minSdk = 24
        )

        onProgress(100, "APK готов: ${outApk.name}")
        return outApk
    }

    private fun shouldStoreUncompressed(name: String): Boolean {
        val l = name.lowercase(Locale.US)
        return l.endsWith(".png") || l.endsWith(".jpg") || l.endsWith(".jpeg") ||
            l.endsWith(".webp") || l.endsWith(".gif") || l.endsWith(".ogg") ||
            l.endsWith(".mp3") || l.endsWith(".wav") || l.endsWith(".m4a") || l.endsWith(".so") || l.endsWith(".imy") || l.endsWith(".mp4") || l.endsWith(".webm") || l.endsWith(".ttf") || l.endsWith(".otf") || l.endsWith(".woff") || l.endsWith(".woff2")
    }

    private fun normalizeIconPng(raw: ByteArray): ByteArray? {
        return try {
            val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
            val scaled = Bitmap.createScaledBitmap(bmp, 192, 192, true)
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.PNG, 100, out)
            if (scaled !== bmp) scaled.recycle()
            bmp.recycle()
            out.toByteArray()
        } catch (_: Exception) {
            null
        }
    }
}
