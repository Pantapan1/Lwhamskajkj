package com.renpocket.studio

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

class ProjectManager(private val context: Context) {
    val rootDir: File = File(context.filesDir, "projects").apply { mkdirs() }
    private val prefs = context.getSharedPreferences("renpocket_v2_prefs", Context.MODE_PRIVATE)

    init {
        if (rootDir.listFiles().isNullOrEmpty()) seedDemoProject()
    }

    private fun seedDemoProject() {
        val dir = File(rootDir, "demo_sunset").apply { mkdirs() }
        val files = listOf(
            "demo_project.json",
            "demo_bg_room.png",
            "demo_bg_rooftop.png",
            "demo_char_rin_happy.png",
            "demo_char_rin_think.png",
            "app_icon.png",
            "ui_dialogue_box.png",
            "ui_dialogue_nvl.png",
            "ui_choice_box.png",
            "ui_choice_box_active.png",
            "ui_slider_bar.png",
            "ui_slider_thumb.png"
        )
        files.forEach { name ->
            runCatching {
                val outName = if (name == "demo_project.json") "project.json" else name
                context.assets.open("demo/$name").use { inp ->
                    FileOutputStream(File(dir, outName)).use { out -> inp.copyTo(out) }
                }
            }
        }
    }

    fun getProjectDir(id: String): File {
        val safe = id.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return File(rootDir, safe)
    }

    fun listProjectsJson(): String {
        val arr = JSONArray()
        rootDir.listFiles()?.sortedBy { it.name }?.forEach { dir ->
            val pf = File(dir, "project.json")
            if (dir.isDirectory && pf.exists()) {
                runCatching {
                    val root = JSONObject(pf.readText(Charsets.UTF_8))
                    val meta = root.optJSONObject("meta") ?: root
                    arr.put(JSONObject().apply {
                        put("id", meta.optString("id", dir.name))
                        put("title", meta.optString("title", dir.name))
                        put("cover", meta.optString("cover", ""))
                        put("resolution", meta.optString("resolution", "1920x1080"))
                        put("language", meta.optString("language", "ru"))
                    })
                }
            }
        }
        return arr.toString()
    }

