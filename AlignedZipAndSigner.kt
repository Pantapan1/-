package com.renpocket.studio

import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.math.BigInteger
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.PKCS8EncodedKeySpec
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.CRC32
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * Упаковщик выровненных ZIP/APK с сохранением resources.arsc без сжатия (выравнивание 4 байта)
 * и чистой подписью APK по схемам v1 (JAR PKCS#7) + v2 + v3 без внешних зависимостей.
 */
object AlignedZipAndSigner {

    private const val CHUNK_SIZE = 1024 * 1024 // 1 MiB
    private const val SIG_ALG_RSA_PKCS1_V15_SHA256 = 0x0103
    private const val APK_SIG_SCHEME_V2_ID = 0x7109871a
    private const val APK_SIG_SCHEME_V3_ID = 0xf05368c0.toInt()
    private val APK_SIG_MAGIC = "APK Sig Block 42".toByteArray(Charsets.US_ASCII)

    data class SigningIdentity(
        val privateKey: PrivateKey,
        val cert: X509Certificate,
        val certDer: ByteArray,
        val spkiDer: ByteArray
    )

    data class ZipItem(
        val name: String,
        val data: ByteArray,
        val stored: Boolean,
        val alignBytes: Int = 1
    )

    private data class WrittenEntry(
        val nameBytes: ByteArray,
        val method: Int,
        val crc: Long,
        val compSize: Long,
        val rawSize: Long,
        val localOffset: Long
    )

    fun loadOrCreateIdentity(signingDir: File): SigningIdentity {
        signingDir.mkdirs()
        val keyFile = File(signingDir, "renpocket_user.pk8")
        val certFile = File(signingDir, "renpocket_user.der")

        if (keyFile.exists() && certFile.exists()) {
            try {
                val kf = KeyFactory.getInstance("RSA")
                val priv = kf.generatePrivate(PKCS8EncodedKeySpec(keyFile.readBytes()))
                val cf = CertificateFactory.getInstance("X.509")
                val cert = cf.generateCertificate(certFile.readBytes().inputStream()) as X509Certificate
                return SigningIdentity(priv, cert, cert.encoded, cert.publicKey.encoded)
            } catch (_: Exception) {
                // Перегенерируем ключ при повреждении
            }
        }

        val kpg = KeyPairGenerator.getInstance("RSA")
        kpg.initialize(2048, SecureRandom())
        val kp = kpg.generateKeyPair()
        val certDer = buildSelfSignedX509Cert(kp.private, kp.public.encoded)
        val cf = CertificateFactory.getInstance("X.509")
        val cert = cf.generateCertificate(certDer.inputStream()) as X509Certificate

        keyFile.writeBytes(kp.private.encoded)
        certFile.writeBytes(certDer)
        return SigningIdentity(kp.private, cert, certDer, kp.public.encoded)
    }


    fun getIdentityFingerprint(signingDir: File): String {
        val id = loadOrCreateIdentity(signingDir)
        val sha = MessageDigest.getInstance("SHA-256").digest(id.certDer)
        return sha.joinToString(":") { "%02X".format(it) }
    }

    fun exportIdentityZip(signingDir: File, outFile: File): File {
        loadOrCreateIdentity(signingDir)
        val keyFile = File(signingDir, "renpocket_user.pk8")
        val certFile = File(signingDir, "renpocket_user.der")
        outFile.parentFile?.mkdirs()
        ZipOutputStream(FileOutputStream(outFile)).use { zos ->
            zos.putNextEntry(ZipEntry("renpocket_user.pk8"))
            zos.write(keyFile.readBytes())
            zos.closeEntry()
            zos.putNextEntry(ZipEntry("renpocket_user.der"))
            zos.write(certFile.readBytes())
            zos.closeEntry()
        }
        return outFile
    }

    fun importIdentityZip(signingDir: File, zipBytes: ByteArray): String {
        var pk8: ByteArray? = null
        var der: ByteArray? = null
        ZipInputStream(zipBytes.inputStream()).use { zis ->
            while (true) {
                val ze = zis.nextEntry ?: break
                if (ze.isDirectory) continue
                val name = ze.name.substringAfterLast("/")
                when (name) {
                    "renpocket_user.pk8" -> pk8 = zis.readBytes()
                    "renpocket_user.der" -> der = zis.readBytes()
                }
            }
        }
        val kBytes = pk8 ?: throw IllegalArgumentException("В архиве нет файла renpocket_user.pk8")
        val cBytes = der ?: throw IllegalArgumentException("В архиве нет файла renpocket_user.der")
        val kf = KeyFactory.getInstance("RSA")
        val priv = kf.generatePrivate(PKCS8EncodedKeySpec(kBytes))
        val cf = CertificateFactory.getInstance("X.509")
        val cert = cf.generateCertificate(cBytes.inputStream()) as X509Certificate
        // Validate key pair actually matches certificate public key
        val probe = "renpocket-verify".toByteArray(Charsets.UTF_8)
        val s = Signature.getInstance("SHA256withRSA")
        s.initSign(priv); s.update(probe)
        val sig = s.sign()
        val v = Signature.getInstance("SHA256withRSA")
        v.initVerify(cert.publicKey); v.update(probe)
        require(v.verify(sig)) { "Приватный ключ не соответствует сертификату!" }
        signingDir.mkdirs()
        File(signingDir, "renpocket_user.pk8").writeBytes(kBytes)
        File(signingDir, "renpocket_user.der").writeBytes(cBytes)
        val sha = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
        return sha.joinToString(":") { "%02X".format(it) }
    }


    fun importPkcs12Keystore(signingDir: File, p12Bytes: ByteArray, password: String): String {
        val ks = KeyStore.getInstance("PKCS12")
        val pwd = password.toCharArray()
        ks.load(p12Bytes.inputStream(), pwd)
        val aliases = ks.aliases()
        var chosenAlias: String? = null
        while (aliases.hasMoreElements()) {
            val a = aliases.nextElement()
            if (ks.isKeyEntry(a)) { chosenAlias = a; break }
        }
        val alias = chosenAlias ?: throw IllegalArgumentException("В keystore не найден приватный ключ")
        val priv = ks.getKey(alias, pwd) as? PrivateKey
            ?: throw IllegalArgumentException("Не удалось извлечь приватный ключ (проверьте пароль)")
        val cert = ks.getCertificate(alias) as? X509Certificate
            ?: throw IllegalArgumentException("В keystore нет сертификата X.509 для $alias")
        signingDir.mkdirs()
        File(signingDir, "renpocket_user.pk8").writeBytes(priv.encoded)
        File(signingDir, "renpocket_user.der").writeBytes(cert.encoded)
        val sha = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
        return sha.joinToString(":") { "%02X".format(it) }
    }

    fun writeAndSignApk(
        entries: List<ZipItem>,
        outputFile: File,
        identity: SigningIdentity,
        minSdk: Int = 24
    ) {
        val cleanEntries = entries.filter { e ->
            val u = e.name.uppercase(Locale.US)
            !(u.startsWith("META-INF/") && (u.endsWith(".SF") || u.endsWith(".RSA") || u.endsWith(".DSA") || u.endsWith(".EC") || u == "META-INF/MANIFEST.MF"))
        }.sortedBy { it.name }

        // 1. Формируем v1 подпись (MANIFEST.MF, RENPK.SF, RENPK.RSA)
        val manifestBytes = buildManifest(cleanEntries)
        val sfBytes = buildSignatureFile(manifestBytes)
        val rsaBytes = buildPkcs7DetachedSignature(sfBytes, identity)

        val allEntries = ArrayList<ZipItem>(cleanEntries.size + 3)
        allEntries.addAll(cleanEntries)
        allEntries.add(ZipItem("META-INF/MANIFEST.MF", manifestBytes, stored = false))
        allEntries.add(ZipItem("META-INF/RENPK.SF", sfBytes, stored = false))
        allEntries.add(ZipItem("META-INF/RENPK.RSA", rsaBytes, stored = false))

        // 2. Пишем выровненный временный ZIP
        val tmpZip = File(outputFile.parentFile, "${outputFile.name}.tmp")
        var cdOffset = 0L
        var eocdOffset = 0L
        var cdBytes: ByteArray
        var eocdBytes: ByteArray

        FileOutputStream(tmpZip).use { fos ->
            val written = mutableListOf<WrittenEntry>()
            var pos = 0L

            for (item in allEntries) {
                val nameBytes = item.name.toByteArray(Charsets.UTF_8)
                val crc = CRC32().apply { update(item.data) }.value
                val rawSize = item.data.size.toLong()
                val method: Int
                val payload: ByteArray
                if (item.stored) {
                    method = 0
                    payload = item.data
                } else {
                    method = 8
                    payload = deflateRaw(item.data)
                }
                val compSize = payload.size.toLong()

                val extra = if (item.stored && item.alignBytes > 1) {
                    val dataStart = pos + 30L + nameBytes.size
                    val rem = (dataStart % item.alignBytes).toInt()
                    val pad = if (rem == 0) 0 else (item.alignBytes - rem)
                    ByteArray(pad)
                } else {
                    ByteArray(0)
                }

                val lfh = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN)
                lfh.putInt(0x04034b50) // LFH sig
                lfh.putShort(20.toShort()) // version needed
                lfh.putShort(0x0800.toShort()) // UTF-8 flag
                lfh.putShort(method.toShort())
                lfh.putShort(0.toShort()) // mod time
                lfh.putShort(0x5421.toShort()) // mod date
                lfh.putInt(crc.toInt())
                lfh.putInt(compSize.toInt())
                lfh.putInt(rawSize.toInt())
                lfh.putShort(nameBytes.size.toShort())
                lfh.putShort(extra.size.toShort())

                fos.write(lfh.array())
                fos.write(nameBytes)
                if (extra.isNotEmpty()) fos.write(extra)
                fos.write(payload)

                written.add(WrittenEntry(nameBytes, method, crc, compSize, rawSize, pos))
                pos += 30L + nameBytes.size + extra.size + payload.size
            }

            cdOffset = pos
            val cdOut = ByteArrayOutputStream()
            for (we in written) {
                val cdh = ByteBuffer.allocate(46).order(ByteOrder.LITTLE_ENDIAN)
                cdh.putInt(0x02014b50) // CDH sig
                cdh.putShort(20.toShort()) // version made by
                cdh.putShort(20.toShort()) // version needed
                cdh.putShort(0x0800.toShort()) // UTF-8 flag
                cdh.putShort(we.method.toShort())
                cdh.putShort(0.toShort())
                cdh.putShort(0x5421.toShort())
                cdh.putInt(we.crc.toInt())
                cdh.putInt(we.compSize.toInt())
                cdh.putInt(we.rawSize.toInt())
                cdh.putShort(we.nameBytes.size.toShort())
                cdh.putShort(0.toShort()) // extra len
                cdh.putShort(0.toShort()) // comment len
                cdh.putShort(0.toShort()) // disk start
                cdh.putShort(0.toShort()) // internal attrs
                cdh.putInt(0) // external attrs
                cdh.putInt(we.localOffset.toInt())
                cdOut.write(cdh.array())
                cdOut.write(we.nameBytes)
            }
            cdBytes = cdOut.toByteArray()
            fos.write(cdBytes)

            eocdOffset = cdOffset + cdBytes.size
            val eocd = ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN)
            eocd.putInt(0x06054b50)
            eocd.putShort(0.toShort())
            eocd.putShort(0.toShort())
            eocd.putShort(written.size.toShort())
            eocd.putShort(written.size.toShort())
            eocd.putInt(cdBytes.size)
            eocd.putInt(cdOffset.toInt())
            eocd.putShort(0.toShort())
            eocdBytes = eocd.array()
            fos.write(eocdBytes)
        }

        // 3. Считаем APK Signature Scheme v2 + v3 дайджест по 3 секциям
        val topDigest = computeApkContentDigest(tmpZip, cdOffset, cdBytes, eocdBytes)
        val v2Block = buildV2Block(topDigest, identity)
        val v3Block = buildV3Block(topDigest, identity, minSdk)
        val sigBlock = wrapApkSigningBlock(
            listOf(
                APK_SIG_SCHEME_V2_ID to v2Block,
                APK_SIG_SCHEME_V3_ID to v3Block
            )
        )

        // 4. Собираем итоговый подписанный APK со сдвинутым cdOffset в EOCD
        val finalEocd = eocdBytes.copyOf()
        ByteBuffer.wrap(finalEocd).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(16, (cdOffset + sigBlock.size).toInt())

        outputFile.parentFile?.mkdirs()
        FileOutputStream(outputFile).use { out ->
            RandomAccessFile(tmpZip, "r").use { raf ->
                val buf = ByteArray(65536)
                var remaining = cdOffset
                while (remaining > 0) {
                    val toRead = minOf(buf.size.toLong(), remaining).toInt()
                    val n = raf.read(buf, 0, toRead)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                    remaining -= n
                }
            }
            out.write(sigBlock)
            out.write(cdBytes)
            out.write(finalEocd)
        }
        tmpZip.delete()
    }

    private fun computeApkContentDigest(
        zipFile: File,
        cdOffset: Long,
        cdBytes: ByteArray,
        eocdBytes: ByteArray
    ): ByteArray {
        val chunkDigests = mutableListOf<ByteArray>()
        val md = MessageDigest.getInstance("SHA-256")
        val lenBuf = ByteArray(4)

        fun hashChunk(bytes: ByteArray, off: Int, len: Int) {
            md.reset()
            md.update(0xa5.toByte())
            putIntLE(lenBuf, len)
            md.update(lenBuf)
            md.update(bytes, off, len)
            chunkDigests.add(md.digest())
        }

        // Секция 1: Local File Headers + payload
        RandomAccessFile(zipFile, "r").use { raf ->
            val chunk = ByteArray(CHUNK_SIZE)
            var remaining = cdOffset
            while (remaining > 0) {
                val target = minOf(CHUNK_SIZE.toLong(), remaining).toInt()
                var filled = 0
                while (filled < target) {
                    val n = raf.read(chunk, filled, target - filled)
                    if (n <= 0) break
                    filled += n
                }
                hashChunk(chunk, 0, filled)
                remaining -= filled
            }
        }

        // Секция 2: Central Directory
        var off = 0
        while (off < cdBytes.size) {
            val len = minOf(CHUNK_SIZE, cdBytes.size - off)
            hashChunk(cdBytes, off, len)
            off += len
        }

        // Секция 3: EOCD (с исходным cdOffset, указывающим на начало Signing Block)
        off = 0
        while (off < eocdBytes.size) {
            val len = minOf(CHUNK_SIZE, eocdBytes.size - off)
            hashChunk(eocdBytes, off, len)
            off += len
        }

        md.reset()
        md.update(0x5a.toByte())
        putIntLE(lenBuf, chunkDigests.size)
        md.update(lenBuf)
        for (d in chunkDigests) md.update(d)
        return md.digest()
    }

    private fun buildV2Block(digest: ByteArray, id: SigningIdentity): ByteArray {
        val digestEntry = lp(u32le(SIG_ALG_RSA_PKCS1_V15_SHA256) + lp(digest))
        val digestsSeq = lp(digestEntry)
        val certsSeq = lp(lp(id.certDer))
        val additionalAttrs = lp(ByteArray(0))
        val signedData = digestsSeq + certsSeq + additionalAttrs

        val sigBytes = rsaSignSha256(signedData, id.privateKey)
        val sigEntry = lp(u32le(SIG_ALG_RSA_PKCS1_V15_SHA256) + lp(sigBytes))
        val sigsSeq = lp(sigEntry)
        val pubKeyLp = lp(id.spkiDer)

        val signer = lp(signedData) + sigsSeq + pubKeyLp
        return lp(lp(signer))
    }

    private fun buildV3Block(digest: ByteArray, id: SigningIdentity, minSdk: Int): ByteArray {
        val digestEntry = lp(u32le(SIG_ALG_RSA_PKCS1_V15_SHA256) + lp(digest))
        val digestsSeq = lp(digestEntry)
        val certsSeq = lp(lp(id.certDer))
        val sdkBounds = u32le(minSdk) + u32le(Int.MAX_VALUE)
        val additionalAttrs = lp(ByteArray(0))
        val signedData = digestsSeq + certsSeq + sdkBounds + additionalAttrs

        val sigBytes = rsaSignSha256(signedData, id.privateKey)
        val sigEntry = lp(u32le(SIG_ALG_RSA_PKCS1_V15_SHA256) + lp(sigBytes))
        val sigsSeq = lp(sigEntry)
        val pubKeyLp = lp(id.spkiDer)

        val signer = lp(signedData) + sdkBounds + sigsSeq + pubKeyLp
        return lp(lp(signer))
    }

    private fun wrapApkSigningBlock(pairs: List<Pair<Int, ByteArray>>): ByteArray {
        val pairsOut = ByteArrayOutputStream()
        for ((id, value) in pairs) {
            pairsOut.write(u64le((4 + value.size).toLong()))
            pairsOut.write(u32le(id))
            pairsOut.write(value)
        }
        val pairsBytes = pairsOut.toByteArray()
        val sizeField = (pairsBytes.size + 8 + 16).toLong() // pairs + trailing sizeOfBlock + magic
        val out = ByteArrayOutputStream()
        out.write(u64le(sizeField))
        out.write(pairsBytes)
        out.write(u64le(sizeField))
        out.write(APK_SIG_MAGIC)
        return out.toByteArray()
    }

    private fun rsaSignSha256(data: ByteArray, privateKey: PrivateKey): ByteArray {
        val sig = Signature.getInstance("SHA256withRSA")
        sig.initSign(privateKey)
        sig.update(data)
        return sig.sign()
    }

    private fun deflateRaw(data: ByteArray): ByteArray {
        val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
        deflater.setInput(data)
        deflater.finish()
        val out = ByteArrayOutputStream(data.size / 2 + 64)
        val buf = ByteArray(16384)
        while (!deflater.finished()) {
            val n = deflater.deflate(buf)
            if (n > 0) out.write(buf, 0, n)
        }
        deflater.end()
        return out.toByteArray()
    }

    // -------------------- JAR v1 Signature (pure Kotlin DER) --------------------
    private fun wrapManifestLine(line: String): String {
        val bytes = line.toByteArray(Charsets.UTF_8)
        if (bytes.size <= 70) return "$line\r\n"
        val sb = StringBuilder()
        var first = true
        var i = 0
        while (i < line.length) {
            val limit = if (first) 70 else 69
            var chunk = StringBuilder()
            var chunkBytes = 0
            while (i < line.length) {
                val ch = line[i]
                val bLen = ch.toString().toByteArray(Charsets.UTF_8).size
                if (chunkBytes + bLen > limit) break
                chunk.append(ch)
                chunkBytes += bLen
                i++
            }
            if (!first) sb.append(' ')
            sb.append(chunk).append("\r\n")
            first = false
        }
        return sb.toString()
    }

    private fun sha256B64(data: ByteArray): String {
        val d = MessageDigest.getInstance("SHA-256").digest(data)
        return Base64.encodeToString(d, Base64.NO_WRAP)
    }

    private fun buildManifest(entries: List<ZipItem>): ByteArray {
        val sb = StringBuilder()
        sb.append("Manifest-Version: 1.0\r\n")
        sb.append("Created-By: RenPocket Studio\r\n\r\n")
        for (e in entries) {
            sb.append(wrapManifestLine("Name: ${e.name}"))
            sb.append(wrapManifestLine("SHA-256-Digest: ${sha256B64(e.data)}"))
            sb.append("\r\n")
        }
        return sb.toString().toByteArray(Charsets.UTF_8)
    }

    private fun buildSignatureFile(manifestBytes: ByteArray): ByteArray {
        val sb = StringBuilder()
        sb.append("Signature-Version: 1.0\r\n")
        sb.append("Created-By: RenPocket Studio\r\n")
        sb.append(wrapManifestLine("SHA-256-Digest-Manifest: ${sha256B64(manifestBytes)}"))
        sb.append("X-Android-APK-Signed: 2, 3\r\n\r\n")

        val manifestStr = String(manifestBytes, Charsets.UTF_8)
        val sections = manifestStr.split("\r\n\r\n")
        for (sec in sections) {
            if (!sec.startsWith("Name: ")) continue
            // Извлекаем полное имя записи (включая переносы)
            val lines = sec.split("\r\n")
            val nameBuf = StringBuilder(lines[0].removePrefix("Name: "))
            for (li in 1 until lines.size) {
                if (lines[li].startsWith(" ")) nameBuf.append(lines[li].substring(1))
                else break
            }
            val secBytes = (sec + "\r\n\r\n").toByteArray(Charsets.UTF_8)
            sb.append(wrapManifestLine("Name: $nameBuf"))
            sb.append(wrapManifestLine("SHA-256-Digest: ${sha256B64(secBytes)}"))
            sb.append("\r\n")
        }
        return sb.toString().toByteArray(Charsets.UTF_8)
    }

    // OID constants
    private val OID_SHA256 = derOid(byteArrayOf(0x60, 0x86.toByte(), 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01))
    private val OID_RSA_ENC = derOid(byteArrayOf(0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x01, 0x01))
    private val OID_SHA256_RSA = derOid(byteArrayOf(0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x01, 0x0B))
    private val OID_PKCS7_DATA = derOid(byteArrayOf(0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x07, 0x01))
    private val OID_PKCS7_SIGNED_DATA = derOid(byteArrayOf(0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x07, 0x02))
    private val OID_CN = derOid(byteArrayOf(0x55, 0x04, 0x03))
    private val OID_ORG = derOid(byteArrayOf(0x55, 0x04, 0x0A))
    private val DER_NULL = byteArrayOf(0x05, 0x00)

    private fun buildPkcs7DetachedSignature(sfBytes: ByteArray, id: SigningIdentity): ByteArray {
        val digestAlgId = derSeq(OID_SHA256 + DER_NULL)
        val digestAlgorithms = derSet(digestAlgId)
        val encapContentInfo = derSeq(OID_PKCS7_DATA) // detached
        val certificates = derTag(0xA0, id.certDer)

        val issuerDer = id.cert.issuerX500Principal.encoded
        val serialDer = derInt(id.cert.serialNumber)
        val issuerAndSerial = derSeq(issuerDer + serialDer)
        val sigAlgId = derSeq(OID_RSA_ENC + DER_NULL)
        val sigBytes = rsaSignSha256(sfBytes, id.privateKey)

        val signerInfo = derSeq(
            derInt(BigInteger.ONE) +
                issuerAndSerial +
                digestAlgId +
                sigAlgId +
                derOctet(sigBytes)
        )
        val signerInfos = derSet(signerInfo)

        val signedData = derSeq(
            derInt(BigInteger.ONE) +
                digestAlgorithms +
                encapContentInfo +
                certificates +
                signerInfos
        )
        return derSeq(OID_PKCS7_SIGNED_DATA + derTag(0xA0, signedData))
    }

    private fun buildSelfSignedX509Cert(privateKey: PrivateKey, spkiDer: ByteArray): ByteArray {
        val rdnCn = derSet(derSeq(OID_CN + derUtf8("RenPocket Studio")))
        val rdnOrg = derSet(derSeq(OID_ORG + derUtf8("RenPocket")))
        val name = derSeq(rdnOrg + rdnCn)

        val serialBytes = ByteArray(16).also { SecureRandom().nextBytes(it) }
        serialBytes[0] = (serialBytes[0].toInt() and 0x7F).toByte()
        if (serialBytes[0] == 0.toByte()) serialBytes[0] = 1
        val serial = derInt(BigInteger(1, serialBytes))

        val sigAlg = derSeq(OID_SHA256_RSA + DER_NULL)
        val notBefore = derX509Time(Date(System.currentTimeMillis() - 86_400_000L))
        val notAfter = derX509Time(Date(System.currentTimeMillis() + 10_000L * 86_400_000L))
        val validity = derSeq(notBefore + notAfter)

        val version = derTag(0xA0, derInt(BigInteger.valueOf(2)))
        val tbs = derSeq(version + serial + sigAlg + name + validity + name + spkiDer)
        val sigBytes = rsaSignSha256(tbs, privateKey)
        return derSeq(tbs + sigAlg + derBitString(sigBytes))
    }

    // DER helpers
    private fun derLen(len: Int): ByteArray {
        if (len < 0x80) return byteArrayOf(len.toByte())
        val tmp = ByteArrayOutputStream()
        var v = len
        val stack = mutableListOf<Byte>()
        while (v > 0) {
            stack.add((v and 0xFF).toByte())
            v = v ushr 8
        }
        tmp.write(0x80 or stack.size)
        for (i in stack.size - 1 downTo 0) tmp.write(stack[i].toInt() and 0xFF)
        return tmp.toByteArray()
    }

    private fun derTag(tag: Int, content: ByteArray): ByteArray {
        val len = derLen(content.size)
        val out = ByteArray(1 + len.size + content.size)
        out[0] = tag.toByte()
        System.arraycopy(len, 0, out, 1, len.size)
        System.arraycopy(content, 0, out, 1 + len.size, content.size)
        return out
    }

    private fun derSeq(content: ByteArray) = derTag(0x30, content)
    private fun derSet(content: ByteArray) = derTag(0x31, content)
    private fun derOctet(content: ByteArray) = derTag(0x04, content)
    private fun derOid(body: ByteArray) = derTag(0x06, body)
    private fun derUtf8(s: String) = derTag(0x0C, s.toByteArray(Charsets.UTF_8))
    private fun derInt(bi: BigInteger) = derTag(0x02, bi.toByteArray())
    private fun derBitString(bytes: ByteArray) = derTag(0x03, byteArrayOf(0) + bytes)

    private fun derX509Time(date: Date): ByteArray {
        val tz = TimeZone.getTimeZone("UTC")
        val cal = Calendar.getInstance(tz).apply { time = date }
        val year = cal.get(Calendar.YEAR)
        return if (year < 2050) {
            val fmt = SimpleDateFormat("yyMMddHHmmss'Z'", Locale.US).apply { timeZone = tz }
            derTag(0x17, fmt.format(date).toByteArray(Charsets.US_ASCII))
        } else {
            val fmt = SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US).apply { timeZone = tz }
            derTag(0x18, fmt.format(date).toByteArray(Charsets.US_ASCII))
        }
    }

    // Little-endian helpers
    private fun u32le(v: Int): ByteArray = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array()
    private fun u64le(v: Long): ByteArray = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(v).array()
    private fun lp(bytes: ByteArray): ByteArray = u32le(bytes.size) + bytes
    private fun putIntLE(dst: ByteArray, v: Int) {
        dst[0] = (v and 0xFF).toByte()
        dst[1] = ((v ushr 8) and 0xFF).toByte()
        dst[2] = ((v ushr 16) and 0xFF).toByte()
        dst[3] = ((v ushr 24) and 0xFF).toByte()
    }
}
