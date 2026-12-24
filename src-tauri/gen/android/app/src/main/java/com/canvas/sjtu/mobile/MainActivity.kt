package com.canvas.sjtu.mobile

import android.Manifest
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.max

class MainActivity : TauriActivity() {
  val embeddedPlayer by lazy { EmbeddedPlayer(this) }
  val waterMotion by lazy { WaterMotion(this) }
  val embeddedDocument by lazy { EmbeddedDocument(this) }
  private var notificationWebView: WebView? = null
  private var notificationTarget: AndroidNotifications.Target? = null
  private var notificationPermissionResult: ((Boolean) -> Unit)? = null
  private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    val callback = notificationPermissionResult
    notificationPermissionResult = null
    callback?.invoke(granted)
    signalNotifications()
  }
  internal fun requestNotificationPermission(callback: (Boolean) -> Unit) {
    check(notificationPermissionResult == null)
    notificationPermissionResult = callback
    try { notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS) }
    catch (e: RuntimeException) { notificationPermissionResult = null; throw e }
  }
  internal fun takeNotificationTarget(scope: String): AndroidNotifications.Target? {
    val target = notificationTarget ?: return null
    val active = SecureStore(this).activeAccount() ?: return null
    val requested = org.json.JSONArray(scope)
    if(requested.length()!=2 || requested.getString(0)!=active.optString("accountId") || requested.getString(1)!=active.optString("identityId"))return null
    notificationTarget = null
    if (AndroidNotifications.target(this,intent) != null) intent.data = null
    return target.takeIf { it.scope == AndroidNotifications.scope(active) }
  }
  private fun signalNotifications() {
    notificationWebView?.evaluateJavascript("window.dispatchEvent(new Event('canvas-android-notifications'))", null)
  }
  private var scanReply:((String)->Unit)?=null
  private val scanResult=registerForActivityResult(ActivityResultContracts.StartActivityForResult()){
    scanReply?.invoke(it.data?.getStringExtra("code").orEmpty());scanReply=null
  }
  private val scanPermission=registerForActivityResult(ActivityResultContracts.RequestPermission()){
    if(it)scanResult.launch(Intent(this,PairScanner::class.java))
    else { scanReply?.invoke("");scanReply=null }
  }
  fun scan(reply:(String)->Unit){
    if(scanReply!=null){reply("");return}
    scanReply=reply
    scanPermission.launch(Manifest.permission.CAMERA)
  }
  override fun onWebViewCreate(webView: WebView){
    notificationWebView=webView
    webView.setBackgroundColor(if(isDarkAppearance())0xFF1c1a18.toInt() else 0xFFf7f5f1.toInt())
    MobileTasks.stop={ key -> webView.post{webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('mobile-stop',{detail:"+org.json.JSONObject.quote(key)+"}))",null)} }
    webView.settings.apply{
      setSupportZoom(false)
      builtInZoomControls=false
      displayZoomControls=false
      textZoom=100
    }
  }
  override fun onNewIntent(intent: Intent){
    super.onNewIntent(intent)
    AndroidNotifications.target(this,intent)?.let { notificationTarget=it;signalNotifications() }
  }
  override fun onResume(){super.onResume();embeddedPlayer.onHostResume();embeddedDocument.resume();signalNotifications()}
  override fun onPause(){waterMotion.stop();embeddedPlayer.onHostPause();embeddedDocument.pause();super.onPause()}
  override fun onDestroy(){MobileTasks.stop=null;Peer.close();embeddedDocument.close();embeddedPlayer.close();super.onDestroy()}
  private fun isDarkAppearance():Boolean{
    val prefs=getSharedPreferences("appearance",MODE_PRIVATE)
    return if(prefs.contains("dark"))prefs.getBoolean("dark",false)
      else (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES
  }
  internal fun notificationWebViewForAppearance():WebView?=notificationWebView
  override fun onCreate(savedInstanceState: Bundle?) {
    val dark=isDarkAppearance()
    val surfaceColor=if(dark)0xFF1c1a18.toInt() else 0xFFf7f5f1.toInt()
    window.decorView.setBackgroundColor(surfaceColor)
    window.statusBarColor=surfaceColor
    window.navigationBarColor=surfaceColor
    androidx.core.view.WindowInsetsControllerCompat(window,window.decorView).apply{
      isAppearanceLightStatusBars=!dark
      isAppearanceLightNavigationBars=!dark
    }
    if (!BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(false)
    notificationTarget=AndroidNotifications.target(this,intent)
    val py=java.io.File(dataDir,"pyodide/0.26.4")
    py.mkdirs()
    assets.list("pyodide")?.forEach { name ->
      val target=java.io.File(py,name)
      if(!target.exists())runCatching{
        val tmp=java.io.File(py,name+".part")
        assets.open("pyodide/"+name).use{input->tmp.outputStream().use{input.copyTo(it)}}
        tmp.renameTo(target)
      }
    }
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      val bottom=max(bars.bottom, keyboard.bottom)
      val changed=view.paddingLeft!=bars.left||view.paddingTop!=bars.top||view.paddingRight!=bars.right||view.paddingBottom!=bottom
      view.setPadding(bars.left, bars.top, bars.right, bottom)
      if(changed){
        view.requestLayout()
        notificationWebView?.requestLayout()
        notificationWebView?.evaluateJavascript("window.dispatchEvent(new Event('canvas-floating-layout'))",null)
      }
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = notificationWebView
        if (webView == null) {
          moveTaskToBack(true)
          return
        }
        webView.evaluateJavascript(
          "(function(){try{return !!(window.__yansiHandleBack&&window.__yansiHandleBack());}catch(e){return false;}})()"
        ) { raw ->
          if (raw?.trim() != "true") {
            runOnUiThread { moveTaskToBack(true) }
          }
        }
      }
    })
  }
}
