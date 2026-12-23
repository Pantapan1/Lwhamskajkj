package com.renpocket.studio

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.android.apksig.ApkSigner
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.OutputStream
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.X509Certificate
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * Local on-device APK builder & v1/v2/v3 signer:
 * 1. Opens base runtime template APK (bundled or downloaded)
 * 2. Strips previous META-INF signatures
 * 3. Patches binary AndroidManifest.xml (title & packageId) via AxmlPatcher
 * 4. Injects game script, project manifest & all local media into assets/game/
 * 5. Keeps resources.arsc uncompressed and 4-byte aligned (and .so 4096-byte aligned)
 * 6. Signs output APK using Google's apksig (v1 + v2 + v3) and PKCS#12 keystore
 */
object ApkPacker {

    private class CountingOutputStream(private val delegate: OutputStream) : OutputStream() {
        var count: Long = 0L
        override fun write(b: Int) { delegate.write(b); count++ }
        override fun write(b: ByteArray, off: Int, len: Int) { delegate.write(b, off, len); count += len }
        override fun flush() { delegate.flush() }
        override fun close() { delegate.close() }
    }

    fun packAndSign(
        context: Context,
        projectDir: File,
        templateApk: File,
        config: JSONObject,
        outputApk: File,
        onProgress: (Int, String) -> Unit
    ) {
        val title = config.optString("title", "RenPocket Game").ifBlank { "RenPocket Game" }
        val packageId = config.optString("packageId", "com.renpocket.game").ifBlank { "com.renpocket.game" }
        val entryScript = config.optString("entryScript", "demo_script.rpy")
        val iconPath = config.optString("iconPath", "")
        val keystorePath = config.optString("keystorePath", "")

        onProgress(18, "Подготовка временных файлов…")
        val unsignedAligned = File(context.cacheDir, "tmp_unsigned_aligned.apk")
        if (unsignedAligned.exists()) unsignedAligned.delete()

        val scriptFile = File(projectDir, entryScript).takeIf { it.exists() }
            ?: projectDir.listFiles()?.firstOrNull { it.extension == "rpy" }
            ?: throw IllegalStateException("В проекте не найден файл сценария (.rpy)")

        val gameDataJson = JSONObject().apply {
            put("projectId", packageId)
            put("title", title)
            put("entryScript", scriptFile.name)
            put("script", scriptFile.readText(Charsets.UTF_8))
            put("assetBase", "")
            put("startLabel", "start")
        }.toString()

        val customIconBytes: ByteArray? = if (iconPath.isNotBlank() && File(iconPath).exists()) {
            File(iconPath).readBytes()
        } else {
            File(projectDir, "app_icon.png").takeIf { it.exists() }?.readBytes()
        }

        val replacements = mapOf(
            "__RP_APP_NAME__" to title,
            "com.renpocket.game.template" to packageId
        )

        onProgress(35, "Упаковка шаблона и правка AndroidManifest.xml…")
        val rawFos = CountingOutputStream(FileOutputStream(unsignedAligned))
        ZipOutputStream(rawFos).use { zos ->
            val written = HashSet<String>()
            ZipInputStream(FileInputStream(templateApk)).use { zis ->
                var entry = zis.nextEntry
                while (entry != null) {
                    val name = entry.name
                    if (!entry.isDirectory && !shouldStripSignature(name)) {
                        var data = zis.readBytes()
                        if (name == "AndroidManifest.xml") {
                            data = AxmlPatcher.patchManifest(data, replacements)
                        } else if (customIconBytes != null && name.contains("ic_launcher") && name.endsWith(".png")) {
                            data = resizePngLike(customIconBytes, data)
                        }
                        if (written.add(name)) {
                            val needsStore = name == "resources.arsc" || name.endsWith(".so") || name.endsWith(".png")
                            val align = if (name.endsWith(".so")) 4096 else 4
                            writeZipEntry(zos, rawFos, name, data, stored = needsStore, alignBytes = if (needsStore) align else 0)
                        }
                    }
                    entry = zis.nextEntry
                }
            }

            onProgress(60, "Внедрение скрипта и медиа в assets/game/…")
            writeZipEntry(zos, rawFos, "assets/game/game_data.json", gameDataJson.toByteArray(Charsets.UTF_8), stored = false, alignBytes = 0)
            projectDir.listFiles()?.forEach { f ->
                if (f.isFile && f.name != "project.json") {
                    val path = "assets/game/${f.name}"
                    if (written.add(path)) {
                        val isMedia = f.extension.lowercase() in setOf("png", "jpg", "jpeg", "webp", "mp3", "ogg", "wav")
                        writeZipEntry(zos, rawFos, path, f.readBytes(), stored = isMedia, alignBytes = if (isMedia) 4 else 0)
                    }
                }
            }
            zos.flush()
        }

        onProgress(82, "Подпись APK (схемы v1, v2, v3)…")
        val (privateKey, certs) = loadSigningCredentials(context, keystorePath)
        val signerConfig = ApkSigner.SignerConfig.Builder("renpocket", privateKey, certs).build()
        if (outputApk.exists()) outputApk.delete()
        ApkSigner.Builder(listOf(signerConfig))
            .setInputApk(unsignedAligned)
            .setOutputApk(outputApk)
            .setMinSdkVersion(24)
            .setV1SigningEnabled(true)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .build()
            .sign()

        unsignedAligned.delete()
        onProgress(100, "APK готов: ${outputApk.name} (${outputApk.length() / 1024} КБ)")
    }

