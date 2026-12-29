package com.renpocket.studio

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Минимальный, безопасный патчер бинарного AndroidManifest.xml (AXML).
 * Поддерживает StringPool в UTF-8 и UTF-16LE, безопасно дописывает новые строки в конец пула
 * (без сдвига существующих индексов) и обновляет package, label, versionName, versionCode и screenOrientation.
 */
object BinaryXmlPatcher {

    private const val RES_XML_TYPE = 0x0003
    private const val RES_STRING_POOL_TYPE = 0x0001
    private const val RES_XML_RESOURCE_MAP_TYPE = 0x0180
    private const val RES_XML_START_ELEMENT_TYPE = 0x0102

    private const val FLAG_UTF8 = 0x00000100
    private const val FLAG_SORTED = 0x00000001

    private const val TYPE_STRING = 0x03
    private const val TYPE_INT_DEC = 0x10

    private const val ATTR_LABEL = 0x01010001
    private const val ATTR_SCREEN_ORIENTATION = 0x0101001e
    private const val ATTR_VERSION_CODE = 0x0101021b
    private const val ATTR_VERSION_NAME = 0x0101021c

    fun patchManifest(
        axml: ByteArray,
        newPackage: String,
        newLabel: String,
        newVersionName: String,
        newVersionCode: Int,
        screenOrientation: Int
    ): ByteArray {
        val buf = ByteBuffer.wrap(axml).order(ByteOrder.LITTLE_ENDIAN)
        val rootType = buf.getShort(0).toInt() and 0xFFFF
        val rootHeaderSize = buf.getShort(2).toInt() and 0xFFFF
        require(rootType == RES_XML_TYPE && rootHeaderSize == 8) {
            "Некорректный формат бинарного AndroidManifest.xml (type=0x${rootType.toString(16)})"
        }

        // Парсим StringPool и остальные чанки верхнего уровня
        var offset = rootHeaderSize
        var spOffset = -1
        var spSize = 0
        var resMap: IntArray = IntArray(0)
        val chunks = mutableListOf<Pair<Int, ByteArray>>() // (type, rawChunkCopy)

        while (offset + 8 <= axml.size) {
            val cType = buf.getShort(offset).toInt() and 0xFFFF
            val cSize = buf.getInt(offset + 4)
            require(cSize >= 8 && offset + cSize <= axml.size) {
                "Повреждённый чанк AXML на смещении $offset (size=$cSize)"
            }
            val copy = axml.copyOfRange(offset, offset + cSize)
            if (cType == RES_STRING_POOL_TYPE && spOffset == -1) {
                spOffset = chunks.size
                spSize = cSize
            } else if (cType == RES_XML_RESOURCE_MAP_TYPE) {
                val cHdr = buf.getShort(offset + 2).toInt() and 0xFFFF
                val count = (cSize - cHdr) / 4
                resMap = IntArray(count) { i -> buf.getInt(offset + cHdr + i * 4) }
            }
            chunks.add(cType to copy)
            offset += cSize
        }

        require(spOffset >= 0 && spSize >= 28) { "В AndroidManifest.xml не найден StringPool" }

        // Декодируем StringPool
        val spBytes = chunks[spOffset].second
        val spBuf = ByteBuffer.wrap(spBytes).order(ByteOrder.LITTLE_ENDIAN)
        val stringCount = spBuf.getInt(8)
        val styleCount = spBuf.getInt(12)
        val flags = spBuf.getInt(16)
        val stringsStart = spBuf.getInt(20)
        val stylesStart = spBuf.getInt(24)
        val isUtf8 = (flags and FLAG_UTF8) != 0

        val strings = MutableList(stringCount) { idx ->
            val strRel = spBuf.getInt(28 + idx * 4)
            val absPos = stringsStart + strRel
            if (isUtf8) readUtf8String(spBytes, absPos) else readUtf16String(spBytes, absPos)
        }

        val styleOffsets = if (styleCount > 0) {
            IntArray(styleCount) { idx -> spBuf.getInt(28 + stringCount * 4 + idx * 4) }
        } else {
            IntArray(0)
        }
        val stylesData = if (styleCount > 0 && stylesStart > 0 && stylesStart <= spBytes.size) {
            spBytes.copyOfRange(stylesStart, spBytes.size)
        } else {
            ByteArray(0)
        }

        fun appendString(value: String): Int {
            val idx = strings.size
            strings.add(value)
            return idx
        }

        val pkgIdx = appendString(newPackage)
        val labelIdx = appendString(newLabel)
        val verNameIdx = appendString(newVersionName)

        // Патчим START_ELEMENT чанки (НЕ трогая индексы существующих строк!)
        for (ci in chunks.indices) {
            val (cType, data) = chunks[ci]
            if (cType != RES_XML_START_ELEMENT_TYPE) continue
            val cb = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
            val nameIdx = cb.getInt(20)
            val elemName = if (nameIdx in 0 until stringCount) strings[nameIdx] else ""
            val attrStart = cb.getShort(24).toInt() and 0xFFFF
            val attrSize = cb.getShort(26).toInt() and 0xFFFF
            val attrCount = cb.getShort(28).toInt() and 0xFFFF
            if (attrSize < 20) continue

            val baseAttr = 16 + attrStart
            for (ai in 0 until attrCount) {
                val ap = baseAttr + ai * attrSize
                if (ap + 20 > data.size) break
                val attrNameIdx = cb.getInt(ap + 4)
                val attrName = if (attrNameIdx in 0 until stringCount) strings[attrNameIdx] else ""
                val resId = if (attrNameIdx in resMap.indices) resMap[attrNameIdx] else 0

                when {
                    elemName == "manifest" && attrName == "package" -> {
                        cb.putInt(ap + 8, pkgIdx)
                        cb.putShort(ap + 12, 8.toShort())
                        cb.put(ap + 14, 0.toByte())
                        cb.put(ap + 15, TYPE_STRING.toByte())
                        cb.putInt(ap + 16, pkgIdx)
                    }
                    elemName == "manifest" && (resId == ATTR_VERSION_NAME || attrName == "versionName") -> {
                        cb.putInt(ap + 8, verNameIdx)
                        cb.putShort(ap + 12, 8.toShort())
                        cb.put(ap + 14, 0.toByte())
                        cb.put(ap + 15, TYPE_STRING.toByte())
                        cb.putInt(ap + 16, verNameIdx)
                    }
                    elemName == "manifest" && (resId == ATTR_VERSION_CODE || attrName == "versionCode") -> {
                        cb.putInt(ap + 8, -1)
                        cb.putShort(ap + 12, 8.toShort())
                        cb.put(ap + 14, 0.toByte())
                        cb.put(ap + 15, TYPE_INT_DEC.toByte())
                        cb.putInt(ap + 16, newVersionCode)
                    }
                    (elemName == "application" || elemName == "activity") && (resId == ATTR_LABEL || attrName == "label") -> {
                        cb.putInt(ap + 8, labelIdx)
                        cb.putShort(ap + 12, 8.toShort())
                        cb.put(ap + 14, 0.toByte())
                        cb.put(ap + 15, TYPE_STRING.toByte())
                        cb.putInt(ap + 16, labelIdx)
                    }
                    elemName == "activity" && (resId == ATTR_SCREEN_ORIENTATION || attrName == "screenOrientation") -> {
                        cb.putInt(ap + 8, -1)
                        cb.putShort(ap + 12, 8.toShort())
                        cb.put(ap + 14, 0.toByte())
                        cb.put(ap + 15, TYPE_INT_DEC.toByte())
                        cb.putInt(ap + 16, screenOrientation)
                    }
                }
            }
        }

        // Собираем новый StringPool (сохраняя исходную кодировку и очищая SORTED флаг)
        val newFlags = flags and FLAG_SORTED.inv()
        val newSp = buildStringPool(strings, styleOffsets, stylesData, isUtf8, newFlags)
        chunks[spOffset] = RES_STRING_POOL_TYPE to newSp

        // Пересобираем весь AXML
        var totalSize = 8
        for ((_, c) in chunks) totalSize += c.size
        val out = ByteBuffer.allocate(totalSize).order(ByteOrder.LITTLE_ENDIAN)
        out.putShort(RES_XML_TYPE.toShort())
        out.putShort(8.toShort())
        out.putInt(totalSize)
        for ((_, c) in chunks) out.put(c)
        return out.array()
    }

