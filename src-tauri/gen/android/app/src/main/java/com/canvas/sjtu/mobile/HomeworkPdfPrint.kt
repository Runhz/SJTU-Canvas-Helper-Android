package com.canvas.sjtu.mobile

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import app.tauri.plugin.Invoke
import org.json.JSONArray
import org.json.JSONObject

/** The system print UI owns destination and cancellation. The renderer is offline and has no bridge. */
internal object HomeworkPdfPrint {
    fun open(activity: Activity, args: JSONObject, invoke: Invoke) {
        val parts = JSONArray(args.getString("scope"))
        fun active(): Boolean {
            val account = SecureStore(activity).activeAccount() ?: return false
            return parts.length() == 2 && parts.getString(0) == account.optString("accountId") && parts.getString(1) == account.optString("identityId")
        }
        require(active())
        val body = args.getString("body")
        val css = args.getString("css")
        require(body.length in 1..1_000_000 && css.length in 1..650_000 && !css.contains("</style", ignoreCase = true))
        val title = args.getString("title").replace(Regex("[\\p{Cntrl}\\\\/:*?\"<>|]"), "_").trim().take(80).ifEmpty { "作业复盘" }
        val html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'"><style>$css</style></head><body>$body</body></html>"""
        val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val view = WebView(activity)
        view.settings.apply {
            javaScriptEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
            domStorageEnabled = false
        }
        val handler = Handler(Looper.getMainLooper())
        var handled = false
        var destroyed = false
        fun destroy() {
            if (!destroyed) { destroyed = true; view.destroy() }
        }
        val timeout = Runnable {
            if (!handled) { handled = true; destroy(); invoke.reject("PDF 排版未完成，请重试") }
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun onPageFinished(webView: WebView, url: String) {
                if (handled) return
                handled = true
                handler.removeCallbacks(timeout)
                try {
                    check(!activity.isFinishing && !activity.isDestroyed && active())
                    val delegate = view.createPrintDocumentAdapter(title)
                    val adapter = object : PrintDocumentAdapter() {
                        override fun onStart() = delegate.onStart()
                        override fun onLayout(old: PrintAttributes?, new: PrintAttributes?, signal: CancellationSignal, callback: LayoutResultCallback, extras: Bundle?) = delegate.onLayout(old, new, signal, callback, extras)
                        override fun onWrite(pages: Array<out PageRange>, destination: ParcelFileDescriptor, signal: CancellationSignal, callback: WriteResultCallback) = delegate.onWrite(pages, destination, signal, callback)
                        override fun onFinish() { try { delegate.onFinish() } finally { destroy() } }
                    }
                    manager.print(title, adapter, PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build())
                    invoke.resolve()
                } catch (_: Exception) {
                    destroy()
                    invoke.reject("无法打开 Android 打印，请核对当前账号或稍后重试")
                }
            }
        }
        try {
            handler.postDelayed(timeout, 15_000)
            view.loadDataWithBaseURL("https://homework.invalid/", html, "text/html", "UTF-8", null)
        } catch (error: Exception) {
            handler.removeCallbacks(timeout)
            destroy()
            throw error
        }
    }
}
