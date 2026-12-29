package com.renpocket.studio

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class ProjectStore(private val context: Context) {

    val projectsRoot = File(context.filesDir, "projects").apply { mkdirs() }
    val exportsRoot = File(context.filesDir, "exports").apply { mkdirs() }

    data class ProjectBundle(
        val id: String,
        val dir: File,
        val meta: JSONObject,
        val scripts: Map<String, String>,
        val mediaPaths: List<String>
    )

    fun ensureDemoProject() {
        val existing = projectsRoot.listFiles()?.filter { it.isDirectory && File(it, "project.json").exists() }
        if (!existing.isNullOrEmpty()) return

        val demoId = "sunset_rooftop_demo"
        val dir = File(projectsRoot, demoId).apply { mkdirs() }
        val imgDir = File(dir, "images").apply { mkdirs() }
        File(dir, "audio").mkdirs()

        val demoAssets = listOf(
            "demo_bg_rooftop.png" to "bg_rooftop.png",
            "demo_bg_night_room.png" to "bg_night_room.png",
            "demo_char_rin_neutral.png" to "rin_neutral.png",
            "demo_char_rin_happy.png" to "rin_happy.png",
            "demo_char_rin_surprised.png" to "rin_surprised.png"
        )
        for ((src, dst) in demoAssets) {
            try {
                context.assets.open("demo/$src").use { inp ->
                    File(imgDir, dst).outputStream().use { out -> inp.copyTo(out) }
                }
            } catch (_: Exception) {
            }
        }

        val optionsRpy = """
            define config.name = "Вечер на крыше"
            define config.version = "1.0.0"
            define gui.main_menu_background = "images/bg_rooftop.png"

            # Персонажи
            define r = Character("Рин", color="#22d3ee", image="rin")
            define n = Character("Автор", color="#a78bfa")

            # Фоны и спрайты
            image bg rooftop = "images/bg_rooftop.png"
            image bg room = "images/bg_night_room.png"
            image rin neutral = "images/rin_neutral.png"
            image rin happy = "images/rin_happy.png"
            image rin surprised = "images/rin_surprised.png"

            # Переменные
            default trust = 0
            default tea_choice = False
        """.trimIndent() + "\n"

        val scriptRpy = """
            label start:
                scene bg rooftop with fade
                show rin neutral at center with dissolve

                "Закат медленно окрашивал крышу в тёплый янтарь. Город внизу зажигал первые окна."
                r neutral "Ты всё-таки поднялся сюда. Я уже думала, что опоздаешь к закату."

                menu:
                    "Принести ей тёплый чай":
                        ${'$'} trust += 2
                        ${'$'} tea_choice = True
                        show rin happy at center
                        r happy "Ого, настоящий чай? Спасибо! Теперь точно не замёрзнем."
                        jump rooftop_talk

                    "Пошутить про городские огни":
                        ${'$'} trust += 1
                        show rin surprised at center
                        r surprised "Эй, не смейся! Сверху город правда похож на карту созвездий."
                        jump rooftop_talk

            label rooftop_talk:
                scene bg room with dissolve
                show rin neutral at center

                "Через полчаса стало прохладно, и мы перешли в тёплую комнату у окна."

                if trust >= 2:
                    show rin happy at center
                    r happy "Знаешь, с тобой легко говорить. Доверие сейчас: [trust]."
                    notify "Открыта тёплая концовка!"
                    jump ending_warm
                else:
                    r neutral "Спасибо за вечер. У нас ещё будет время договорить завтра."
                    jump ending_quiet

            label ending_warm:
                scene bg room with flash
                centered "{b}Тёплая концовка{/b}\nСобрано прямо в RenPocket Studio."
                return

            label ending_quiet:
                scene bg rooftop with fade
                centered "{b}Тихий финал{/b}\nПопробуй выбрать другой вариант в меню."
                return
        """.trimIndent() + "\n"

        File(dir, "options.rpy").writeText(optionsRpy, Charsets.UTF_8)
        File(dir, "script.rpy").writeText(scriptRpy, Charsets.UTF_8)

        val meta = JSONObject().apply {
            put("id", demoId)
            put("title", "Вечер на крыше")
            put("packageName", "com.renpocket.sunsetdemo")
            put("version", "1.0.0")
            put("versionCode", 1)
            put("orientation", "landscape")
            put("author", "RenPocket")
            put("updatedAt", System.currentTimeMillis())
        }
        File(dir, "project.json").writeText(meta.toString(2), Charsets.UTF_8)
    }

    fun listProjects(): JSONArray {
        val arr = JSONArray()
        val dirs = projectsRoot.listFiles()?.filter { it.isDirectory && File(it, "project.json").exists() }
            ?.sortedByDescending {
                try {
                    JSONObject(File(it, "project.json").readText(Charsets.UTF_8)).optLong("updatedAt", 0L)
                } catch (_: Exception) {
                    it.lastModified()
                }
            } ?: emptyList()

        for (d in dirs) {
            try {
                val meta = JSONObject(File(d, "project.json").readText(Charsets.UTF_8))
                val scripts = d.listFiles()?.count { it.isFile && it.name.endsWith(".rpy") } ?: 0
                val media = collectMediaPaths(d).size
                meta.put("scriptCount", scripts)
                meta.put("mediaCount", media)
                meta.put("hasIcon", File(d, "icon.png").exists())
                arr.put(meta)
            } catch (_: Exception) {
            }
        }
        return arr
    }

    fun createProject(title: String, packageName: String, orientation: String): JSONObject {
        val safeTitle = title.trim().ifEmpty { "Новая новелла" }
        val slug = sanitizeSlug(safeTitle).ifEmpty { "vn_project" }
        var id = slug
        var n = 2
        while (File(projectsRoot, id).exists()) {
            id = "${slug}_$n"
            n++
        }
        val dir = File(projectsRoot, id).apply { mkdirs() }
        File(dir, "images").mkdirs()
        File(dir, "audio").mkdirs()

        val cleanPkg = sanitizePackage(packageName, slug)
        val meta = JSONObject().apply {
            put("id", id)
            put("title", safeTitle)
            put("packageName", cleanPkg)
            put("version", "1.0.0")
            put("versionCode", 1)
            put("orientation", if (orientation in listOf("landscape", "portrait", "auto")) orientation else "landscape")
            put("author", "")
            put("updatedAt", System.currentTimeMillis())
        }
        File(dir, "project.json").writeText(meta.toString(2), Charsets.UTF_8)

        val options = """
            define config.name = "$safeTitle"
            define config.version = "1.0.0"

            define mc = Character("Герой", color="#22d3ee")
            default score = 0
        """.trimIndent() + "\n"
        val script = """
            label start:
                scene black with fade
                "Это твоя новая визуальная новелла «$safeTitle»."
                mc "Нажми на вкладку «Ассеты», чтобы добавить фоны, спрайты и музыку."
                menu:
                    "Продолжить":
                        ${'$'} score += 1
                        mc "Отлично! Очки сейчас: [score]."
                    "Завершить сцену":
                        "Увидимся в следующей главе."
                centered "{b}Конец демо-сцены{/b}"
                return
        """.trimIndent() + "\n"
        File(dir, "options.rpy").writeText(options, Charsets.UTF_8)
        File(dir, "script.rpy").writeText(script, Charsets.UTF_8)
        return meta
    }

    fun deleteProject(id: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        return dir.deleteRecursively()
    }

    fun loadBundle(id: String): ProjectBundle {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден: $id")
        val meta = JSONObject(File(dir, "project.json").readText(Charsets.UTF_8))
        val scripts = sortedMapOf<String, String>()
        dir.listFiles()?.filter { it.isFile && it.name.endsWith(".rpy") }?.forEach { f ->
            scripts[f.name] = f.readText(Charsets.UTF_8)
        }
        val media = collectMediaPaths(dir)
        return ProjectBundle(id, dir, meta, scripts, media)
    }

    fun getProjectJson(id: String): JSONObject {
        val b = loadBundle(id)
        val filesObj = JSONObject()
        for ((k, v) in b.scripts) filesObj.put(k, v)
        val mediaArr = JSONArray()
        for (m in b.mediaPaths) mediaArr.put(m)
        return JSONObject().apply {
            put("id", b.id)
            put("meta", b.meta)
            put("files", filesObj)
            put("media", mediaArr)
            put("hasIcon", File(b.dir, "icon.png").exists())
        }
    }

    fun buildRuntimeProjectJson(id: String, mediaBase: String): JSONObject {
        val b = loadBundle(id)
        val filesObj = JSONObject()
        for ((k, v) in b.scripts) filesObj.put(k, v)
        val mediaArr = JSONArray()
        for (m in b.mediaPaths) mediaArr.put(m)
        return JSONObject().apply {
            put("id", b.id)
            put("title", b.meta.optString("title", b.id))
            put("version", b.meta.optString("version", "1.0.0"))
            put("mediaBase", mediaBase)
            put("files", filesObj)
            put("media", mediaArr)
        }
    }

    fun saveScriptFile(id: String, fileName: String, content: String) {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val cleanName = sanitizeScriptName(fileName)
        File(dir, cleanName).writeText(content, Charsets.UTF_8)
        touchUpdated(dir)
    }

    fun deleteScriptFile(id: String, fileName: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        val cleanName = sanitizeScriptName(fileName)
        if (cleanName == "script.rpy") return false
        val deleted = File(dir, cleanName).delete()
        if (deleted) touchUpdated(dir)
        return deleted
    }

    fun renameScriptFile(id: String, oldName: String, newName: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        val src = File(dir, sanitizeScriptName(oldName))
        val dst = File(dir, sanitizeScriptName(newName))
        if (!src.exists() || dst.exists()) return false
        val ok = src.renameTo(dst)
        if (ok) touchUpdated(dir)
        return ok
    }

    fun saveProjectMeta(id: String, patch: JSONObject): JSONObject {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val metaFile = File(dir, "project.json")
        val meta = JSONObject(metaFile.readText(Charsets.UTF_8))
        if (patch.has("title")) meta.put("title", patch.optString("title").trim().ifEmpty { meta.optString("title") })
        if (patch.has("packageName")) meta.put("packageName", sanitizePackage(patch.optString("packageName"), id))
        if (patch.has("version")) meta.put("version", patch.optString("version").trim().ifEmpty { "1.0.0" })
        if (patch.has("versionCode")) meta.put("versionCode", patch.optInt("versionCode", 1).coerceAtLeast(1))
        if (patch.has("orientation")) {
            val ori = patch.optString("orientation")
            if (ori in listOf("landscape", "portrait", "auto")) meta.put("orientation", ori)
        }
        if (patch.has("author")) meta.put("author", patch.optString("author").trim())
        meta.put("updatedAt", System.currentTimeMillis())
        metaFile.writeText(meta.toString(2), Charsets.UTF_8)
        return meta
    }

    fun saveImportedMedia(id: String, originalName: String, bytes: ByteArray, isAudio: Boolean): String {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val folder = if (isAudio) "audio" else "images"
        val sub = File(dir, folder).apply { mkdirs() }
        val clean = sanitizeMediaName(originalName, if (isAudio) "track.mp3" else "image.png")
        File(sub, clean).writeBytes(bytes)
        touchUpdated(dir)
        return "$folder/$clean"
    }

    fun saveProjectIcon(id: String, pngBytes: ByteArray) {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        File(dir, "icon.png").writeBytes(pngBytes)
        touchUpdated(dir)
    }

    fun deleteMedia(id: String, relPath: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        val safeRel = relPath.replace("\\", "/").removePrefix("/")
        if (!(safeRel.startsWith("images/") || safeRel.startsWith("audio/")) || safeRel.contains("..")) return false
        val ok = File(dir, safeRel).delete()
        if (ok) touchUpdated(dir)
        return ok
    }

    fun safeProjectDir(id: String): File? {
        if (id.isBlank() || id.contains("..") || id.contains("/") || id.contains("\\")) return null
        val d = File(projectsRoot, id)
        return if (d.exists() && d.isDirectory) d else null
    }

    fun collectMediaPaths(dir: File): List<String> {
        val list = mutableListOf<String>()
        for (sub in listOf("images", "audio")) {
            val f = File(dir, sub)
            if (f.exists() && f.isDirectory) {
                f.listFiles()?.filter { it.isFile }?.sortedBy { it.name }?.forEach { file ->
                    list.add("$sub/${file.name}")
                }
            }
        }
        return list
    }

    fun loadPlayerTextAsset(name: String): String {
        return context.assets.open("player/$name").bufferedReader(Charsets.UTF_8).use { it.readText() }
    }

    fun exportWebZip(id: String): File {
        val b = loadBundle(id)
        val slug = sanitizeSlug(b.meta.optString("title", b.id)).ifEmpty { b.id }
        val out = File(exportsRoot, "${slug}-web.zip")
        val projJson = buildRuntimeProjectJson(id, "./").toString(2).toByteArray(Charsets.UTF_8)
        ZipOutputStream(FileOutputStream(out)).use { zos ->
            putZip(zos, "index.html", loadPlayerTextAsset("renpocket_player.html").toByteArray(Charsets.UTF_8))
            putZip(zos, "renpocket_player.css", loadPlayerTextAsset("renpocket_player.css").toByteArray(Charsets.UTF_8))
            putZip(zos, "renpocket_engine.js", loadPlayerTextAsset("renpocket_engine.js").toByteArray(Charsets.UTF_8))
            putZip(zos, "project.json", projJson)
            for ((name, txt) in b.scripts) putZip(zos, name, txt.toByteArray(Charsets.UTF_8))
            for (rel in b.mediaPaths) {
                val f = File(b.dir, rel)
                if (f.exists()) putZip(zos, rel, f.readBytes())
            }
        }
        return out
    }

    fun exportSingleHtml(id: String): File {
        val b = loadBundle(id)
        val slug = sanitizeSlug(b.meta.optString("title", b.id)).ifEmpty { b.id }
        val out = File(exportsRoot, "${slug}.html")

        val dataUrls = JSONObject()
        for (rel in b.mediaPaths) {
            val f = File(b.dir, rel)
            if (!f.exists()) continue
            val b64 = android.util.Base64.encodeToString(f.readBytes(), android.util.Base64.NO_WRAP)
            dataUrls.put(rel, "data:${guessMime(rel)};base64,$b64")
        }
        val projJson = buildRuntimeProjectJson(id, "./").apply {
            put("dataUrls", dataUrls)
        }.toString()

        val htmlTpl = loadPlayerTextAsset("renpocket_player.html")
        val css = loadPlayerTextAsset("renpocket_player.css")
        val js = loadPlayerTextAsset("renpocket_engine.js").replace("</script", "<\\/script")
        val safeJson = projJson.replace("</script", "<\\/script")

        val merged = htmlTpl
            .replace("""<link rel="stylesheet" href="renpocket_player.css" />""", "<style>\n$css\n</style>")
            .replace(
                """<script src="renpocket_engine.js"></script>""",
                "<script>window.__RNPK_INLINE_PROJECT__ = $safeJson;</script>\n<script>\n$js\n</script>"
            )

        out.writeText(merged, Charsets.UTF_8)
        return out
    }

    fun exportRenPyProjectZip(id: String): File {
        val b = loadBundle(id)
        val slug = sanitizeSlug(b.meta.optString("title", b.id)).ifEmpty { b.id }
        val out = File(exportsRoot, "${slug}-renpy-src.zip")
        ZipOutputStream(FileOutputStream(out)).use { zos ->
            for ((name, txt) in b.scripts) putZip(zos, "game/$name", txt.toByteArray(Charsets.UTF_8))
            for (rel in b.mediaPaths) {
                val f = File(b.dir, rel)
                if (f.exists()) putZip(zos, "game/$rel", f.readBytes())
            }
            val readme = "Исходный проект для настольного Ren'Py 8.\nПоложите папку game/ в проект Ren'Py Launcher.\n"
            putZip(zos, "README.txt", readme.toByteArray(Charsets.UTF_8))
        }
        return out
    }

    fun listExports(): JSONArray {
        val arr = JSONArray()
        val files = exportsRoot.listFiles()?.filter { it.isFile }?.sortedByDescending { it.lastModified() } ?: emptyList()
        for (f in files) {
            arr.put(JSONObject().apply {
                put("name", f.name)
                put("sizeBytes", f.length())
                put("modified", f.lastModified())
                put("kind", when {
                    f.name.endsWith(".apk") -> "apk"
                    f.name.endsWith(".exe") -> "exe"
                    f.name.contains("linux") -> "linux"
                    f.name.endsWith(".html") -> "html"
                    f.name.contains("renpy") -> "renpy"
                    else -> "web"
                })
            })
        }
        return arr
    }

    private fun putZip(zos: ZipOutputStream, name: String, data: ByteArray) {
        val entry = ZipEntry(name)
        zos.putNextEntry(entry)
        zos.write(data)
        zos.closeEntry()
    }

    private fun touchUpdated(dir: File) {
        try {
            val mf = File(dir, "project.json")
            val meta = JSONObject(mf.readText(Charsets.UTF_8))
            meta.put("updatedAt", System.currentTimeMillis())
            mf.writeText(meta.toString(2), Charsets.UTF_8)
        } catch (_: Exception) {
        }
    }

    fun sanitizeSlug(raw: String): String {
        val tr = translitRu(raw.lowercase(Locale.US))
        return tr.replace(Regex("[^a-z0-9]+"), "_").trim('_').take(36)
    }

    fun sanitizePackage(raw: String, fallbackSlug: String): String {
        val cleaned = raw.trim().lowercase(Locale.US).replace(Regex("[^a-z0-9.]"), "")
        val parts = cleaned.split(".").filter { it.isNotEmpty() && it[0].isLetter() }
        if (parts.size >= 2) return parts.joinToString(".").take(64)
        val suffix = fallbackSlug.replace(Regex("[^a-z0-9]"), "").ifEmpty { "mygame" }.let {
            if (it[0].isDigit()) "g$it" else it
        }.take(24)
        return "com.renpocket.$suffix"
    }

    private fun sanitizeScriptName(raw: String): String {
        val base = raw.trim().replace("\\", "/").substringAfterLast("/")
            .replace(Regex("[^A-Za-z0-9_.-]"), "_")
        val withExt = if (base.endsWith(".rpy")) base else "$base.rpy"
        return withExt.ifBlank { "scene.rpy" }
    }

    private fun sanitizeMediaName(raw: String, fallback: String): String {
        val base = raw.trim().replace("\\", "/").substringAfterLast("/")
        val ext = base.substringAfterLast(".", "").lowercase(Locale.US).replace(Regex("[^a-z0-9]"), "")
        val stem = translitRu(base.substringBeforeLast(".", base).lowercase(Locale.US))
            .replace(Regex("[^a-z0-9_-]+"), "_")
            .trim('_')
            .ifEmpty { fallback.substringBeforeLast(".") }
            .take(40)
        val finalExt = ext.ifEmpty { fallback.substringAfterLast(".") }
        return "$stem.$finalExt"
    }

    private fun translitRu(s: String): String {
        val map = mapOf(
            'а' to "a", 'б' to "b", 'в' to "v", 'г' to "g", 'д' to "d", 'е' to "e", 'ё' to "yo",
            'ж' to "zh", 'з' to "z", 'и' to "i", 'й' to "y", 'к' to "k", 'л' to "l", 'м' to "m",
            'н' to "n", 'о' to "o", 'п' to "p", 'р' to "r", 'с' to "s", 'т' to "t", 'у' to "u",
            'ф' to "f", 'х' to "h", 'ц' to "ts", 'ч' to "ch", 'ш' to "sh", 'щ' to "sch", 'ъ' to "",
            'ы' to "y", 'ь' to "", 'э' to "e", 'ю' to "yu", 'я' to "ya"
        )
        val sb = StringBuilder(s.length)
        for (ch in s) sb.append(map[ch] ?: ch)
        return sb.toString()
    }

    companion object {
        fun guessMime(path: String): String {
            val l = path.lowercase(Locale.US)
            return when {
                l.endsWith(".png") -> "image/png"
                l.endsWith(".jpg") || l.endsWith(".jpeg") -> "image/jpeg"
                l.endsWith(".webp") -> "image/webp"
                l.endsWith(".gif") -> "image/gif"
                l.endsWith(".svg") -> "image/svg+xml"
                l.endsWith(".mp3") -> "audio/mpeg"
                l.endsWith(".ogg") -> "audio/ogg"
                l.endsWith(".wav") -> "audio/wav"
                l.endsWith(".m4a") -> "audio/mp4"
                else -> "application/octet-stream"
            }
        }
    }
}
