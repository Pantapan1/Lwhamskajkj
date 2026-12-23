package com.renpocket.studio

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

class ProjectManager(private val context: Context) {
    val rootDir: File = File(context.filesDir, "projects").apply { mkdirs() }

    init {
        if (rootDir.listFiles().isNullOrEmpty()) seedDemoProject()
    }

    private fun seedDemoProject() {
        val dir = File(rootDir, "demo_sunset").apply { mkdirs() }
        val demoAssets = listOf(
            "demo_script.rpy",
            "demo_bg_room.png",
            "demo_bg_rooftop.png",
            "demo_char_rin_happy.png",
            "demo_char_rin_think.png",
            "app_icon.png"
        )
        demoAssets.forEach { name ->
            runCatching {
                context.assets.open("demo/$name").use { inp ->
                    FileOutputStream(File(dir, name)).use { out -> inp.copyTo(out) }
                }
            }
        }
        val meta = JSONObject().apply {
            put("id", "demo_sunset")
            put("title", "Последний рейс до заката")
            put("packageId", "com.renpocket.demo.sunset")
            put("version", "1.0.0")
            put("orientation", "landscape")
            put("entryScript", "demo_script.rpy")
        }
        File(dir, "project.json").writeText(meta.toString(2), Charsets.UTF_8)
    }

    fun getProjectDir(id: String): File {
        val safe = id.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return File(rootDir, safe)
    }

    fun listProjectsJson(): String {
        val arr = JSONArray()
        rootDir.listFiles()?.sortedBy { it.name }?.forEach { dir ->
            val metaFile = File(dir, "project.json")
            if (dir.isDirectory && metaFile.exists()) {
                runCatching { arr.put(JSONObject(metaFile.readText(Charsets.UTF_8))) }
            }
        }
        return arr.toString()
    }

    fun createProject(title: String, packageId: String): String {
        val id = "proj_${System.currentTimeMillis()}"
        val dir = getProjectDir(id).apply { mkdirs() }
        val script = """
            define hero = Character("Герой", color="#22D3EE")

            label start:
                scene black
                hero "Новая история «$title» начинается здесь!"
                return
        """.trimIndent() + "\n"
        File(dir, "script.rpy").writeText(script, Charsets.UTF_8)
        val meta = JSONObject().apply {
            put("id", id)
            put("title", title)
            put("packageId", packageId.ifBlank { "com.renpocket.game" })
            put("version", "1.0.0")
            put("orientation", "landscape")
            put("entryScript", "script.rpy")
        }
        File(dir, "project.json").writeText(meta.toString(2), Charsets.UTF_8)
        return id
    }

    fun deleteProject(id: String) {
        getProjectDir(id).deleteRecursively()
    }

    fun listScriptsJson(id: String): String {
        val arr = JSONArray()
        getProjectDir(id).listFiles()?.filter { it.isFile && it.extension == "rpy" }?.sortedBy { it.name }?.forEach {
            arr.put(it.name)
        }
        return arr.toString()
    }

    fun readScript(id: String, name: String): String {
        val safe = File(name).name
        val f = File(getProjectDir(id), safe)
        return if (f.exists()) f.readText(Charsets.UTF_8) else ""
    }

    fun writeScript(id: String, name: String, content: String) {
        val safe = File(name).name
        File(getProjectDir(id), safe).writeText(content, Charsets.UTF_8)
    }

    fun listAssetsJson(id: String): String {
        val exts = setOf("png", "jpg", "jpeg", "webp", "gif", "mp3", "ogg", "wav")
        val arr = JSONArray()
        getProjectDir(id).listFiles()?.filter { it.isFile && it.extension.lowercase() in exts }?.sortedBy { it.name }?.forEach {
            arr.put(JSONObject().put("name", it.name).put("size", it.length()))
        }
        return arr.toString()
    }

    fun deleteAsset(id: String, name: String) {
        File(getProjectDir(id), File(name).name).delete()
    }

    fun importMedia(projectId: String, uri: Uri, displayName: String) {
        val safe = displayName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "asset_${System.currentTimeMillis()}.png" }
        val dst = File(getProjectDir(projectId), safe)
        context.contentResolver.openInputStream(uri)?.use { inp ->
            FileOutputStream(dst).use { out -> inp.copyTo(out) }
        }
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
        val metaFile = File(dir, "project.json")
        val meta = if (metaFile.exists()) JSONObject(metaFile.readText(Charsets.UTF_8)) else JSONObject().apply {
            put("title", "Импортированный проект")
            put("packageId", "com.renpocket.imported")
            put("version", "1.0.0")
            put("orientation", "landscape")
            put("entryScript", dir.listFiles()?.firstOrNull { it.extension == "rpy" }?.name ?: "script.rpy")
        }
        meta.put("id", id)
        metaFile.writeText(meta.toString(2), Charsets.UTF_8)
        return id
    }
}
