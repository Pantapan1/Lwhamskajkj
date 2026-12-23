package com.renpocket.studio

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * Exports Web/PWA bundles (works offline & on iPhone Safari Home Screen),
 * portable Windows launcher ZIPs, macOS .app archives, and triggers GitHub Actions
 * cloud builds for signed iOS (.ipa), macOS (.dmg), and native Windows (.exe).
 */
object DesktopExporter {

    private fun copyEngineAssets(context: Context, zos: ZipOutputStream, prefix: String) {
        listOf("parser.js", "player.html", "player.css", "player.js").forEach { name ->
            zos.putNextEntry(ZipEntry("$prefix$name"))
            context.assets.open("studio/$name").use { it.copyTo(zos) }
            zos.closeEntry()
        }
    }

    private fun buildGameDataJson(projectDir: File, config: JSONObject): ByteArray {
        val entry = config.optString("entryScript", "demo_script.rpy")
        val scriptFile = File(projectDir, entry).takeIf { it.exists() }
            ?: projectDir.listFiles()?.firstOrNull { it.extension == "rpy" }
            ?: throw IllegalStateException("Скрипт не найден")
        return JSONObject().apply {
            put("projectId", config.optString("packageId", "com.renpocket.web"))
            put("title", config.optString("title", "RenPocket Game"))
            put("entryScript", scriptFile.name)
            put("script", scriptFile.readText(Charsets.UTF_8))
            put("assetBase", "")
            put("startLabel", "start")
        }.toString(2).toByteArray(Charsets.UTF_8)
    }

    private fun writeProjectFiles(projectDir: File, zos: ZipOutputStream, prefix: String) {
        projectDir.listFiles()?.filter { it.isFile && it.name != "project.json" }?.forEach { f ->
            zos.putNextEntry(ZipEntry("$prefix${f.name}"))
            f.inputStream().use { it.copyTo(zos) }
            zos.closeEntry()
        }
    }

    fun exportWebPwaZip(context: Context, projectDir: File, config: JSONObject, outZip: File) {
        val title = config.optString("title", "RenPocket Game")
        val manifest = JSONObject().apply {
            put("name", title)
            put("short_name", title.take(12))
            put("start_url", "player.html")
            put("display", "standalone")
            put("background_color", "#0B0D14")
            put("theme_color", "#0B0D14")
        }.toString(2)
        val redirectHtml = "<!doctype html><meta charset='utf-8'><meta http-equiv='refresh' content='0;url=player.html'><title>$title</title>"
        val swJs = "self.addEventListener('install',e=>e.waitUntil(caches.open('rp-v1').then(c=>c.addAll(['./','player.html','player.css','player.js','parser.js','game_data.json']))));self.addEventListener('fetch',e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))));"

        ZipOutputStream(FileOutputStream(outZip)).use { zos ->
            copyEngineAssets(context, zos, "")
            zos.putNextEntry(ZipEntry("index.html")); zos.write(redirectHtml.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            zos.putNextEntry(ZipEntry("manifest.json")); zos.write(manifest.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            zos.putNextEntry(ZipEntry("sw.js")); zos.write(swJs.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            zos.putNextEntry(ZipEntry("game_data.json")); zos.write(buildGameDataJson(projectDir, config)); zos.closeEntry()
            writeProjectFiles(projectDir, zos, "")
        }
    }

    fun exportWindowsZip(context: Context, projectDir: File, config: JSONObject, runtimeZip: File?, outZip: File) {
        val bat = """
            @echo off
            setlocal
            if exist "%~dp0RenPocketPlayer.exe" (
              start "" "%~dp0RenPocketPlayer.exe"
              exit /b
            )
            where msedge >nul 2>nul && (start "" msedge --app="file:///%~dp0game\player.html" & exit /b)
            where chrome >nul 2>nul && (start "" chrome --app="file:///%~dp0game\player.html" & exit /b)
            start "" "%~dp0game\player.html"
        """.trimIndent() + "\r\n"

        ZipOutputStream(FileOutputStream(outZip)).use { zos ->
            if (runtimeZip != null && runtimeZip.exists()) {
                ZipInputStream(runtimeZip.inputStream()).use { zis ->
                    var e = zis.nextEntry
                    while (e != null) {
                        if (!e.isDirectory) {
                            zos.putNextEntry(ZipEntry(File(e.name).name))
                            zis.copyTo(zos)
                            zos.closeEntry()
                        }
                        e = zis.nextEntry
                    }
                }
            }
            zos.putNextEntry(ZipEntry("Play_Windows.bat")); zos.write(bat.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            copyEngineAssets(context, zos, "game/")
            zos.putNextEntry(ZipEntry("game/game_data.json")); zos.write(buildGameDataJson(projectDir, config)); zos.closeEntry()
            writeProjectFiles(projectDir, zos, "game/")
        }
    }

    fun exportMacAppZip(context: Context, projectDir: File, config: JSONObject, outZip: File) {
        val title = config.optString("title", "RenPocket Game").replace(Regex("[^a-zA-Z0-9 _-]"), "Game")
        val appRoot = "$title.app/Contents"
        val plist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0"><dict>
              <key>CFBundleName</key><string>$title</string>
              <key>CFBundleExecutable</key><string>launcher</string>
              <key>CFBundleIdentifier</key><string>${config.optString("packageId", "com.renpocket.game")}</string>
              <key>CFBundleVersion</key><string>${config.optString("version", "1.0.0")}</string>
            </dict></plist>
        """.trimIndent()
        val launcher = "#!/bin/bash\nDIR=\"$(cd \"$(dirname \"$0\")/../Resources/game\" && pwd)\"\nopen \"\$DIR/player.html\"\n"

        ZipOutputStream(FileOutputStream(outZip)).use { zos ->
            zos.putNextEntry(ZipEntry("$appRoot/Info.plist")); zos.write(plist.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            zos.putNextEntry(ZipEntry("$appRoot/MacOS/launcher")); zos.write(launcher.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            copyEngineAssets(context, zos, "$appRoot/Resources/game/")
            zos.putNextEntry(ZipEntry("$appRoot/Resources/game/game_data.json")); zos.write(buildGameDataJson(projectDir, config)); zos.closeEntry()
            writeProjectFiles(projectDir, zos, "$appRoot/Resources/game/")
        }
    }

    fun triggerCloudWorkflow(repo: String, token: String, target: String, config: JSONObject): String {
        val cleanRepo = repo.trim().trim('/')
        val url = URL("https://api.github.com/repos/$cleanRepo/actions/workflows/cloud-export.yml/dispatches")
        val body = JSONObject().apply {
            put("ref", "main")
            put("inputs", JSONObject().apply {
                put("target", target)
                put("game_title", config.optString("title", "RenPocket Game"))
                put("package_id", config.optString("packageId", "com.renpocket.game"))
            })
        }.toString()
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Content-Type", "application/json")
        }
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        conn.disconnect()
        if (code in 200..299) {
            return "Сборка ($target) запущена в GitHub Actions! Проверь вкладку Actions в $cleanRepo."
        }
        throw IllegalStateException("GitHub API вернул HTTP $code. Проверь имя репозитория, ветку main, токен (workflow) и наличие .github/workflows/cloud-export.yml.")
    }
}
