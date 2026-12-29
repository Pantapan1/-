package com.renpocket.studio

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

class ProjectStore(private val context: Context) {

    val projectsRoot = File(context.filesDir, "projects").apply { mkdirs() }
    val exportsRoot = File(context.filesDir, "exports").apply { mkdirs() }
    val snapshotsRoot = File(context.filesDir, "snapshots").apply { mkdirs() }

    data class ProjectBundle(
        val id: String,
        val dir: File,
        val meta: JSONObject,
        val scripts: Map<String, String>,
        val pyModules: Map<String, String>,
        val mediaPaths: List<String>
    )

    fun ensureDemoProject() {
        val existing = projectsRoot.listFiles()?.filter { it.isDirectory && File(it, "project.json").exists() }
        if (!existing.isNullOrEmpty()) return

        val demoId = "starter_novel"
        val dir = File(projectsRoot, demoId).apply { mkdirs() }
        val imgDir = File(dir, "images").apply { mkdirs() }
        File(dir, "audio").mkdirs()

        try {
            context.assets.open("demo/demo_bg_menu.png").use { inp ->
                File(imgDir, "bg_menu.png").outputStream().use { out -> inp.copyTo(out) }
            }
        } catch (_: Exception) {
        }

        val guiRpy = """
            # Настройки интерфейса (работает на русском и английском)
            определить интерфейс.цвет_акцента = "#0099cc"
            определить интерфейс.фон_меню = "images/bg_menu.png"
            определить интерфейс.фон_меню_игры = "images/bg_menu.png"
        """.trimIndent() + "\n"

        val optionsRpy = """
            # Параметры проекта и объявления
            определить настройки.имя = "Новый проект"
            определить настройки.версия = "1.0.0"

            # Персонажи
            определить а = Персонаж("Артём", цвет="#7cc4e8")
            определить м = Персонаж("Мария", цвет="#e0a96d")

            # Изображения
            картинка фон меню = "images/bg_menu.png"

            # Переменные
            по_умолчанию проверено = Ложь
            по_умолчанию очки = 0

            # Пример экрана-индикатора
            экран счетчик_очков():
                рамка:
                    выравнивание_x 0.96
                    позиция_y 0.04
                    текст "Очки: [очки]"

            # Пример анимации (ATL)
            трансформация появление_мягко:
                прозрачность 0.0
                плавно 0.6 прозрачность 1.0
        """.trimIndent() + "\n"

        val helpersPy = """
            # Настоящий Python-модуль: подключается через `импорт helpers` / `import helpers`
            import math

            class Counter:
                def __init__(self, start=0):
                    self.value = start

                def add(self, amount=1):
                    self.value += amount
                    return self.value

            def bonus_score(base):
                return int(base + math.sqrt(base * 16))
        """.trimIndent() + "\n"

        val scriptRpy = """
            # Стартовый сценарий на русском языке с настоящим CPython
            метка старт:
                сцена фон меню с затемнение
                показать экран счетчик_очков

                "Вы создали проект в RenPocket со встроенным CPython."
                "Во время ввода появляются подсказки; доступны .rpy и собственные .py модули."

                а "Проверим {ж}полноценный Python{/ж}: импорт модулей, классы, циклы и русский синтаксис."

                питон:
                    импорт helpers
                    импорт sys
                    счётчик = helpers.Counter(10)
                    результат = helpers.bonus_score(счётчик.add(6))
                    версия_питона = sys.version.split()[0]

                м "Сейчас работает CPython [версия_питона]. Расчёт из helpers.py: [результат]."

                меню:
                    "Добавить очки и отметить флаг":
                        ${'$'} проверено = Истина
                        ${'$'} очки += результат
                        ${'$'} постоянное.прохождений = (постоянное.прохождений или 0) + 1
                        перейти ветка_проверена
                    "Перейти сразу к финалу":
                        перейти финал

            метка ветка_проверена:
                а "Флаг проверено = [проверено].{пауза=0.4} Очки: [очки]."
                ${'$'} ренпай.уведомить("Ветка пройдена!")
                перейти финал

            метка финал:
                скрыть экран счетчик_очков
                если проверено:
                    м "Сработало условие: если проверено. Всего прохождений: [постоянное.прохождений]."
                иначе:
                    м "Сработала ветка иначе."
                по_центру "Конец примера. Редактируйте script.rpy и helpers.py."
                вернуть
        """.trimIndent() + "\n"

        File(dir, "gui.rpy").writeText(guiRpy, Charsets.UTF_8)
        File(dir, "options.rpy").writeText(optionsRpy, Charsets.UTF_8)
        File(dir, "helpers.py").writeText(helpersPy, Charsets.UTF_8)
        File(dir, "script.rpy").writeText(scriptRpy, Charsets.UTF_8)

        val meta = JSONObject().apply {
            put("id", demoId)
            put("title", "Новый проект")
            put("packageName", "com.renpocket.starter")
            put("version", "1.0.0")
            put("versionCode", 1)
            put("orientation", "landscape")
            put("author", "")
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
                val scripts = d.listFiles()?.count { it.isFile && (it.name.endsWith(".rpy") || it.name.endsWith(".py")) } ?: 0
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

    fun createProject(title: String, packageName: String, orientation: String, template: String = "blank"): JSONObject {
        val safeTitle = title.trim().ifEmpty { "Новый проект" }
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

        try {
            context.assets.open("demo/demo_bg_menu.png").use { inp ->
                File(File(dir, "images"), "bg_menu.png").outputStream().use { out -> inp.copyTo(out) }
            }
        } catch (_: Exception) {
        }

        File(dir, "fonts").mkdirs()
        File(dir, "video").mkdirs()
        writeTemplateFiles(dir, safeTitle, template)
        return meta
    }


    private fun writeTemplateFiles(dir: File, safeTitle: String, template: String) {
        val tpl = template.lowercase(Locale.US)
        val guiRpy = """
            определить интерфейс.цвет_акцента = "#0099cc"
            определить интерфейс.фон_меню = "images/bg_menu.png"
        """.trimIndent() + "\n"
        File(dir, "gui.rpy").writeText(guiRpy, Charsets.UTF_8)

        when (tpl) {
            "detective" -> {
                val py = """
                    class Inventory:
                        def __init__(self):
                            self.clues = []
                        def add(self, name):
                            if name not in self.clues:
                                self.clues.append(name)
                                return True
                            return False
                        def summary(self):
                            return ", ".join(self.clues) if self.clues else "пока пусто"
                """.trimIndent() + "\n"
                val opts = """
                    определить настройки.имя = "$safeTitle"
                    определить настройки.версия = "1.0.0"
                    определить д = Персонаж("Детектив", цвет="#7cc4e8")
                    по_умолчанию улик_текст = "пока пусто"
                    экран панель_улик():
                        рамка:
                            выравнивание_x 0.97
                            позиция_y 0.04
                            текст "Улики: [улик_текст]"
                """.trimIndent() + "\n"
                val scr = """
                    метка старт:
                        сцена "images/bg_menu.png" с затемнение
                        показать экран панель_улик
                        питон:
                            импорт detective
                            сумка = detective.Inventory()
                        д "Осмотрим комнату."
                        меню:
                            "Взять записку со стола":
                                ${'$'} сумка.add("Записка")
                                ${'$'} улик_текст = сумка.summary()
                                ${'$'} ренпай.достижение("clue_1", "Первая улика", "Вы нашли записку")
                                д "Улика добавлена!"
                            "Уйти без осмотра":
                                д "Пора двигаться дальше."
                        перейти финал
                    метка финал:
                        д "В блокноте: [улик_текст]."
                        вернуть
                """.trimIndent() + "\n"
                File(dir, "detective.py").writeText(py, Charsets.UTF_8)
                File(dir, "options.rpy").writeText(opts, Charsets.UTF_8)
                File(dir, "script.rpy").writeText(scr, Charsets.UTF_8)
            }
            "quest" -> {
                val py = """
                    def spend_energy(cur, cost):
                        return max(0, cur - cost)
                """.trimIndent() + "\n"
                val opts = """
                    определить настройки.имя = "$safeTitle"
                    определить настройки.версия = "1.0.0"
                    определить гг = Персонаж("Герой", цвет="#e0a96d")
                    по_умолчанию день = 1
                    по_умолчанию энергия = 100
                    экран статы():
                        рамка:
                            выравнивание_x 0.97
                            позиция_y 0.04
                            вертикаль:
                                отступ 4
                                текст "День [день] • Энергия: [энергия]"
                                шкала значение энергия максимум 100
                """.trimIndent() + "\n"
                val scr = """
                    метка старт:
                        сцена "images/bg_menu.png" с затемнение
                        показать экран статы
                        ввод имя "Как зовут героя?" по_умолчанию "Артём"
                        гг "Начинаем день [день], [имя]."
                        меню:
                            "Изучить город (-30 энергии)":
                                питон:
                                    импорт quest_logic
                                    энергия = quest_logic.spend_energy(энергия, 30)
                                гг "Вы нашли полезную информацию."
                            "Отдохнуть (+день)":
                                ${'$'} день += 1
                                ${'$'} энергия = 100
                                гг "Новый день — новые силы!"
                        вернуть
                """.trimIndent() + "\n"
                File(dir, "quest_logic.py").writeText(py, Charsets.UTF_8)
                File(dir, "options.rpy").writeText(opts, Charsets.UTF_8)
                File(dir, "script.rpy").writeText(scr, Charsets.UTF_8)
            }
            "nvl" -> {
                val opts = """
                    определить настройки.имя = "$safeTitle"
                    определить настройки.версия = "1.0.0"
                    определить а = Персонаж("Рассказчик", цвет="#b4d5e8", режим="нвл")
                """.trimIndent() + "\n"
                val scr = """
                    метка старт:
                        сцена "images/bg_menu.png" с затемнение
                        режим нвл
                        а "Полноэкранный режим повествования NVL."
                        а "Каждая новая реплика дописывается под предыдущей."
                        нвл очистить
                        режим адв
                        "А теперь мы вернулись в классический режим диалогового окна."
                        вернуть
                """.trimIndent() + "\n"
                File(dir, "options.rpy").writeText(opts, Charsets.UTF_8)
                File(dir, "script.rpy").writeText(scr, Charsets.UTF_8)
            }
            else -> {
                val options = """
                    определить настройки.имя = "$safeTitle"
                    определить настройки.версия = "1.0.0"
                    определить гг = Персонаж("Персонаж", цвет="#7cc4e8")
                    по_умолчанию прогресс = 0
                """.trimIndent() + "\n"
                val script = """
                    метка старт:
                        сцена "images/bg_menu.png" с затемнение
                        "Начало проекта «$safeTitle»."
                        гг "Добавьте фоны, спрайты, шрифты, видео и звук во вкладке «Ассеты»."
                        меню:
                            "Увеличить счётчик":
                                ${'$'} прогресс += 1
                                гг "Текущее значение: [прогресс]."
                            "Завершить":
                                "Конец сцены."
                        по_центру "Конец примера."
                        вернуть
                """.trimIndent() + "\n"
                File(dir, "options.rpy").writeText(options, Charsets.UTF_8)
                File(dir, "script.rpy").writeText(script, Charsets.UTF_8)
            }
        }
    }

    fun deleteProject(id: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        return dir.deleteRecursively()
    }

    fun loadBundle(id: String): ProjectBundle {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден: $id")
        val meta = JSONObject(File(dir, "project.json").readText(Charsets.UTF_8))
        val scripts = sortedMapOf<String, String>()
        val pyModules = sortedMapOf<String, String>()
        dir.listFiles()?.filter { it.isFile }?.forEach { f ->
            when {
                f.name.endsWith(".rpy") -> scripts[f.name] = f.readText(Charsets.UTF_8)
                f.name.endsWith(".py") -> pyModules[f.name] = f.readText(Charsets.UTF_8)
            }
        }
        val media = collectMediaPaths(dir)
        return ProjectBundle(id, dir, meta, scripts, pyModules, media)
    }

    fun getProjectJson(id: String): JSONObject {
        val b = loadBundle(id)
        val filesObj = JSONObject()
        for ((k, v) in b.scripts) filesObj.put(k, v)
        for ((k, v) in b.pyModules) filesObj.put(k, v)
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
        // Only .rpy files are parsed as Ren'Py scripts; .py modules are imported by CPython
        for ((k, v) in b.scripts) filesObj.put(k, v)
        val mediaArr = JSONArray()
        for (m in b.mediaPaths) mediaArr.put(m)
        val pyArr = JSONArray()
        for (k in b.pyModules.keys) pyArr.put(k)
        return JSONObject().apply {
            put("id", b.id)
            put("title", b.meta.optString("title", b.id))
            put("version", b.meta.optString("version", "1.0.0"))
            put("mediaBase", mediaBase)
            put("files", filesObj)
            put("pyModules", pyArr)
            put("media", mediaArr)
        }
    }

    fun saveScriptFile(id: String, fileName: String, content: String) {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val cleanName = sanitizeCodeFileName(fileName)
        val target = File(dir, cleanName)
        if (target.exists()) {
            val prev = try { target.readText(Charsets.UTF_8) } catch (_: Exception) { "" }
            if (prev != content && prev.isNotBlank()) saveSnapshot(id, cleanName, prev)
        }
        target.writeText(content, Charsets.UTF_8)
        touchUpdated(dir)
    }

    private fun saveSnapshot(id: String, fileName: String, prevContent: String) {
        try {
            val sDir = File(snapshotsRoot, id).apply { mkdirs() }
            val safeFn = fileName.replace(Regex("[^A-Za-z0-9_.-]"), "_")
            val ts = System.currentTimeMillis()
            File(sDir, "${ts}__$safeFn").writeText(prevContent, Charsets.UTF_8)
            val all = sDir.listFiles()?.filter { it.isFile }?.sortedByDescending { it.name } ?: return
            if (all.size > 15) all.drop(15).forEach { it.delete() }
        } catch (_: Exception) {
        }
    }

    fun listSnapshots(id: String): JSONArray {
        val arr = JSONArray()
        val sDir = File(snapshotsRoot, id)
        if (!sDir.exists()) return arr
        val files = sDir.listFiles()?.filter { it.isFile }?.sortedByDescending { it.name } ?: return arr
        for (f in files) {
            val parts = f.name.split("__", limit = 2)
            val ts = parts.getOrNull(0)?.toLongOrNull() ?: f.lastModified()
            val fn = parts.getOrNull(1) ?: f.name
            arr.put(JSONObject().apply {
                put("snapId", f.name)
                put("file", fn)
                put("timestamp", ts)
                put("sizeBytes", f.length())
            })
        }
        return arr
    }

    fun restoreSnapshot(id: String, snapId: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        if (snapId.contains("..") || snapId.contains("/") || snapId.contains("\\")) return false
        val snapFile = File(File(snapshotsRoot, id), snapId)
        if (!snapFile.exists()) return false
        val origName = snapId.substringAfter("__", "script.rpy")
        File(dir, sanitizeCodeFileName(origName)).writeText(snapFile.readText(Charsets.UTF_8), Charsets.UTF_8)
        touchUpdated(dir)
        return true
    }

    fun duplicateProject(id: String): JSONObject {
        val srcDir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val origMeta = JSONObject(File(srcDir, "project.json").readText(Charsets.UTF_8))
        val newTitle = (origMeta.optString("title", id) + " (копия)").take(64)
        val baseSlug = sanitizeSlug(id) + "_copy"
        var newId = baseSlug
        var n = 2
        while (File(projectsRoot, newId).exists()) { newId = "${baseSlug}_$n"; n++ }
        val dstDir = File(projectsRoot, newId)
        srcDir.copyRecursively(dstDir, overwrite = true)
        val newMeta = origMeta.apply {
            put("id", newId)
            put("title", newTitle)
            put("packageName", sanitizePackage("", newId))
            put("updatedAt", System.currentTimeMillis())
        }
        File(dstDir, "project.json").writeText(newMeta.toString(2), Charsets.UTF_8)
        return newMeta
    }

    fun saveMediaBase64(id: String, folder: String, fileName: String, b64Data: String): String {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val cleanFolder = if (folder in listOf("images", "audio", "fonts", "video")) folder else "images"
        val pureB64 = b64Data.substringAfter("base64,", b64Data)
        val bytes = android.util.Base64.decode(pureB64, android.util.Base64.DEFAULT)
        val sub = File(dir, cleanFolder).apply { mkdirs() }
        val cleanName = sanitizeMediaName(fileName, "asset.webp")
        File(sub, cleanName).writeBytes(bytes)
        touchUpdated(dir)
        return "$cleanFolder/$cleanName"
    }

    fun deleteScriptFile(id: String, fileName: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        val cleanName = sanitizeCodeFileName(fileName)
        if (cleanName == "script.rpy") return false
        val deleted = File(dir, cleanName).delete()
        if (deleted) touchUpdated(dir)
        return deleted
    }

    fun renameScriptFile(id: String, oldName: String, newName: String): Boolean {
        val dir = safeProjectDir(id) ?: return false
        val src = File(dir, sanitizeCodeFileName(oldName))
        val dst = File(dir, sanitizeCodeFileName(newName))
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
        if (patch.has("pyPackages")) meta.put("pyPackages", patch.optString("pyPackages").trim())
        meta.put("updatedAt", System.currentTimeMillis())
        metaFile.writeText(meta.toString(2), Charsets.UTF_8)
        return meta
    }


    fun saveImportedAsset(id: String, originalName: String, bytes: ByteArray, kind: String): String {
        val dir = safeProjectDir(id) ?: throw IllegalArgumentException("Проект не найден")
        val folder = when (kind.lowercase(Locale.US)) {
            "audio" -> "audio"
            "font", "fonts" -> "fonts"
            "video" -> "video"
            else -> "images"
        }
        val fallback = when (folder) {
            "audio" -> "track.mp3"
            "fonts" -> "font.ttf"
            "video" -> "clip.mp4"
            else -> "image.png"
        }
        val sub = File(dir, folder).apply { mkdirs() }
        val clean = sanitizeMediaName(originalName, fallback)
        File(sub, clean).writeBytes(bytes)
        touchUpdated(dir)
        return "$folder/$clean"
    }

    fun exportProjectBackupZip(id: String): File {
        val b = loadBundle(id)
        val slug = sanitizeSlug(b.meta.optString("title", b.id)).ifEmpty { b.id }
        val out = File(exportsRoot, "${slug}-project-backup.zip")
        ZipOutputStream(FileOutputStream(out)).use { zos ->
            putZip(zos, "project.json", b.meta.toString(2).toByteArray(Charsets.UTF_8))
            val icon = File(b.dir, "icon.png")
            if (icon.exists()) putZip(zos, "icon.png", icon.readBytes())
            for ((k, v) in b.scripts) putZip(zos, k, v.toByteArray(Charsets.UTF_8))
            for ((k, v) in b.pyModules) putZip(zos, k, v.toByteArray(Charsets.UTF_8))
            for (rel in b.mediaPaths) {
                val f = File(b.dir, rel)
                if (f.exists()) putZip(zos, rel, f.readBytes())
            }
        }
        return out
    }

    fun importProjectZip(zipBytes: ByteArray): JSONObject {
        val baseId = "imported_" + (System.currentTimeMillis() % 100000)
        var targetId = baseId
        var n = 2
        while (File(projectsRoot, targetId).exists()) {
            targetId = "${baseId}_$n"; n++
        }
        val dir = File(projectsRoot, targetId).apply { mkdirs() }
        try {
            var count = 0
            ZipInputStream(zipBytes.inputStream()).use { zis ->
                while (true) {
                    val ze = zis.nextEntry ?: break
                    if (ze.isDirectory) continue
                    val rawName = ze.name.replace("\\", "/").trimStart('/')
                    if (rawName.contains("..") || rawName.contains(":")) continue
                    val dest = File(dir, rawName)
                    if (!dest.canonicalPath.startsWith(dir.canonicalPath + File.separator)) continue
                    dest.parentFile?.mkdirs()
                    dest.writeBytes(zis.readBytes())
                    count++
                }
            }
            if (count == 0) throw IllegalArgumentException("ZIP-архив пуст")
            // Support archives that wrapped project inside a single subfolder
            val directMeta = File(dir, "project.json")
            if (!directMeta.exists()) {
                val subs = dir.listFiles()?.filter { it.isDirectory } ?: emptyList()
                if (subs.size == 1 && File(subs[0], "project.json").exists()) {
                    subs[0].listFiles()?.forEach { f -> f.copyRecursively(File(dir, f.name), overwrite = true) }
                    subs[0].deleteRecursively()
                }
            }
            val metaFile = File(dir, "project.json")
            val meta = if (metaFile.exists()) {
                JSONObject(metaFile.readText(Charsets.UTF_8))
            } else {
                JSONObject().apply {
                    put("title", "Импортированный проект")
                    put("packageName", "com.renpocket.$targetId")
                    put("version", "1.0.0")
                    put("versionCode", 1)
                    put("orientation", "landscape")
                }
            }
            meta.put("id", targetId)
            meta.put("updatedAt", System.currentTimeMillis())
            metaFile.writeText(meta.toString(2), Charsets.UTF_8)
            return meta
        } catch (t: Throwable) {
            dir.deleteRecursively()
            throw t
        }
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
        if (!(safeRel.startsWith("images/") || safeRel.startsWith("audio/") || safeRel.startsWith("fonts/") || safeRel.startsWith("video/")) || safeRel.contains("..")) return false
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
        for (sub in listOf("images", "audio", "fonts", "video")) {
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

    fun loadPlayerBytesAsset(name: String): ByteArray {
        return context.assets.open("player/$name").use { it.readBytes() }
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
            for ((name, txt) in b.pyModules) putZip(zos, name, txt.toByteArray(Charsets.UTF_8))
            for (rel in b.mediaPaths) {
                val f = File(b.dir, rel)
                if (f.exists()) putZip(zos, rel, f.readBytes())
            }
            val iconBytes = File(b.dir, "icon.png").takeIf { it.exists() }?.readBytes()
                ?: try { loadPlayerBytesAsset("default_icon.png") } catch (_: Exception) { null }
            if (iconBytes != null) putZip(zos, "icon.png", iconBytes)
            val title = b.meta.optString("title", b.id)
            val manifest = JSONObject().apply {
                put("name", title)
                put("short_name", title.take(16))
                put("start_url", "./index.html")
                put("display", "fullscreen")
                put("orientation", b.meta.optString("orientation", "landscape"))
                put("background_color", "#000000")
                put("theme_color", "#006699")
                if (iconBytes != null) {
                    put("icons", JSONArray().put(JSONObject().apply {
                        put("src", "icon.png"); put("sizes", "192x192"); put("type", "image/png")
                    }))
                }
            }.toString(2)
            putZip(zos, "manifest.json", manifest.toByteArray(Charsets.UTF_8))
            val swJs = """
                const CACHE = 'rnpk-$slug-v1';
                self.addEventListener('install', e => { self.skipWaiting(); });
                self.addEventListener('fetch', e => {
                  if (e.request.method !== 'GET') return;
                  e.respondWith(caches.open(CACHE).then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => { if (res.ok) c.put(e.request, res.clone()); return res; }))));
                });
            """.trimIndent() + "\n"
            putZip(zos, "sw.js", swJs.toByteArray(Charsets.UTF_8))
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
            for ((name, txt) in b.pyModules) putZip(zos, "game/$name", txt.toByteArray(Charsets.UTF_8))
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
                    f.name.contains("backup") -> "backup"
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

    private fun sanitizeCodeFileName(raw: String): String {
        val base = raw.trim().replace("\\", "/").substringAfterLast("/")
            .replace(Regex("[^A-Za-z0-9_.\\u0400-\\u04FF-]"), "_")
        val finalName = when {
            base.endsWith(".rpy") || base.endsWith(".py") -> base
            else -> "$base.rpy"
        }
        return finalName.ifBlank { "scene.rpy" }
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
                l.endsWith(".mp4") -> "video/mp4"
                l.endsWith(".webm") -> "video/webm"
                l.endsWith(".ttf") -> "font/ttf"
                l.endsWith(".otf") -> "font/otf"
                l.endsWith(".woff") -> "font/woff"
                l.endsWith(".woff2") -> "font/woff2"
                else -> "application/octet-stream"
            }
        }
    }
}
