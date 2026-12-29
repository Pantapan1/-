package com.renpocket.studio

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class RenPocketBridge(
    private val activity: MainActivity,
    private val webView: WebView,
    private val store: ProjectStore,
    private val apkBuilder: LocalApkBuilder,
    private val desktopPacker: DesktopPacker,
    private val runtimeHelper: CloudAndRuntimeHelper
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()

    fun emitEvent(eventName: String, payload: JSONObject) {
        val wrapped = JSONObject().apply {
            put("event", eventName)
            put("data", payload)
        }.toString()
        val js = "window.RenPocketIDE && window.RenPocketIDE.onNativeEvent($wrapped);"
        mainHandler.post {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun ok(extra: JSONObject.() -> Unit = {}): String {
        return JSONObject().apply {
            put("ok", true)
            extra()
        }.toString()
    }

    private fun fail(err: Throwable): String {
        val msg = err.message ?: err.javaClass.simpleName
        return JSONObject().apply {
            put("ok", false)
            put("error", msg)
        }.toString()
    }

    @JavascriptInterface
    fun listProjects(): String = try {
        store.listProjects().toString()
    } catch (e: Exception) {
        "[]"
    }

    @JavascriptInterface
    fun createProject(title: String, pkg: String, orientation: String): String = try {
        ok { put("project", store.createProject(title, pkg, orientation)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun deleteProject(id: String): String = try {
        ok { put("deleted", store.deleteProject(id)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun getProject(id: String): String = try {
        ok { put("project", store.getProjectJson(id)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun saveScriptFile(id: String, fileName: String, content: String): String = try {
        store.saveScriptFile(id, fileName, content)
        ok()
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun deleteScriptFile(id: String, fileName: String): String = try {
        ok { put("deleted", store.deleteScriptFile(id, fileName)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun renameScriptFile(id: String, oldName: String, newName: String): String = try {
        ok { put("renamed", store.renameScriptFile(id, oldName, newName)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun saveProjectMeta(id: String, patchJson: String): String = try {
        val updated = store.saveProjectMeta(id, JSONObject(patchJson))
        ok { put("meta", updated) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun deleteMedia(id: String, relPath: String): String = try {
        ok { put("deleted", store.deleteMedia(id, relPath)) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun pickMedia(id: String, isAudio: Boolean) {
        mainHandler.post { activity.openMediaPicker(id, isAudio) }
    }

    @JavascriptInterface
    fun pickIcon(id: String) {
        mainHandler.post { activity.openIconPicker(id) }
    }

    @JavascriptInterface
    fun listExports(): String = try {
        store.listExports().toString()
    } catch (_: Exception) {
        "[]"
    }

    @JavascriptInterface
    fun deleteExport(fileName: String): String = try {
        val f = safeExportFile(fileName)
        ok { put("deleted", f != null && f.delete()) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun shareExport(fileName: String) {
        val f = safeExportFile(fileName) ?: return
        mainHandler.post { activity.shareFile(f) }
    }

    @JavascriptInterface
    fun installApk(fileName: String) {
        val f = safeExportFile(fileName) ?: return
        mainHandler.post { activity.installApkFile(f) }
    }

    @JavascriptInterface
    fun saveExportToDevice(fileName: String) {
        val f = safeExportFile(fileName) ?: return
        mainHandler.post { activity.openSaveExportPicker(f) }
    }

    @JavascriptInterface
    fun exportApk(id: String) = runExportJob("apk") { onProgress ->
        apkBuilder.buildApk(id, onProgress)
    }

    @JavascriptInterface
    fun exportWindowsExe(id: String) = runExportJob("exe") { onProgress ->
        desktopPacker.exportWindowsExe(id, onProgress)
    }

    @JavascriptInterface
    fun exportLinux(id: String) = runExportJob("linux") { onProgress ->
        desktopPacker.exportLinuxZip(id, onProgress)
    }

    @JavascriptInterface
    fun exportWebZip(id: String) = runExportJob("web") { onProgress ->
        onProgress(35, "Упаковываю HTML5 Web-архив...")
        val out = store.exportWebZip(id)
        onProgress(100, "Web-архив готов: ${out.name}")
        out
    }

    @JavascriptInterface
    fun exportSingleHtml(id: String) = runExportJob("html") { onProgress ->
        onProgress(35, "Встраиваю ресурсы в один HTML...")
        val out = store.exportSingleHtml(id)
        onProgress(100, "HTML-файл готов: ${out.name}")
        out
    }

    @JavascriptInterface
    fun exportRenPyZip(id: String) = runExportJob("renpy") { onProgress ->
        onProgress(35, "Собираю проект Ren'Py (game/)...")
        val out = store.exportRenPyProjectZip(id)
        onProgress(100, "Исходник Ren'Py готов: ${out.name}")
        out
    }

    private fun runExportJob(kind: String, task: ((Int, String) -> Unit) -> File) {
        executor.execute {
            try {
                val outFile = task { pct, msg ->
                    emitEvent("progress", JSONObject().apply {
                        put("kind", kind)
                        put("percent", pct)
                        put("message", msg)
                    })
                }
                emitEvent("exportDone", JSONObject().apply {
                    put("kind", kind)
                    put("name", outFile.name)
                    put("sizeBytes", outFile.length())
                })
            } catch (t: Throwable) {
                emitEvent("exportError", JSONObject().apply {
                    put("kind", kind)
                    put("error", "${t.message ?: t.javaClass.simpleName}\n${t.stackTraceToString().take(800)}")
                })
            }
        }
    }

    @JavascriptInterface
    fun getRuntimeStatus(): String = try {
        ok { put("runtimes", runtimeHelper.getRuntimeStatus()) }
    } catch (e: Exception) {
        fail(e)
    }

    @JavascriptInterface
    fun downloadRuntime(fileName: String, url: String) {
        executor.execute {
            try {
                val size = runtimeHelper.downloadRuntime(fileName, url) { pct, msg ->
                    emitEvent("progress", JSONObject().apply {
                        put("kind", "runtime")
                        put("percent", pct)
                        put("message", msg)
                    })
                }
                emitEvent("runtimeUpdated", JSONObject().apply {
                    put("name", fileName)
                    put("sizeBytes", size)
                })
            } catch (t: Throwable) {
                emitEvent("runtimeError", JSONObject().apply {
                    put("name", fileName)
                    put("error", t.message ?: t.javaClass.simpleName)
                })
            }
        }
    }

    @JavascriptInterface
    fun triggerCloudBuild(ownerRepo: String, workflowFile: String, branch: String, token: String) {
        executor.execute {
            try {
                val msg = runtimeHelper.triggerGithubWorkflow(ownerRepo, workflowFile, branch, token)
                emitEvent("cloudDone", JSONObject().put("message", msg))
            } catch (t: Throwable) {
                emitEvent("cloudError", JSONObject().put("error", t.message ?: t.javaClass.simpleName))
            }
        }
    }

    @JavascriptInterface
    fun showToast(msg: String) {
        mainHandler.post {
            Toast.makeText(activity as Context, msg, Toast.LENGTH_SHORT).show()
        }
    }

    fun shutdown() {
        executor.shutdownNow()
    }

    private fun safeExportFile(fileName: String): File? {
        if (fileName.isBlank() || fileName.contains("..") || fileName.contains("/") || fileName.contains("\\")) {
            return null
        }
        val f = File(store.exportsRoot, fileName)
        return if (f.exists() && f.isFile) f else null
    }
}
