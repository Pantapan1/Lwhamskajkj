package com.renpocket.player

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

/**
 * Lightweight standalone player activity compiled into runtime-android-template.apk.
 * Intercepts requests to game.renpocket.local directly from APK assets/game/ to bypass CORS blocks.
 */
class PlayerMainActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
