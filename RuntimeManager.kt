package com.renpocket.studio

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Manages lightweight prebuilt export runtime templates (Android APK player, Windows launcher, macOS wrapper)
 * instead of multi-GB SDK compilers on mobile.
 */
class RuntimeManager(private val context: Context) {
    private val cacheDir = File(context.filesDir, "runtimes").apply { mkdirs() }

    private val defaultUrls = mapOf(
        "android" to "https://github.com/OWNER/REPO/releases/latest/download/runtime-android-template.apk",
        "windows" to "https://github.com/OWNER/REPO/releases/latest/download/runtime-windows.zip",
        "macos" to "https://github.com/OWNER/REPO/releases/latest/download/runtime-macos-app.zip"
    )

    fun runtimeFile(id: String): File {
        val ext = if (id == "android") "apk" else "zip"
        return File(cacheDir, "runtime_$id.$ext")
    }

    fun hasBundledAndroidTemplate(): Boolean {
        return runCatching {
            context.assets.list("runtimes")?.contains("runtime-android-template.apk") == true
        }.getOrDefault(false)
    }

    fun getAndroidTemplateOrExtract(): File? {
        val downloaded = runtimeFile("android")
        if (downloaded.exists() && downloaded.length() > 10240) return downloaded
        if (hasBundledAndroidTemplate()) {
            val out = File(cacheDir, "runtime_android_bundled.apk")
            if (!out.exists() || out.length() < 10240) {
                context.assets.open("runtimes/runtime-android-template.apk").use { inp ->
                    FileOutputStream(out).use { o -> inp.copyTo(o) }
                }
            }
            return out
        }
        return null
    }

    fun statusJson(): String {
        val arr = JSONArray()
        listOf("android", "windows", "macos").forEach { id ->
            val f = runtimeFile(id)
            val bundled = id == "android" && hasBundledAndroidTemplate()
            val exists = f.exists() && f.length() > 1024
            arr.put(JSONObject().apply {
                put("id", id)
                put("downloaded", exists)
                put("bundled", bundled && !exists)
                put("sizeText", when {
                    exists -> "${f.length() / 1024} КБ"
                    bundled -> "встроен в APK"
                    else -> "не скачан"
                })
            })
        }
        return arr.toString()
    }

    fun deleteRuntime(id: String) {
        runtimeFile(id).delete()
    }

    fun downloadRuntime(id: String, customUrl: String?, onProgress: (Int, String) -> Unit) {
        val urlStr = (customUrl?.takeIf { it.isNotBlank() } ?: defaultUrls[id])
            ?: throw IllegalArgumentException("Неизвестный рантайм: $id")
        if (urlStr.contains("OWNER/REPO")) {
            throw IllegalStateException("Укажи URL своего GitHub Release (или встроенный шаблон Android уже готов к сборке офлайн!).")
        }
        var conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 15000
            readTimeout = 30000
        }
        var code = conn.responseCode
        if (code in 300..399) {
            val next = conn.getHeaderField("Location")
            conn.disconnect()
            conn = (URL(next).openConnection() as HttpURLConnection).apply { instanceFollowRedirects = true }
            code = conn.responseCode
        }
        if (code !in 200..299) throw IllegalStateException("HTTP $code при загрузке $urlStr")
        val total = conn.contentLengthLong.coerceAtLeast(1L)
        val tmp = File(cacheDir, "tmp_$id.part")
        conn.inputStream.use { inp ->
            FileOutputStream(tmp).use { out ->
                val buf = ByteArray(16384)
                var read = inp.read(buf)
                var got = 0L
                while (read != -1) {
                    out.write(buf, 0, read)
                    got += read
                    val pct = ((got * 100) / total).toInt().coerceIn(1, 99)
                    onProgress(pct, "${got / 1024} КБ / ${total / 1024} КБ")
                    read = inp.read(buf)
                }
            }
        }
        val dst = runtimeFile(id)
        if (dst.exists()) dst.delete()
        tmp.renameTo(dst)
        onProgress(100, "Модуль $id готов (${dst.length() / 1024} КБ)")
    }
}
