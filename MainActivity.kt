package com.renpocket.studio

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import androidx.activity.OnBackPressedCallback
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var projects: ProjectManager
    private lateinit var runtimes: RuntimeManager
    private var pendingMediaProjectId: String? = null

    private val pickMediaLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        val pid = pendingMediaProjectId ?: return@registerForActivityResult
        if (uri != null) {
            val name = queryDisplayName(uri) ?: "media_${System.currentTimeMillis()}"
            val mime = contentResolver.getType(uri)
            val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "png"
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.importMedia(pid, uri, name, ext) }
                    .onSuccess { savedName ->
                        val pretty = name.substringBeforeLast('.').ifBlank { savedName.substringBeforeLast('.') }
                        evalJs("window.RP_ON_MEDIA_ADDED && window.RP_ON_MEDIA_ADDED(${JSONObject.quote(savedName)}, ${JSONObject.quote(pretty)})")
                    }
                    .onFailure { err -> notifyError("Ошибка импорта файла", err) }
            }
        }
    }

    private val pickIconLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            val name = queryDisplayName(uri) ?: "icon.png"
            val dst = File(cacheDir, "custom_icon.png")
            contentResolver.openInputStream(uri)?.use { inp -> FileOutputStream(dst).use { inp.copyTo(it) } }
            evalJs("window.RP_ON_ICON_PICKED(${JSONObject.quote(dst.absolutePath)}, ${JSONObject.quote(name)})")
        }
    }

    private val pickKeystoreLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            val name = queryDisplayName(uri) ?: "keystore.p12"
            val dst = File(cacheDir, "user_export.p12")
            contentResolver.openInputStream(uri)?.use { inp -> FileOutputStream(dst).use { inp.copyTo(it) } }
            evalJs("window.RP_ON_KEYSTORE_PICKED(${JSONObject.quote(dst.absolutePath)}, ${JSONObject.quote(name)})")
        }
    }

    private val pickBackupTreeLauncher = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? ->
        if (uri != null) {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            runCatching { contentResolver.takePersistableUriPermission(uri, flags) }
            projects.saveBackupTreeUri(uri)
            evalJs("window.RP_ON_BACKUP_UPDATED && window.RP_ON_BACKUP_UPDATED()")
        }
    }

    private val importProjLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.importProjectZip(uri) }
                    .onSuccess { evalJs("window.RP_ON_PROJECTS_CHANGED && window.RP_ON_PROJECTS_CHANGED()") }
                    .onFailure { err -> notifyError("Ошибка импорта ZIP", err) }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        projects = ProjectManager(this)
        runtimes = RuntimeManager(this)

        webView = WebView(this)
        setContentView(webView)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        webView.addJavascriptInterface(Bridge(), "RenPocketBridge")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val url = request?.url ?: return null
                return when (url.host) {
                    "appassets.renpocket.local" -> {
                        val rel = url.path?.trimStart('/')?.ifBlank { "index.html" } ?: "index.html"
                        runCatching {
                            WebResourceResponse(guessMime(rel), "UTF-8", assets.open("studio/$rel"))
                        }.getOrNull()
                    }
                    "project.renpocket.local" -> {
                        val segs = url.pathSegments
                        if (segs.size >= 2) {
                            val pid = segs[0]
                            val fname = Uri.decode(segs.subList(1, segs.size).joinToString("/"))
                            val f = File(projects.getProjectDir(pid), File(fname).name)
                            if (f.exists()) {
                                return WebResourceResponse(guessMime(f.name), "UTF-8", FileInputStream(f))
                            }
                        }
                        null
                    }
                    else -> super.shouldInterceptRequest(view, request)
                }
            }
        }
        webView.loadUrl("https://appassets.renpocket.local/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.RP_HANDLE_BACK ? window.RP_HANDLE_BACK() : false") { res ->
                    if (res != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    private fun shareFile(file: File, mime: String) {
        runOnUiThread {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(intent, "Сохранить / отправить ${file.name}"))
        }
    }

    private fun evalJs(js: String) {
        runOnUiThread { webView.evaluateJavascript(js, null) }
    }

    private fun notifyProgress(title: String, pct: Int, msg: String) {
        evalJs("window.RP_ON_PROGRESS(${JSONObject.quote(title)}, $pct, ${JSONObject.quote(msg)})")
    }

    private fun notifyDone(msg: String) {
        evalJs("window.RP_ON_DONE(${JSONObject.quote(msg)})")
    }

    private fun notifyError(prefix: String, t: Throwable) {
        val text = "$prefix:\n${t.message ?: t.javaClass.simpleName}\n${t.stackTraceToString().take(800)}"
        evalJs("window.RP_ON_ERROR(${JSONObject.quote(text)})")
    }

    private fun queryDisplayName(uri: Uri): String? {
        contentResolver.query(uri, null, null, null, null)?.use { c ->
            val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && c.moveToFirst()) return c.getString(idx)
        }
        return null
    }

    private fun guessMime(path: String): String = when (path.substringAfterLast('.').lowercase()) {
        "html" -> "text/html"
        "js" -> "application/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "svg" -> "image/svg+xml"
        "mp3" -> "audio/mpeg"
        "ogg" -> "audio/ogg"
        "wav" -> "audio/wav"
        "mp4" -> "video/mp4"
        "webm" -> "video/webm"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "woff2" -> "font/woff2"
        else -> "application/octet-stream"
    }

    inner class Bridge {
        @JavascriptInterface fun listProjects(): String = projects.listProjectsJson()
        @JavascriptInterface fun createProject(title: String, pkg: String, res: String, lang: String): String = projects.createProject(title, pkg, res, lang)
        @JavascriptInterface fun deleteProject(id: String) = projects.deleteProject(id)
        @JavascriptInterface fun readProjectJson(id: String): String = projects.readProjectJson(id)
        @JavascriptInterface fun writeProjectJson(id: String, json: String) = projects.writeProjectJson(id, json)
        @JavascriptInterface fun listMediaFiles(id: String): String = projects.listMediaFilesJson(id)
        @JavascriptInterface fun deleteMediaFile(id: String, name: String) = projects.deleteMediaFile(id, name)
        @JavascriptInterface fun getBackupStatus(): String = projects.getBackupStatusJson()
        @JavascriptInterface fun getRuntimesStatus(): String = runtimes.statusJson()
        @JavascriptInterface fun deleteRuntime(id: String) = runtimes.deleteRuntime(id)

        @JavascriptInterface fun setOrientation(mode: String) {
            runOnUiThread {
                requestedOrientation = when (mode.lowercase()) {
                    "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                    "sensor", "auto" -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
                    else -> ActivityInfo.SCREEN_ORIENTATION_FULL_USER
                }
            }
        }

        @JavascriptInterface fun getOrientation(): String {
            return if (resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait"
        }

        @JavascriptInterface fun pickMedia(id: String, category: String) {
            pendingMediaProjectId = id
            val mime = when {
                category.startsWith("audio") -> arrayOf("audio/*")
                category.startsWith("video") -> arrayOf("video/*")
                category.startsWith("image") || category == "sprite" || category == "spritesheet" -> arrayOf("image/*")
                else -> arrayOf("*/*")
            }
            runOnUiThread { pickMediaLauncher.launch(mime) }
        }

        @JavascriptInterface fun pickExportIcon() {
            runOnUiThread { pickIconLauncher.launch(arrayOf("image/png", "image/jpeg", "image/webp")) }
        }

        @JavascriptInterface fun pickKeystore() {
            runOnUiThread { pickKeystoreLauncher.launch(arrayOf("*/*")) }
        }

        @JavascriptInterface fun pickBackupFolder() {
            runOnUiThread { pickBackupTreeLauncher.launch(null) }
        }

        @JavascriptInterface fun backupNow(id: String) {
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.backupProjectNow(id) }
                    .onSuccess { evalJs("window.RP_ON_BACKUP_UPDATED && window.RP_ON_BACKUP_UPDATED()") }
                    .onFailure { notifyError("Ошибка резервного копирования", it) }
            }
        }

        @JavascriptInterface fun importProjectZip() {
            runOnUiThread { importProjLauncher.launch(arrayOf("application/zip", "application/octet-stream")) }
        }

        @JavascriptInterface fun exportProjectZip(id: String) {
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val out = File(outDir, "${id}_source.zip")
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.exportProjectZip(id, out) }
                    .onSuccess { shareFile(out, "application/zip"); notifyDone("Проект сохранён: ${out.name}") }
                    .onFailure { notifyError("Ошибка экспорта проекта", it) }
            }
        }

        @JavascriptInterface fun shareTextFile(filename: String, content: String, mime: String) {
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val out = File(outDir, File(filename).name)
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { out.writeText(content, Charsets.UTF_8) }
                    .onSuccess { shareFile(out, mime); notifyDone("Файл готов: ${out.name}") }
                    .onFailure { notifyError("Ошибка сохранения файла", it) }
            }
        }

        @JavascriptInterface fun downloadRuntime(id: String) {
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching {
                    runtimes.downloadRuntime(id, null) { pct, msg -> notifyProgress("Загрузка $id", pct, msg) }
                }.onSuccess { notifyDone("Модуль $id успешно скачан") }
                 .onFailure { notifyError("Загрузка рантайма", it) }
            }
        }

        @JavascriptInterface fun exportApk(cfgJson: String) {
            val cfg = JSONObject(cfgJson)
            val pid = cfg.getString("projectId")
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val safeName = cfg.optString("title", "game").replace(Regex("[^a-zA-Z0-9_-]"), "_").ifBlank { "game" }
            val outApk = File(outDir, "${safeName}_release.apk")
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching {
                    val template = runtimes.getAndroidTemplateOrExtract()
                        ?: throw IllegalStateException("Шаблон Android Runtime не найден.")
                    ApkPacker.packAndSign(this@MainActivity, projects.getProjectDir(pid), template, cfg, outApk) { pct, msg ->
                        notifyProgress("Сборка APK", pct, msg)
                    }
                }.onSuccess { shareFile(outApk, "application/vnd.android.package-archive"); notifyDone("APK собран и подписан: ${outApk.name}") }
                 .onFailure { notifyError("Ошибка сборки APK", it) }
            }
        }

        @JavascriptInterface fun exportWebZip(cfgJson: String) {
            val cfg = JSONObject(cfgJson)
            val pid = cfg.getString("projectId")
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val outZip = File(outDir, "${pid}_web_pwa.zip")
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { DesktopExporter.exportWebPwaZip(this@MainActivity, projects.getProjectDir(pid), cfg, outZip) }
                    .onSuccess { shareFile(outZip, "application/zip"); notifyDone("Web/PWA архив готов: ${outZip.name}") }
                    .onFailure { notifyError("Ошибка экспорта Web", it) }
            }
        }

        @JavascriptInterface fun exportWindowsZip(cfgJson: String) {
            val cfg = JSONObject(cfgJson)
            val pid = cfg.getString("projectId")
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val outZip = File(outDir, "${pid}_windows.zip")
            val winRt = runtimes.runtimeFile("windows").takeIf { it.exists() }
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { DesktopExporter.exportWindowsZip(this@MainActivity, projects.getProjectDir(pid), cfg, winRt, outZip) }
                    .onSuccess { shareFile(outZip, "application/zip"); notifyDone("Windows пакет готов: ${outZip.name}") }
                    .onFailure { notifyError("Ошибка экспорта Windows", it) }
            }
        }

        @JavascriptInterface fun exportMacAppZip(cfgJson: String) {
            val cfg = JSONObject(cfgJson)
            val pid = cfg.getString("projectId")
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val outZip = File(outDir, "${pid}_macos_app.zip")
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { DesktopExporter.exportMacAppZip(this@MainActivity, projects.getProjectDir(pid), cfg, outZip) }
                    .onSuccess { shareFile(outZip, "application/zip"); notifyDone("macOS .app архив готов: ${outZip.name}") }
                    .onFailure { notifyError("Ошибка экспорта macOS", it) }
            }
        }

        @JavascriptInterface fun triggerCloudBuild(repo: String, token: String, target: String, cfgJson: String) {
            val cfg = JSONObject(cfgJson)
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { DesktopExporter.triggerCloudWorkflow(repo, token, target, cfg) }
                    .onSuccess { msg -> notifyDone(msg) }
                    .onFailure { notifyError("Облачная сборка GitHub Actions", it) }
            }
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