    private fun readUtf8String(bytes: ByteArray, start: Int): String {
        var pos = start
        // utf16 length (пропускаем, 1 или 2 байта)
        val c1 = bytes[pos++].toInt() and 0xFF
        if ((c1 and 0x80) != 0) pos++
        // utf8 byte length (1 или 2 байта)
        var bLen = bytes[pos++].toInt() and 0xFF
        if ((bLen and 0x80) != 0) {
            val b2 = bytes[pos++].toInt() and 0xFF
            bLen = ((bLen and 0x7F) shl 8) or b2
        }
        return String(bytes, pos, bLen, Charsets.UTF_8)
    }

    private fun readUtf16String(bytes: ByteArray, start: Int): String {
        val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        var pos = start
        var len = bb.getShort(pos).toInt() and 0xFFFF
        pos += 2
        if ((len and 0x8000) != 0) {
            val low = bb.getShort(pos).toInt() and 0xFFFF
            pos += 2
            len = ((len and 0x7FFF) shl 16) or low
        }
        val chars = CharArray(len) { i -> bb.getShort(pos + i * 2).toInt().toChar() }
        return String(chars)
    }

    private fun writeUtf8Length(out: ByteArrayOutputStream, len: Int, utf16: Boolean) {
        if (utf16) {
            if (len > 0x7F) {
                out.write(((len ushr 8) and 0x7F) or 0x80)
                out.write(len and 0xFF)
            } else {
                out.write(len)
            }
        } else {
            if (len > 0x7F) {
                out.write(((len ushr 8) and 0x7F) or 0x80)
                out.write(len and 0xFF)
            } else {
                out.write(len)
            }
        }
    }