    fun createProject(title: String, pkg: String, res: String, lang: String): String {
        val id = "proj_${System.currentTimeMillis()}"
        val dir = getProjectDir(id).apply { mkdirs() }
        val baseJson = runCatching {
            context.assets.open("demo/demo_project.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrElse { "{}" }
        val obj = JSONObject(baseJson)
        val parts = res.split("x")
        val w = parts.getOrNull(0)?.toIntOrNull() ?: 1920
        val h = parts.getOrNull(1)?.toIntOrNull() ?: 1080
        val meta = obj.optJSONObject("meta") ?: JSONObject()
        meta.put("id", id)
        meta.put("title", title)
        meta.put("packageId", pkg.ifBlank { "com.renpocket.game" })
        meta.put("resolution", res)
        meta.put("width", w)
        meta.put("height", h)
        meta.put("orientation", if (h > w) "portrait" else "landscape")
        meta.put("language", lang)
        obj.put("meta", meta)
        File(dir, "project.json").writeText(obj.toString(2), Charsets.UTF_8)
        listOf("ui_dialogue_box.png", "ui_dialogue_nvl.png", "ui_choice_box.png", "ui_choice_box_active.png", "ui_slider_bar.png", "ui_slider_thumb.png", "demo_bg_room.png", "demo_bg_rooftop.png", "demo_char_rin_happy.png", "demo_char_rin_think.png", "app_icon.png").forEach { n ->
            runCatching { context.assets.open("demo/$n").use { inp -> FileOutputStream(File(dir, n)).use { inp.copyTo(it) } } }
        }
        return id
    }

    fun deleteProject(id: String) {
        getProjectDir(id).deleteRecursively()
    }

    fun readProjectJson(id: String): String {
        val f = File(getProjectDir(id), "project.json")
        return if (f.exists()) f.readText(Charsets.UTF_8) else "{}"
    }

    fun writeProjectJson(id: String, json: String) {
        val dir = getProjectDir(id).apply { mkdirs() }
        File(dir, "project.json").writeText(json, Charsets.UTF_8)
    }

    fun listMediaFilesJson(id: String): String {
        val arr = JSONArray()
        getProjectDir(id).listFiles()?.filter { it.isFile && it.name != "project.json" }?.sortedBy { it.name }?.forEach {
            arr.put(JSONObject().put("name", it.name).put("size", it.length()))
        }
        return arr.toString()
    }

    fun deleteMediaFile(id: String, name: String) {
        File(getProjectDir(id), File(name).name).delete()
    }

    fun importMedia(projectId: String, uri: Uri, displayName: String, fallbackExt: String = "bin"): String {
        val dir = getProjectDir(projectId).apply { mkdirs() }
        val dotIdx = displayName.lastIndexOf('.')
        val rawBase = if (dotIdx > 0) displayName.substring(0, dotIdx) else displayName
        val rawExt = if (dotIdx > 0 && dotIdx < displayName.length - 1) displayName.substring(dotIdx + 1) else fallbackExt
        val cleanExt = rawExt.replace(Regex("[^a-zA-Z0-9]"), "").lowercase().ifBlank { fallbackExt }
        val cleanBase = rawBase.replace(Regex("[^a-zA-Z0-9_-]"), "_").trim('_')
        val basePart = if (cleanBase.length >= 2) cleanBase else "asset_${System.currentTimeMillis().toString().takeLast(6)}"
        var safe = "${basePart}.${cleanExt}"
        var dst = File(dir, safe)
        if (dst.exists()) {
            safe = "${basePart}_${System.currentTimeMillis().toString().takeLast(5)}.${cleanExt}"
            dst = File(dir, safe)
        }
        context.contentResolver.openInputStream(uri)?.use { inp ->
            FileOutputStream(dst).use { out -> inp.copyTo(out) }
        } ?: throw IllegalStateException("Не удалось открыть выбранный файл")
        return safe
    }

    fun exportProjectZip(id: String, outZip: File) {
        val dir = getProjectDir(id)
        ZipOutputStream(FileOutputStream(outZip)).use { zos ->
            dir.listFiles()?.filter { it.isFile }?.forEach { f ->
                zos.putNextEntry(ZipEntry(f.name))
                f.inputStream().use { it.copyTo(zos) }
                zos.closeEntry()
            }
        }
    }

    fun importProjectZip(uri: Uri): String {
        val id = "imp_${System.currentTimeMillis()}"
        val dir = getProjectDir(id).apply { mkdirs() }
        context.contentResolver.openInputStream(uri)?.use { stream ->
            ZipInputStream(stream).use { zis ->
                var e = zis.nextEntry
                while (e != null) {
                    if (!e.isDirectory) {
                        val safeName = File(e.name).name
                        FileOutputStream(File(dir, safeName)).use { out -> zis.copyTo(out) }
                    }
                    e = zis.nextEntry
                }
            }
        }
        val pf = File(dir, "project.json")
        if (pf.exists()) {
            runCatching {
                val obj = JSONObject(pf.readText(Charsets.UTF_8))
                val meta = obj.optJSONObject("meta") ?: JSONObject()
                meta.put("id", id)
                obj.put("meta", meta)
                pf.writeText(obj.toString(2), Charsets.UTF_8)
            }
        }
        return id
    }

    // SAF local backup folder
    fun saveBackupTreeUri(uri: Uri) {
        prefs.edit().putString("backup_tree_uri", uri.toString()).apply()
    }

    fun getBackupStatusJson(): String {
        val uriStr = prefs.getString("backup_tree_uri", "") ?: ""
        val lastTime = prefs.getString("backup_last_time", "") ?: ""
        val nicePath = if (uriStr.isNotBlank()) Uri.decode(uriStr.substringAfterLast("primary:").ifBlank { uriStr }) else "Внутренняя память RenPocket"
        return JSONObject().apply {
            put("path", nicePath)
            put("lastTime", lastTime)
        }.toString()
    }

    fun backupProjectNow(id: String) {
        val tmpZip = File(context.cacheDir, "${id}_backup.zip")
        exportProjectZip(id, tmpZip)
        val uriStr = prefs.getString("backup_tree_uri", "") ?: ""
        if (uriStr.isNotBlank()) {
            val treeUri = Uri.parse(uriStr)
            val parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
            val parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
            val docName = "RenPocket_${id}_${SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())}.zip"
            val docUri = DocumentsContract.createDocument(context.contentResolver, parentDocUri, "application/zip", docName)
                ?: throw IllegalStateException("Не удалось создать файл в выбранной папке")
            context.contentResolver.openOutputStream(docUri)?.use { out ->
                tmpZip.inputStream().use { inp -> inp.copyTo(out) }
            }
        } else {
            val backupDir = File(context.filesDir, "backups").apply { mkdirs() }
            tmpZip.copyTo(File(backupDir, "${id}_latest.zip"), overwrite = true)
        }
        tmpZip.delete()
        val stamp = SimpleDateFormat("dd.MM HH:mm", Locale.getDefault()).format(Date())
        prefs.edit().putString("backup_last_time", stamp).apply()
    }
}
