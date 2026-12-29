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
        "runner_linux"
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
