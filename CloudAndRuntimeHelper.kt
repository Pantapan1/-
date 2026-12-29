package com.renpocket.studio

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

class CloudAndRuntimeHelper(private val context: Context) {

    val runtimeDir = File(context.filesDir, "runtime").apply { mkdirs() }

    private val knownRuntimes = listOf(
        "player_template.apk",
        "runner_win.exe",
        "runner_linux",
        "python_win_embed.zip"
    )

    fun openRuntimeBytes(fileName: String): ByteArray? {
        val overrideFile = File(runtimeDir, fileName)
        if (overrideFile.exists() && overrideFile.length() > 1024) {
            return overrideFile.readBytes()
        }
        return try {
            context.assets.open("runtimes/$fileName").use { it.readBytes() }
        } catch (_: Exception) {
            null
        }
    }

    fun getRuntimeStatus(): JSONObject {
        val out = JSONObject()
        for (name in knownRuntimes) {
            val overrideFile = File(runtimeDir, name)
            val info = JSONObject()
            if (overrideFile.exists() && overrideFile.length() > 1024) {
                info.put("available", true)
                info.put("source", "downloaded")
                info.put("sizeBytes", overrideFile.length())
            } else {
                val assetSize = try {
                    context.assets.open("runtimes/$name").use { it.readBytes().size.toLong() }
                } catch (_: Exception) {
                    -1L
                }
                info.put("available", assetSize > 1024)
                info.put("source", if (assetSize > 1024) "embedded" else "missing")
                info.put("sizeBytes", if (assetSize > 0) assetSize else 0L)
            }
            out.put(name, info)
        }
        return out
    }