    private fun shouldStripSignature(name: String): Boolean {
        val up = name.uppercase()
        return up.startsWith("META-INF/") && (up.endsWith(".SF") || up.endsWith(".RSA") || up.endsWith(".DSA") || up.endsWith(".EC") || up == "META-INF/MANIFEST.MF")
    }

    private fun writeZipEntry(
        zos: ZipOutputStream,
        rawCounter: CountingOutputStream,
        name: String,
        data: ByteArray,
        stored: Boolean,
        alignBytes: Int
    ) {
        val entry = ZipEntry(name)
        if (stored) {
            entry.method = ZipEntry.STORED
            entry.size = data.size.toLong()
            entry.compressedSize = data.size.toLong()
            val crc = CRC32().apply { update(data) }
            entry.crc = crc.value
            if (alignBytes > 0) {
                zos.flush()
                val headerSize = 30L + name.toByteArray(Charsets.UTF_8).size
                val rem = ((rawCounter.count + headerSize) % alignBytes).toInt()
                val pad = if (rem == 0) 0 else (alignBytes - rem)
                if (pad > 0) entry.extra = ByteArray(pad)
            }
        }
        zos.putNextEntry(entry)
        zos.write(data)
        zos.closeEntry()
    }

    private fun resizePngLike(sourceIconBytes: ByteArray, existingPngBytes: ByteArray): ByteArray {
        val targetInfo = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(existingPngBytes, 0, existingPngBytes.size, targetInfo)
        val tw = targetInfo.outWidth.coerceAtLeast(48)
        val th = targetInfo.outHeight.coerceAtLeast(48)
        val src = BitmapFactory.decodeByteArray(sourceIconBytes, 0, sourceIconBytes.size) ?: return existingPngBytes
        val scaled = Bitmap.createScaledBitmap(src, tw, th, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.PNG, 100, out)
        return out.toByteArray()
    }

    private fun loadSigningCredentials(context: Context, keystorePath: String): Pair<PrivateKey, List<X509Certificate>> {
        val ks = KeyStore.getInstance("PKCS12")
        val pass = "renpocket".toCharArray()
        if (keystorePath.isNotBlank() && File(keystorePath).exists()) {
            FileInputStream(keystorePath).use { ks.load(it, pass) }
        } else {
            context.assets.open("default_export.p12").use { ks.load(it, pass) }
        }
        val alias = ks.aliases().nextElement()
        val key = ks.getKey(alias, pass) as PrivateKey
        val chain = ks.getCertificateChain(alias).filterIsInstance<X509Certificate>()
        return key to chain
    }
}
