package com.renpocket.studio

import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.CRC32
import java.util.zip.Deflater
import java.util.zip.ZipInputStream

/**
 * Упаковщик нативных десктопных сборок (Windows .exe и Linux x86_64) прямо на телефоне.
 * Присоединяет бинарный контейнер RNPKDATA + 28-байтный футер к встроенным C-раннерам.
 */
class DesktopPacker(
    private val store: ProjectStore,
    private val runtimeHelper: CloudAndRuntimeHelper
) {

    private val MAGIC = "RNPKDATA".toByteArray(Charsets.US_ASCII)

    fun exportWindowsExe(projectId: String, onProgress: (Int, String) -> Unit): File {
        onProgress(10, "Собираю файлы игры для Windows...")
        val bundle = store.loadBundle(projectId)
        val title = bundle.meta.optString("title", bundle.id).trim().ifEmpty { bundle.id }
        val slug = store.sanitizeSlug(title).ifEmpty { bundle.id }
        val ver = bundle.meta.optString("version", "1.0.0").ifEmpty { "1.0.0" }

        onProgress(28, "Читаю встроенный Windows-раннер (runner_win.exe)...")
        val runnerBytes = runtimeHelper.openRuntimeBytes("runner_win.exe")
            ?: throw IllegalStateException(
                "Не найден шаблон runner_win.exe. Соберите RenPocket Studio через GitHub Actions или загрузите раннер во вкладке «Экспорт»."
            )

        onProgress(55, "Упаковываю игру, скрипты и встроенный CPython...")
        val payload = buildPayload(projectId, bundle, includeWinPython = true)
        val safeVer = ver.replace(Regex("[^0-9A-Za-z._-]"), "_")
        val outExe = File(store.exportsRoot, "${slug}-v${safeVer}-win-x64.exe")

        onProgress(82, "Записываю исполняемый файл Windows EXE...")
        FileOutputStream(outExe).use { raw ->
            BufferedOutputStream(raw, 65536).use { out ->
                out.write(runnerBytes)
                out.write(payload.bytes)
                out.write(buildFooter(payload.fileCount, runnerBytes.size.toLong(), payload.bytes.size.toLong()))
            }
        }

        onProgress(100, "Windows EXE готов: ${outExe.name}")
        return outExe
    }

    fun exportLinuxZip(projectId: String, onProgress: (Int, String) -> Unit): File {
        onProgress(10, "Собираю файлы игры для Linux x86_64...")
        val bundle = store.loadBundle(projectId)
        val title = bundle.meta.optString("title", bundle.id).trim().ifEmpty { bundle.id }
        val slug = store.sanitizeSlug(title).ifEmpty { bundle.id }
        val ver = bundle.meta.optString("version", "1.0.0").ifEmpty { "1.0.0" }

        onProgress(28, "Читаю встроенный Linux-раннер (runner_linux)...")
        val runnerBytes = runtimeHelper.openRuntimeBytes("runner_linux")
            ?: throw IllegalStateException(
                "Не найден шаблон runner_linux. Соберите RenPocket Studio через GitHub Actions или загрузите раннер во вкладке «Экспорт»."
            )

        onProgress(55, "Упаковываю ресурсы RNPKDATA...")
        val payload = buildPayload(projectId, bundle, includeWinPython = false)
        val binStream = ByteArrayOutputStream(runnerBytes.size + payload.bytes.size + 32)
        binStream.write(runnerBytes)
        binStream.write(payload.bytes)
        binStream.write(buildFooter(payload.fileCount, runnerBytes.size.toLong(), payload.bytes.size.toLong()))
        val linuxBinary = binStream.toByteArray()

        val runSh = """
            #!/usr/bin/env bash
            set -e
            DIR="${'$'}(cd "${'$'}(dirname "${'$'}0")" && pwd)"
            chmod +x "${'$'}DIR/$slug"
            exec "${'$'}DIR/$slug"
        """.trimIndent() + "\n"

        val readme = """
            $title v$ver (Linux x86_64)
            ===========================
            Запуск:
              chmod +x $slug run.sh
              ./run.sh

            Сохранения хранятся в: ~/.local/share/renpocket/${bundle.id}/saves.json
            Для отображения окна используется установленный Chromium/Chrome/Edge/Firefox.
        """.trimIndent() + "\n"

        onProgress(84, "Упаковываю ZIP с Unix-правами 0755...")
        val safeVer = ver.replace(Regex("[^0-9A-Za-z._-]"), "_")
        val outZip = File(store.exportsRoot, "${slug}-v${safeVer}-linux-x64.zip")
        val iconBytes = File(bundle.dir, "icon.png").takeIf { it.exists() }?.readBytes()
            ?: try { store.loadPlayerBytesAsset("default_icon.png") } catch (_: Exception) { null }
        val desktopFile = """
            [Desktop Entry]
            Type=Application
            Name=$title
            Exec=sh -c 'DIR="${'$'}(dirname "${'$'}0")"; "${'$'}DIR/run.sh"' %k
            Icon=$slug
            Terminal=false
            Categories=Game;
        """.trimIndent() + "\n"
        val installSh = """
            #!/usr/bin/env bash
            set -e
            DIR="${'$'}(cd "${'$'}(dirname "${'$'}0")" && pwd)"
            mkdir -p "${'$'}HOME/.local/share/applications" "${'$'}HOME/.local/share/icons"
            cp "${'$'}DIR/icon.png" "${'$'}HOME/.local/share/icons/$slug.png" || true
            sed "s|^Exec=.*|Exec=\"${'$'}DIR/run.sh\"|" "${'$'}DIR/$slug.desktop" > "${'$'}HOME/.local/share/applications/$slug.desktop"
            chmod +x "${'$'}HOME/.local/share/applications/$slug.desktop"
            echo "Ярлык установлен в меню приложений."
        """.trimIndent() + "\n"
        val zipItems = mutableListOf(
            UnixZipEntry(slug, linuxBinary, isExec = true),
            UnixZipEntry("run.sh", runSh.toByteArray(Charsets.UTF_8), isExec = true),
            UnixZipEntry("$slug.desktop", desktopFile.toByteArray(Charsets.UTF_8), isExec = true),
            UnixZipEntry("install_desktop.sh", installSh.toByteArray(Charsets.UTF_8), isExec = true),
            UnixZipEntry("README.txt", readme.toByteArray(Charsets.UTF_8), isExec = false)
        )
        if (iconBytes != null) zipItems.add(UnixZipEntry("icon.png", iconBytes, isExec = false))
        writeUnixZip(outZip, zipItems)

        onProgress(100, "Linux-архив готов: ${outZip.name}")
        return outZip
    }

    private data class PayloadData(val fileCount: Int, val bytes: ByteArray)

    private fun buildPayload(
        projectId: String,
        bundle: ProjectStore.ProjectBundle,
        includeWinPython: Boolean
    ): PayloadData {
        val entries = mutableListOf<Pair<String, ByteArray>>()
        entries.add("index.html" to store.loadPlayerTextAsset("renpocket_player.html").toByteArray(Charsets.UTF_8))
        entries.add("renpocket_player.css" to store.loadPlayerTextAsset("renpocket_player.css").toByteArray(Charsets.UTF_8))
        entries.add("renpocket_engine.js" to store.loadPlayerTextAsset("renpocket_engine.js").toByteArray(Charsets.UTF_8))
        entries.add("rnpk_py_host.py" to store.loadPlayerTextAsset("rnpk_py_host.py").toByteArray(Charsets.UTF_8))
        entries.add("project.json" to store.buildRuntimeProjectJson(projectId, "./").toString(2).toByteArray(Charsets.UTF_8))

        for ((name, txt) in bundle.scripts) {
            entries.add(name to txt.toByteArray(Charsets.UTF_8))
        }
        for ((pyName, pyTxt) in bundle.pyModules) {
            entries.add(pyName to pyTxt.toByteArray(Charsets.UTF_8))
        }
        for (rel in bundle.mediaPaths) {
            val f = File(bundle.dir, rel)
            if (f.exists()) entries.add(rel to f.readBytes())
        }

        if (includeWinPython) {
            val pyZip = runtimeHelper.openRuntimeBytes("python_win_embed.zip")
            if (pyZip != null) {
                ZipInputStream(pyZip.inputStream()).use { zis ->
                    while (true) {
                        val ze = zis.nextEntry ?: break
                        if (ze.isDirectory) continue
                        val cleanName = ze.name.replace("\\", "/").trimStart('/')
                        if (cleanName.contains("..")) continue
                        val rawData = zis.readBytes()
                        val finalData = if (cleanName.lowercase().endsWith("._pth")) {
                            val lines = String(rawData, Charsets.UTF_8).lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.toMutableList()
                            if (!lines.contains(".")) lines.add(".")
                            if (!lines.contains("..")) lines.add("..")
                            if (!lines.contains("import site")) lines.add("import site")
                            (lines.joinToString("\r\n") + "\r\n").toByteArray(Charsets.UTF_8)
                        } else {
                            rawData
                        }
                        entries.add("python_embed/$cleanName" to finalData)
                    }
                }
            }
        }

        val out = ByteArrayOutputStream()
        for ((relPath, data) in entries) {
            val pathBytes = relPath.toByteArray(Charsets.UTF_8)
            out.write(u32le(pathBytes.size))
            out.write(pathBytes)
            out.write(u64le(data.size.toLong()))
            out.write(data)
        }
        return PayloadData(entries.size, out.toByteArray())
    }

    private fun buildFooter(fileCount: Int, payloadOffset: Long, payloadSize: Long): ByteArray {
        val bb = ByteBuffer.allocate(28).order(ByteOrder.LITTLE_ENDIAN)
        bb.putInt(fileCount)
        bb.putLong(payloadOffset)
        bb.putLong(payloadSize)
        bb.put(MAGIC)
        return bb.array()
    }

    private data class UnixZipEntry(val name: String, val data: ByteArray, val isExec: Boolean)

    private fun writeUnixZip(outFile: File, entries: List<UnixZipEntry>) {
        data class Written(val name: ByteArray, val crc: Long, val compSize: Long, val rawSize: Long, val off: Long, val mode: Int)
        FileOutputStream(outFile).use { fos ->
            val written = mutableListOf<Written>()
            var pos = 0L
            for (e in entries) {
                val nb = e.name.toByteArray(Charsets.UTF_8)
                val crc = CRC32().apply { update(e.data) }.value
                val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
                deflater.setInput(e.data)
                deflater.finish()
                val co = ByteArrayOutputStream(e.data.size / 2 + 64)
                val buf = ByteArray(16384)
                while (!deflater.finished()) {
                    val n = deflater.deflate(buf)
                    if (n > 0) co.write(buf, 0, n)
                }
                deflater.end()
                val payload = co.toByteArray()

                val lfh = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN)
                lfh.putInt(0x04034b50)
                lfh.putShort(20.toShort())
                lfh.putShort(0x0800.toShort())
                lfh.putShort(8.toShort())
                lfh.putShort(0.toShort())
                lfh.putShort(0x5421.toShort())
                lfh.putInt(crc.toInt())
                lfh.putInt(payload.size)
                lfh.putInt(e.data.size)
                lfh.putShort(nb.size.toShort())
                lfh.putShort(0.toShort())
                fos.write(lfh.array())
                fos.write(nb)
                fos.write(payload)

                // Unix file mode: regular file 0100755 or 0100644 shifted left 16 bits
                val unixMode = if (e.isExec) 0x81ED0000.toInt() else 0x81A40000.toInt()
                written.add(Written(nb, crc, payload.size.toLong(), e.data.size.toLong(), pos, unixMode))
                pos += 30L + nb.size + payload.size
            }

            val cdOffset = pos
            val cd = ByteArrayOutputStream()
            for (w in written) {
                val cdh = ByteBuffer.allocate(46).order(ByteOrder.LITTLE_ENDIAN)
                cdh.putInt(0x02014b50)
                cdh.putShort(0x0314.toShort()) // made by Unix (3), zip spec 2.0 (20)
                cdh.putShort(20.toShort())
                cdh.putShort(0x0800.toShort())
                cdh.putShort(8.toShort())
                cdh.putShort(0.toShort())
                cdh.putShort(0x5421.toShort())
                cdh.putInt(w.crc.toInt())
                cdh.putInt(w.compSize.toInt())
                cdh.putInt(w.rawSize.toInt())
                cdh.putShort(w.name.size.toShort())
                cdh.putShort(0.toShort())
                cdh.putShort(0.toShort())
                cdh.putShort(0.toShort())
                cdh.putShort(0.toShort())
                cdh.putInt(w.mode)
                cdh.putInt(w.off.toInt())
                cd.write(cdh.array())
                cd.write(w.name)
            }
            val cdBytes = cd.toByteArray()
            fos.write(cdBytes)

            val eocd = ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN)
            eocd.putInt(0x06054b50)
            eocd.putShort(0.toShort())
            eocd.putShort(0.toShort())
            eocd.putShort(written.size.toShort())
            eocd.putShort(written.size.toShort())
            eocd.putInt(cdBytes.size)
            eocd.putInt(cdOffset.toInt())
            eocd.putShort(0.toShort())
            fos.write(eocd.array())
        }
    }

    private fun u32le(v: Int): ByteArray = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array()
    private fun u64le(v: Long): ByteArray = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(v).array()
}