    fun downloadRuntime(fileName: String, urlStr: String, onProgress: (Int, String) -> Unit): Long {
        require(fileName in knownRuntimes) { "Неизвестный шаблон: $fileName" }
        require(urlStr.startsWith("https://")) { "URL должен начинаться с https://" }
        val target = File(runtimeDir, fileName)
        val tmp = File(runtimeDir, "$fileName.part")

        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 30000
            requestMethod = "GET"
            instanceFollowRedirects = true
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("Сервер вернул HTTP $code")
            }
            val total = conn.contentLengthLong.coerceAtLeast(1L)
            var downloaded = 0L
            conn.inputStream.use { inp ->
                FileOutputStream(tmp).use { out ->
                    val buf = ByteArray(16384)
                    while (true) {
                        val n = inp.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        downloaded += n
                        val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 99)
                        onProgress(pct, "Загрузка $fileName: $pct%")
                    }
                }
            }
            if (downloaded < 1024) {
                tmp.delete()
                throw IllegalStateException("Скачанный файл слишком мал ($downloaded байт)")
            }
            tmp.renameTo(target)
            onProgress(100, "$fileName успешно обновлён")
            return downloaded
        } finally {
            conn.disconnect()
        }
    }


    fun pushProjectToGithub(
        ownerRepo: String,
        branch: String,
        baseDir: String,
        token: String,
        bundle: ProjectStore.ProjectBundle,
        includeMedia: Boolean = false,
        onProgress: (Int, String) -> Unit
    ): String {
        val cleanRepo = ownerRepo.trim().removePrefix("https://github.com/").trim('/')
        require(cleanRepo.contains("/")) { "Укажите репозиторий в формате owner/repo" }
        require(token.isNotBlank()) { "Укажите GitHub Token (PAT) с правом contents:write" }
        val ref = branch.trim().ifEmpty { "main" }
        val cleanBase = baseDir.trim().trim('/').let { if (it.isEmpty()) "projects/${bundle.id}" else it }

        val filesToPush = LinkedHashMap<String, ByteArray>()
        filesToPush["project.json"] = bundle.meta.toString(2).toByteArray(Charsets.UTF_8)
        for ((k, v) in bundle.scripts) filesToPush[k] = v.toByteArray(Charsets.UTF_8)
        for ((k, v) in bundle.pyModules) filesToPush[k] = v.toByteArray(Charsets.UTF_8)
        var skippedLarge = 0
        if (includeMedia) {
            for (rel in bundle.mediaPaths) {
                val f = File(bundle.dir, rel)
                if (!f.exists()) continue
                if (f.length() <= 2 * 1024 * 1024L) {
                    filesToPush[rel] = f.readBytes()
                } else {
                    skippedLarge++
                }
            }
        }

        val entries = filesToPush.entries.toList()
        var pushed = 0
        for ((idx, entry) in entries.withIndex()) {
            val relPath = "$cleanBase/${entry.key}"
            val pct = ((idx * 100) / entries.size.coerceAtLeast(1)).coerceIn(5, 95)
            onProgress(pct, "GitHub: отправка ${entry.key} (${idx + 1}/${entries.size})...")
            val existingSha = fetchGithubFileSha(cleanRepo, relPath, ref, token.trim())
            putGithubFile(cleanRepo, relPath, ref, token.trim(), entry.value, existingSha, "RenPocket backup: ${entry.key}")
            pushed++
        }
        onProgress(100, "Отправлено файлов в GitHub: $pushed")
        val skipNote = if (skippedLarge > 0) ", пропущено >2 МБ: $skippedLarge" else ""
        return "Отправлено в $cleanRepo/$cleanBase ($pushed файлов$skipNote)"
    }

    private fun fetchGithubFileSha(repo: String, path: String, ref: String, token: String): String? {
        val encPath = path.split("/").joinToString("/") { java.net.URLEncoder.encode(it, "UTF-8").replace("+", "%20") }
        val url = URL("https://api.github.com/repos/$repo/contents/$encPath?ref=${java.net.URLEncoder.encode(ref, "UTF-8")}")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 12000
            readTimeout = 15000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        }
        return try {
            if (conn.responseCode == 200) {
                val txt = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                JSONObject(txt).optString("sha", "").ifBlank { null }
            } else null
        } finally {
            conn.disconnect()
        }
    }

    private fun putGithubFile(repo: String, path: String, ref: String, token: String, bytes: ByteArray, sha: String?, msg: String) {
        val encPath = path.split("/").joinToString("/") { java.net.URLEncoder.encode(it, "UTF-8").replace("+", "%20") }
        val url = URL("https://api.github.com/repos/$repo/contents/$encPath")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "PUT"
            doOutput = true
            connectTimeout = 15000
            readTimeout = 20000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
            setRequestProperty("Content-Type", "application/json; charset=UTF-8")
        }
        try {
            val payload = JSONObject().apply {
                put("message", msg)
                put("branch", ref)
                put("content", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
                if (sha != null) put("sha", sha)
            }.toString().toByteArray(Charsets.UTF_8)
            conn.outputStream.use { it.write(payload) }
            val code = conn.responseCode
            if (code !in 200..299) {
                val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
                throw IllegalStateException("GitHub PUT $path -> HTTP $code: ${err.take(220)}")
            }
        } finally {
            conn.disconnect()
        }
    }


    fun pullProjectFromGithub(
        ownerRepo: String,
        branch: String,
        baseDir: String,
        token: String,
        targetDir: File,
        onProgress: (Int, String) -> Unit
    ): String {
        val cleanRepo = ownerRepo.trim().removePrefix("https://github.com/").trim('/')
        require(cleanRepo.contains("/")) { "Укажите репозиторий в формате owner/repo" }
        val ref = branch.trim().ifEmpty { "main" }
        val cleanBase = baseDir.trim().trim('/')
        val apiPath = if (cleanBase.isEmpty()) "" else "/$cleanBase"
        val urlStr = "https://api.github.com/repos/$cleanRepo/contents$apiPath?ref=${java.net.URLEncoder.encode(ref, "UTF-8")}"
        onProgress(15, "Читаю список файлов в $cleanRepo...")
        val arr = fetchGithubDirListing(urlStr, token.trim())
        var pulled = 0
        for (i in 0 until arr.length()) {
            val item = arr.getJSONObject(i)
            val type = item.optString("type")
            val name = item.optString("name")
            if (name.contains("..") || name.contains("/") || name.contains("\\")) continue
            if (type == "file" && (name.endsWith(".rpy") || name.endsWith(".py") || name == "project.json")) {
                val dlUrl = item.optString("download_url")
                if (dlUrl.startsWith("https://")) {
                    val pct = 20 + ((i * 75) / arr.length().coerceAtLeast(1))
                    onProgress(pct, "Скачиваю $name...")
                    val bytes = downloadRawUrl(dlUrl, token.trim())
                    File(targetDir, name).writeBytes(bytes)
                    pulled++
                }
            }
        }
        onProgress(100, "Получено файлов из GitHub: $pulled")
        return "Загружено из $cleanRepo/$cleanBase: $pulled файлов (.rpy, .py, project.json)"
    }

    private fun fetchGithubDirListing(urlStr: String, token: String): org.json.JSONArray {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15000
            readTimeout = 20000
            setRequestProperty("Accept", "application/vnd.github+json")
            if (token.isNotBlank()) setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        }
        return try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("GitHub API вернул HTTP $code")
            }
            val txt = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            org.json.JSONArray(txt)
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadRawUrl(urlStr: String, token: String): ByteArray {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15000
            readTimeout = 25000
            if (token.isNotBlank()) setRequestProperty("Authorization", "Bearer $token")
        }
        return try {
            conn.inputStream.use { it.readBytes() }
        } finally {
            conn.disconnect()
        }
    }

    fun triggerGithubWorkflow(
        ownerRepo: String,
        workflowFile: String,
        branch: String,
        token: String
    ): String {
        val cleanRepo = ownerRepo.trim().removePrefix("https://github.com/").trim('/')
        require(cleanRepo.contains("/")) { "Укажите репозиторий в формате owner/repo" }
        require(token.isNotBlank()) { "Укажите GitHub Token (PAT) с правом actions:write" }
        val wf = workflowFile.trim().ifEmpty { "build.yml" }
        val ref = branch.trim().ifEmpty { "main" }

        val url = URL("https://api.github.com/repos/$cleanRepo/actions/workflows/$wf/dispatches")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 15000
            readTimeout = 20000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Authorization", "Bearer ${token.trim()}")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
            setRequestProperty("Content-Type", "application/json; charset=UTF-8")
        }
        try {
            val body = JSONObject().put("ref", ref).toString().toByteArray(Charsets.UTF_8)
            conn.outputStream.use { it.write(body) }
            val code = conn.responseCode
            if (code == 204 || code in 200..299) {
                return "Запуск GitHub Actions отправлен ($cleanRepo / $wf / $ref)"
            }
            val err = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
            throw IllegalStateException("GitHub API вернул HTTP $code: ${err.take(240)}")
        } finally {
            conn.disconnect()
        }
    }
}
