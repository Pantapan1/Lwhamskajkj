package com.renpocket.studio

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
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
    private var pendingAssetProjectId: String? = null

    private val pickAssetLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        val pid = pendingAssetProjectId ?: return@registerForActivityResult
        if (uri != null) {
            val name = queryDisplayName(uri) ?: "media_${System.currentTimeMillis()}.png"
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.importMedia(pid, uri, name) }
                    .onSuccess { evalJs("window.RP_ON_ASSETS_CHANGED && window.RP_ON_ASSETS_CHANGED()") }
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
    }

    private fun shareExport(file: File, mime: String) {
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
        "rpy" -> "text/plain"
        else -> "application/octet-stream"
    }

    inner class Bridge {
        @JavascriptInterface fun listProjects(): String = projects.listProjectsJson()
        @JavascriptInterface fun createProject(title: String, pkg: String): String = projects.createProject(title, pkg)
        @JavascriptInterface fun deleteProject(id: String) = projects.deleteProject(id)
        @JavascriptInterface fun listScripts(id: String): String = projects.listScriptsJson(id)
        @JavascriptInterface fun readScript(id: String, name: String): String = projects.readScript(id, name)
        @JavascriptInterface fun writeScript(id: String, name: String, content: String) = projects.writeScript(id, name, content)
        @JavascriptInterface fun listAssets(id: String): String = projects.listAssetsJson(id)
        @JavascriptInterface fun deleteAsset(id: String, name: String) = projects.deleteAsset(id, name)
        @JavascriptInterface fun getRuntimesStatus(): String = runtimes.statusJson()
        @JavascriptInterface fun deleteRuntime(id: String) = runtimes.deleteRuntime(id)

        @JavascriptInterface fun pickAsset(id: String) {
            pendingAssetProjectId = id
            runOnUiThread { pickAssetLauncher.launch(arrayOf("image/*", "audio/*")) }
        }
        @JavascriptInterface fun pickExportIcon() {
            runOnUiThread { pickIconLauncher.launch(arrayOf("image/png", "image/jpeg", "image/webp")) }
        }
        @JavascriptInterface fun pickKeystore() {
            runOnUiThread { pickKeystoreLauncher.launch(arrayOf("*/*")) }
        }
        @JavascriptInterface fun importProjectZip() {
            runOnUiThread { importProjLauncher.launch(arrayOf("application/zip", "application/octet-stream")) }
        }

        @JavascriptInterface fun exportProjectZip(id: String) {
            val outDir = File(cacheDir, "exports").apply { mkdirs() }
            val out = File(outDir, "${id}_source.zip")
            lifecycleScope.launch(Dispatchers.IO) {
                runCatching { projects.exportProjectZip(id, out) }
                    .onSuccess { shareExport(out, "application/zip"); notifyDone("Проект сохранён: ${out.name}") }
                    .onFailure { notifyError("Ошибка экспорта проекта", it) }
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
                        ?: throw IllegalStateException("Шаблон Android Runtime не найден. Сначала скачай его во вкладке «Экспорт» или собери через GitHub Actions.")
                    ApkPacker.packAndSign(this@MainActivity, projects.getProjectDir(pid), template, cfg, outApk) { pct, msg ->
                        notifyProgress("Сборка APK", pct, msg)
                    }
                }.onSuccess { shareExport(outApk, "application/vnd.android.package-archive"); notifyDone("APK собран и подписан: ${outApk.name}") }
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
                    .onSuccess { shareExport(outZip, "application/zip"); notifyDone("Web/PWA архив готов: ${outZip.name}") }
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
                    .onSuccess { shareExport(outZip, "application/zip"); notifyDone("Windows пакет готов: ${outZip.name}") }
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
                    .onSuccess { shareExport(outZip, "application/zip"); notifyDone("macOS .app архив готов: ${outZip.name}") }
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