    private fun buildStringPool(
        strings: List<String>,
        styleOffsets: IntArray,
        stylesData: ByteArray,
        isUtf8: Boolean,
        flags: Int
    ): ByteArray {
        val strOffsets = IntArray(strings.size)
        val dataOut = ByteArrayOutputStream()

        for (i in strings.indices) {
            strOffsets[i] = dataOut.size()
            val s = strings[i]
            if (isUtf8) {
                val utf8 = s.toByteArray(Charsets.UTF_8)
                writeUtf8Length(dataOut, s.length, utf16 = true)
                writeUtf8Length(dataOut, utf8.size, utf16 = false)
                dataOut.write(utf8)
                dataOut.write(0)
            } else {
                val uLen = s.length
                if (uLen > 0x7FFF) {
                    val hi = ((uLen ushr 16) and 0x7FFF) or 0x8000
                    val lo = uLen and 0xFFFF
                    dataOut.write(hi and 0xFF)
                    dataOut.write((hi ushr 8) and 0xFF)
                    dataOut.write(lo and 0xFF)
                    dataOut.write((lo ushr 8) and 0xFF)
                } else {
                    dataOut.write(uLen and 0xFF)
                    dataOut.write((uLen ushr 8) and 0xFF)
                }
                for (ch in s) {
                    val code = ch.code
                    dataOut.write(code and 0xFF)
                    dataOut.write((code ushr 8) and 0xFF)
                }
                dataOut.write(0)
                dataOut.write(0)
            }
        }

        while (dataOut.size() % 4 != 0) dataOut.write(0)
        val strBytes = dataOut.toByteArray()

        val headerSize = 28
        val stringsStart = headerSize + strings.size * 4 + styleOffsets.size * 4
        val stylesStart = if (styleOffsets.isNotEmpty() && stylesData.isNotEmpty()) stringsStart + strBytes.size else 0
        var total = stringsStart + strBytes.size + stylesData.size
        val padEnd = (4 - (total % 4)) % 4
        total += padEnd

        val out = ByteBuffer.allocate(total).order(ByteOrder.LITTLE_ENDIAN)
        out.putShort(RES_STRING_POOL_TYPE.toShort())
        out.putShort(headerSize.toShort())
        out.putInt(total)
        out.putInt(strings.size)
        out.putInt(styleOffsets.size)
        out.putInt(flags)
        out.putInt(stringsStart)
        out.putInt(stylesStart)
        for (off in strOffsets) out.putInt(off)
        for (off in styleOffsets) out.putInt(off)
        out.put(strBytes)
        if (stylesData.isNotEmpty()) out.put(stylesData)
        repeat(padEnd) { out.put(0.toByte()) }
        return out.array()
    }
}
