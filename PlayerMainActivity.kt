package com.renpocket.player

import android.annotation.SuppressLint
import android.content.pm.ActivityInfo
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

/**
 * Lightweight standalone player activity compiled into runtime-android-template.apk.
 * Reads meta.orientation from game_data.json so portrait and landscape exports both rotate properly.
 * Intercepts requests to game.renpocket.local directly from APK assets/game/ to bypass CORS blocks.
 */
class PlayerMainActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyProjectOrientation()
        webView = WebView(this)
        setContentView(webView)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host == "game.renpocket.local") {
                    val path = url.path?.trimStart('/')?.ifBlank { "player.html" } ?: "player.html"
                    return runCatching {
                        val stream = assets.open("game/$path")
                        WebResourceResponse(guessMime(path), "UTF-8", stream)
                    }.getOrNull()
                }
                return super.shouldInterceptRequest(view, request)
            }
        }
        webView.loadUrl("https://game.renpocket.local/player.html")
    }

    private fun applyProjectOrientation() {
        val orientation = runCatching {
            val raw = assets.open("game/game_data.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val meta = JSONObject(raw).optJSONObject("meta")
            if (meta != null) {
                val explicitly = meta.optString("orientation", "")
                if (explicitly.isNotBlank()) explicitly
                else if (meta.optInt("height", 1080) > meta.optInt("width", 1920)) "portrait" else "landscape"
            } else "auto"
        }.getOrDefault("auto")

        requestedOrientation = when (orientation.lowercase()) {
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
        }
    }

    private fun guessMime(path: String): String = when (path.substringAfterLast('.').lowercase()) {
        "html" -> "text/html"
        "js" -> "application/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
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

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
