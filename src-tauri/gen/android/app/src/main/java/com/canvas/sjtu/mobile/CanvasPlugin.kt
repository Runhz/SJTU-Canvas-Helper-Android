package com.canvas.sjtu.mobile

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ClipData
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.FileProvider
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

internal fun accountHash(id: String): String = MessageDigest.getInstance("MD5").digest(id.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
internal class TaskDb(context: Context) : SQLiteOpenHelper(context, "downloads.db", null, 3) {
    override fun onCreate(db: SQLiteDatabase) { db.execSQL("CREATE TABLE tasks(id INTEGER PRIMARY KEY,account TEXT NOT NULL,resource TEXT NOT NULL,name TEXT NOT NULL,path TEXT NOT NULL,course TEXT NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0,version TEXT NOT NULL DEFAULT '')"); addFolderColumns(db) }
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) { if(old<2)db.execSQL("ALTER TABLE tasks ADD COLUMN version TEXT NOT NULL DEFAULT '')"); if(old<3)addFolderColumns(db) }
    private fun addFolderColumns(db:SQLiteDatabase){
        for(column in listOf("tree TEXT","finalUri TEXT","partialUri TEXT","transferError INTEGER NOT NULL DEFAULT 0")) db.execSQL("ALTER TABLE tasks ADD COLUMN $column")
    }
}

@TauriPlugin
class CanvasPlugin(private val activity: Activity): Plugin(activity) {
    private val folder by lazy { DownloadFolder(activity) }
    @Command fun confirmSave(invoke:Invoke){
        val name=data(invoke).optString("name").take(180)
        activity.runOnUiThread{guarded(invoke){
            fun answer(ok:Boolean)=resolve(invoke,JSONObject().put("confirmed",ok))
            android.app.AlertDialog.Builder(activity).setTitle("保存到下载文件夹？")
                .setMessage("$name\n\n不占用砚思的 1 GB 工作区。首次保存需选择文件夹。")
                .setPositiveButton("确认保存"){_,_->answer(true)}
                .setNegativeButton("取消"){_,_->answer(false)}.setOnCancelListener{answer(false)}.show()
        }}
    }
    @Command fun downloadFolder(invoke:Invoke)=io.execute { guarded(invoke){
        resolve(invoke,JSONObject().put("name",folder.current()?.let{folder.name(it)} ?: ""))
    }}
    @Command fun pickDownloadFolder(invoke:Invoke)=guarded(invoke){
        val flags=Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        startActivityForResult(invoke,Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(flags),"downloadFolderPicked")
    }
    @ActivityCallback fun downloadFolderPicked(invoke:Invoke,result:ActivityResult){
        val tree=result.data?.data
        if(result.resultCode!=Activity.RESULT_OK || tree==null){resolve(invoke,JSONObject().put("cancelled",true));return}
        io.execute{guarded(invoke){resolve(invoke,JSONObject().put("name",folder.select(tree)))}}
    }
    @Command fun retryTransfer(invoke:Invoke)=guarded(invoke){
        val id=data(invoke).getLong("id")
        val values=ContentValues().apply{put("tree",folder.requireTree().toString());put("transferError",0)}
        check(db.writableDatabase.update("tasks",values,"id=? AND account=? AND cancelled=0 AND transferError=1 AND finalUri IS NULL",arrayOf(id.toString(),currentId()))==1)
        FolderWorker.enqueue(activity,id);invoke.resolve()
    }
    @Command fun peerShare(i:Invoke){io.execute{guarded(i){resolve(i,Peer.share(data(i).getString("payload")))}}}
    @Command fun peerClose(i:Invoke){Peer.close();resolve(i,JSONObject())}
    @Command fun peerReceive(i:Invoke){io.execute{guarded(i){resolve(i,Peer.receive(data(i).getString("code")))}}}
    @Command fun peerScan(i:Invoke){activity.runOnUiThread{(activity as MainActivity).scan{resolve(i,JSONObject().put("code",it))}}}
    @Command fun taskState(i:Invoke)=guarded(i){
        val args=data(i)
        val intent=android.content.Intent(activity,MobileTasks::class.java).setAction(args.getString("action"))
            .putExtra("key",args.getString("key")).putExtra("phase",args.optString("phase").take(50))
        if(intent.action=="start")activity.startForegroundService(intent) else activity.startService(intent)
        resolve(i,JSONObject())
    }
    @Command fun semanticRank(i:Invoke){io.execute{guarded(i){
        val args=data(i)
        val account=SecureStore(activity).activeAccount()?:error("account")
        require(args.getString("scope")==JSONArray().put(account.getString("accountId")).put(account.getString("identityId")).toString())
        val url=java.net.URL(account.getString("embeddingUrl").trimEnd('/')+"/embeddings")
        require(url.protocol=="https" && url.userInfo==null)
        val conn=url.openConnection() as javax.net.ssl.HttpsURLConnection
        try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=6000;conn.readTimeout=12000
            conn.requestMethod="POST";conn.doOutput=true
            conn.setRequestProperty("Authorization","Bearer "+account.getString("embeddingKey"))
            conn.setRequestProperty("Content-Type","application/json")
            val input=args.getJSONArray("input")
            require(input.length() in 2..65)
            val body=JSONObject().put("model",account.getString("embeddingModel")).put("input",input)
            conn.outputStream.use{it.write(body.toString().toByteArray())}
            val rows=JSONObject(conn.inputStream.bufferedReader().use{it.readText()}).getJSONArray("data")
            require(rows.length()==input.length())
            val vectors=(0 until rows.length()).map{rows.getJSONObject(it)}.sortedBy{it.getInt("index")}.map{it.getJSONArray("embedding")}
            val q=vectors.first()
            val scores=JSONArray()
            for(v in vectors.drop(1)){
                var a=0.0;var b=0.0;var c=0.0
                for(j in 0 until q.length()){val x=q.getDouble(j);val y=v.getDouble(j);a+=x*y;b+=x*x;c+=y*y}
                scores.put(a/kotlin.math.sqrt(b*c).coerceAtLeast(1e-12))
            }
            resolve(i,JSONObject().put("scores",scores))
        }finally{conn.disconnect()}
    }}}
    @Command fun notifyAiComplete(invoke:Invoke)=guarded(invoke){resolve(invoke,AiReplyNotifications.show(activity,data(invoke)))}
    @Command fun notificationStatus(invoke:Invoke)=guarded(invoke){resolve(invoke,AndroidNotifications.status(activity))}
    @Command fun takeNotificationTarget(invoke:Invoke){activity.runOnUiThread{guarded(invoke){resolve(invoke,(activity as MainActivity).takeNotificationTarget(data(invoke).getString("scope"))?.json()?:JSONObject())}}}
    private val documents by lazy{StudyDocuments(activity)}
    @Command fun embedDocument(invoke:Invoke){val args=data(invoke);activity.runOnUiThread{guarded(invoke){(activity as MainActivity).embeddedDocument.open(args);invoke.resolve()}}}
    @Command fun documentPreviewControl(invoke:Invoke){val args=data(invoke);activity.runOnUiThread{guarded(invoke){resolve(invoke,(activity as MainActivity).embeddedDocument.control(args))}}}
    @Command fun captureDocument(invoke:Invoke){val args=data(invoke);activity.runOnUiThread{guarded(invoke){(activity as MainActivity).embeddedDocument.capture(args.getString("id")){result,error->if(result!=null)resolve(invoke,result)else invoke.reject(error?:"截图未完成")}}}}
    @Command fun captureSlideImage(invoke:Invoke){
        val args=data(invoke);val scope=args.getString("scope");val active=SecureStore(activity).activeAccount();val parts=JSONArray(scope)
        if(active==null||parts.length()!=2||parts.getString(0)!=active.optString("accountId")||parts.getString(1)!=active.optString("identityId")){invoke.reject("请先连接当前账号");return}
        SlideImages.executor.execute{try{val image=SlideImages.load(args.getString("url"),1600);try{val output=java.io.ByteArrayOutputStream();image.compress(android.graphics.Bitmap.CompressFormat.JPEG,90,output);activity.runOnUiThread{val current=SecureStore(activity).activeAccount();if(current?.optString("accountId")==active.optString("accountId")&&current.optString("identityId")==active.optString("identityId"))resolve(invoke,JSONObject().put("image","data:image/jpeg;base64,"+Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP)))else invoke.reject("账号已切换，请重新提问")}}finally{image.recycle()}}catch(_:Exception){invoke.reject("课件图片暂时无法读取，请重试")}}
    }
    @Command fun documentInfo(invoke:Invoke)=documents.command("documentInfo",invoke)
    @Command fun documentPage(invoke:Invoke)=documents.command("documentPage",invoke)
    @Command fun documentChunk(invoke:Invoke)=documents.command("documentChunk",invoke)
    @Command fun documentPackage(invoke:Invoke)=documents.command("documentPackage",invoke)
    @Command fun documentMedia(invoke:Invoke)=documents.command("documentMedia",invoke)
    @Command fun openPreparedDocument(invoke:Invoke)=documents.command("openPreparedDocument",invoke)
    @Command fun openDocumentPreview(invoke:Invoke){activity.runOnUiThread{guarded(invoke){
        val args=data(invoke);val active=SecureStore(activity).activeAccount()?:error("No account");val parts=JSONArray(args.getString("scope"))
        require(parts.length()==2&&parts.getString(0)==active.optString("accountId")&&parts.getString(1)==active.optString("identityId"))
        val uri=Uri.parse(args.getString("url"));require(DocumentPolicy.allowedUrl(uri.toString(),true))
        val intent=Intent(activity,DocumentPreviewActivity::class.java).putExtra("url",uri.toString()).putExtra("scope",args.getString("scope")).putExtra("title",args.optString("title","文件预览"))
        if(args.optString("downloadPath").isNotBlank()){val file=ownedFile(args.getString("downloadPath"));intent.putExtra("downloadPath",file.path).putExtra("mime",args.optString("mime","application/octet-stream"))}
        activity.startActivity(intent);invoke.resolve()
    }}}
    private val study by lazy { StudyAttachments(activity) }
    @Command fun studyPrepared(invoke:Invoke)=study.command("studyPrepared",invoke)
    @Command fun studyRead(invoke:Invoke)=study.command("studyRead",invoke)
    @Command fun studyStageForAi(invoke:Invoke)=study.command("studyStageForAi",invoke)
    @Command fun studyForget(invoke:Invoke)=study.command("studyForget",invoke)
    @Command fun studyClear(invoke:Invoke)=study.command("studyClear",invoke)
    @Command fun studySave(invoke:Invoke)=study.command("studySave",invoke)
    @Command fun studyRegisterDownload(invoke:Invoke)=study.command("studyRegisterDownload",invoke)
    private val io = Executors.newSingleThreadExecutor()
    private val db by lazy { TaskDb(activity) }
    private val manager get() = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    private fun resolve(invoke: Invoke, body: JSONObject) = invoke.resolve(JSObject(body.toString()))
    private fun guarded(invoke: Invoke, action: () -> Unit) { try { action() } catch (_: Exception) { invoke.reject("操作未完成，请检查文件、权限或可用空间后重试") } }
    private fun data(invoke: Invoke) = JSONObject(invoke.getRawArgs())
    private fun currentId(): String = SecureStore(activity).settings().optString("currentId").also { require(it.isNotBlank()) }
    private fun ownedFile(path: String): File {
        val file = File(path).canonicalFile
        val account = accountHash(currentId())
        val roots = listOf(File(activity.cacheDir,"uploads/$account"), File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),account), File(activity.filesDir,"exports/$account"))
        require(roots.any { file.path.startsWith(it.canonicalPath + File.separator) })
        require(file.isFile)
        return file
    }
    private fun downloadUri(id: Long, account: String = currentId()): Uri? {
        if (id <= 0L) return null
        val uri=db.readableDatabase.rawQuery("SELECT finalUri,tree FROM tasks WHERE id=? AND account=? AND cancelled=0",arrayOf(id.toString(),account)).use { c ->
            if(!c.moveToFirst())return null
            if(!c.isNull(1))c.getString(0)?.let{Uri.parse(it)} else runCatching{manager.getUriForDownloadedFile(id)}.getOrNull()
        } ?: return null
        return if (runCatching { activity.contentResolver.openAssetFileDescriptor(uri, "r")?.use { true } }.getOrNull() == true) uri else null
    }
    private fun resolveShareUri(args: JSONObject): Uri {
        val directUri = args.optString("uri", "").trim()
        if (directUri.isNotEmpty()) {
            val parsed = Uri.parse(directUri)
            require(parsed.scheme == "content") { "不支持的文件 URI，仅允许 content://" }
            return parsed
        }
        val sandboxPath = args.optString("sandboxPath", "").trim()
        if (sandboxPath.isNotEmpty()) {
            val (zone, rel) = parseSandboxPath(sandboxPath)
            require(zone == "work" || zone == "out" || zone == "in/imported") { "仅支持直接打开工作区文件" }
            val file = resolveSandboxFile(sandboxRoot(currentId()), zone, rel)
            require(file.isFile) { "沙箱中不存在该文件" }
            return FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        }
        val taskId = args.optString("id").toLongOrNull()
        if (taskId != null) downloadUri(taskId)?.let { return it }
        val file = ownedFile(args.getString("path"))
        return FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    }
    private fun officialCookie()=CookieManager.getInstance().getCookie("https://jaccount.sjtu.edu.cn")?.split(';')?.map{it.trim()}?.firstOrNull{it.startsWith("JAAuthCookie=")}
    private fun canReuseWebSession(store:SecureStore,settings:JSONObject,id:String):Boolean{
        if(id.isBlank())return false
        val webAcct=store.read("web-login-account")
        return webAcct==id||(webAcct.isNullOrBlank()&&(settings.optJSONArray("accounts")?.length()?:0)<=1)
    }
    @Command fun loadSettings(invoke: Invoke) = guarded(invoke) {
        val store=SecureStore(activity);val settings=store.settings();val id=settings.optString("currentId")
        // Only verified credentials are authoritative. A cancelled WebView is not a login.
        resolve(invoke,settings)
    }
    @Command fun resumeWebSession(invoke:Invoke)=guarded(invoke){
        val store=SecureStore(activity);val id=data(invoke).getString("accountId");require(id==currentId());val cookies=JSONObject()
        val webAcct=store.read("web-login-account")
        if(webAcct==id && officialCookie()==store.activeAccount()?.optString("cookie") && !officialCookie().isNullOrBlank())for(host in listOf("jaccount.sjtu.edu.cn","my.sjtu.edu.cn","oc.sjtu.edu.cn","v.sjtu.edu.cn","courses.sjtu.edu.cn")){val url="https://$host/";val cookie=CookieManager.getInstance().getCookie(url);if(!cookie.isNullOrBlank())cookies.put(url,cookie)}
        resolve(invoke,JSONObject().put("webCookies",cookies))
    }
    @Command fun saveSettings(invoke: Invoke) = guarded(invoke) {
        val value = data(invoke).getJSONObject("settings")
        require(value.has("accounts") && value.has("currentId"))
        val store=SecureStore(activity);val id=value.optString("currentId")
        val old=store.activeAccount()?.optString("cookie","").orEmpty()
        store.write("settings",value.toString())
        val verified=store.activeAccount()?.optString("cookie","").orEmpty()
        if(id.isNotBlank() && id!="@local" && verified.isNotBlank() && old!=verified){
            // The login page manages its own cookies. Never inject a stale saved value into it.
            store.write("web-login-account",if(officialCookie()==verified)id else "@unbound")
        }
        invoke.resolve()
    }
    @Command fun loadSyncConfig(invoke: Invoke) = guarded(invoke) {
        val args = data(invoke); val account = currentId()
        require(args.getString("accountId") == account)
        val identity = args.getString("identityId"); val active = SecureStore(activity).activeAccount()
        require(identity.isNotBlank() && active?.optString("identityId") == identity)
        val raw = SecureStore(activity).read("study-sync:${accountHash("$account:$identity")}")
        resolve(invoke, if (raw != null) JSONObject(raw) else JSONObject().put("mode", "unset").put("enabled", false).put("code", ""))
    }
    @Command fun saveSyncConfig(invoke: Invoke) = guarded(invoke) {
        val args = data(invoke); val account = currentId()
        require(args.getString("accountId") == account)
        val identity = args.getString("identityId"); val active = SecureStore(activity).activeAccount()
        require(identity.isNotBlank() && active?.optString("identityId") == identity)
        val mode = args.getString("mode")
        require(mode in setOf("account", "custom", "disabled", "unset"))
        val enabled = args.getBoolean("enabled")
        val code = if (enabled) args.getString("code").trim().also { require(Regex("^AS1-[0-9a-f]{64}$").matches(it)) } else ""
        val stored = JSONObject().put("mode", mode).put("enabled", enabled).put("code", code)
        SecureStore(activity).write("study-sync:${accountHash("$account:$identity")}", stored.toString())
        invoke.resolve()
    }
    @Command fun deviceInfo(invoke: Invoke) = guarded(invoke) { resolve(invoke,JSONObject().put("android",Build.VERSION.SDK_INT).put("model",Build.MODEL).put("smallestWidthDp",activity.resources.configuration.smallestScreenWidthDp).put("landscape",activity.resources.configuration.orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE).put("notifications",AndroidNotifications.runtimeGranted(activity) && AndroidNotifications.manager(activity).areNotificationsEnabled())) }
    @Command fun startMotion(invoke: Invoke) { activity.runOnUiThread { guarded(invoke) { resolve(invoke,JSONObject().put("available",(activity as MainActivity).waterMotion.start())) } } }
    @Command fun stopMotion(invoke: Invoke) { activity.runOnUiThread { (activity as MainActivity).waterMotion.stop(); invoke.resolve() } }
    @Command fun motionState(invoke: Invoke) { activity.runOnUiThread { resolve(invoke,(activity as MainActivity).waterMotion.snapshot()) } }
    @Command fun setAppearance(invoke:Invoke){val dark=data(invoke).optBoolean("dark");activity.runOnUiThread{guarded(invoke){val color=android.graphics.Color.parseColor(if(dark)"#1c1a18" else "#f7f5f1");activity.getSharedPreferences("appearance",Context.MODE_PRIVATE).edit().putBoolean("dark",dark).apply();androidx.core.view.WindowInsetsControllerCompat(activity.window,activity.window.decorView).apply{isAppearanceLightStatusBars=!dark;isAppearanceLightNavigationBars=!dark};activity.window.decorView.setBackgroundColor(color);activity.window.statusBarColor=color;activity.window.navigationBarColor=color;(activity as? MainActivity)?.let{main->main.embeddedPlayer.applyAppearance(dark);main.notificationWebViewForAppearance()?.setBackgroundColor(color)};invoke.resolve()}}}
    @Command fun diagnoseCanvas(invoke:Invoke) {
        io.execute {
            var connection:javax.net.ssl.HttpsURLConnection?=null
            try{
                connection=java.net.URL("https://oc.sjtu.edu.cn/api/v1/users/self").openConnection() as javax.net.ssl.HttpsURLConnection
                connection.connectTimeout=12000;connection.readTimeout=12000;connection.instanceFollowRedirects=false
                val status=connection.responseCode
                resolve(invoke,JSONObject().put("reachable",true).put("httpStatus",status).put("message","系统 HTTPS 已到达 Canvas（HTTP $status）。自检不携带 Token，401 属于正常鉴权响应。"))
            }catch(e:Exception){
                val message=when(e){is javax.net.ssl.SSLException->"系统 HTTPS 证书验证失败，请检查手机时间及网络代理证书";is java.net.UnknownHostException->"无法解析 oc.sjtu.edu.cn，请检查当前网络的 DNS";is java.net.SocketTimeoutException->"连接 Canvas 超时，请切换网络后重试";else->"系统也无法连接 Canvas，请检查网络或代理设置"}
                resolve(invoke,JSONObject().put("reachable",false).put("message",message))
            }finally{connection?.disconnect()}
        }
    }
    @Command fun requestNotifications(invoke: Invoke) {
        activity.runOnUiThread {
            if (AndroidNotifications.runtimeGranted(activity)) {
                resolve(invoke, JSONObject().put("granted", true))
                return@runOnUiThread
            }
            try {
                val host = activity as? MainActivity
                if (host != null) {
                    host.requestNotificationPermission { granted ->
                        guarded(invoke) { resolve(invoke, JSONObject().put("granted", granted)) }
                    }
                } else {
                    ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5041)
                    resolve(invoke, JSONObject().put("granted", AndroidNotifications.runtimeGranted(activity)))
                }
            } catch (_: IllegalStateException) {
                resolve(invoke, JSONObject().put("granted", AndroidNotifications.runtimeGranted(activity)))
            } catch (_: RuntimeException) {
                resolve(invoke, JSONObject().put("granted", AndroidNotifications.runtimeGranted(activity)))
            }
        }
    }
    @Command fun requestNotificationAccess(invoke: Invoke) { activity.runOnUiThread { guarded(invoke) {
        val prefs=activity.getSharedPreferences("notification-permission",Context.MODE_PRIVATE)
        val granted=AndroidNotifications.runtimeGranted(activity)
        if(!granted && (!prefs.getBoolean("requested",false) || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))){
            (activity as MainActivity).requestNotificationPermission { guarded(invoke) { resolve(invoke,AndroidNotifications.status(activity)) } }
            prefs.edit().putBoolean("requested",true).apply()
        }else if(!granted || !AndroidNotifications.manager(activity).areNotificationsEnabled() ||
            listOf(AndroidNotifications.DEADLINES,AndroidNotifications.AI).any { AndroidNotifications.channel(activity,it)=="blocked" }){
            activity.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,activity.packageName))
            resolve(invoke,JSONObject().put("action","settings"))
        }else resolve(invoke,AndroidNotifications.status(activity))
    } } }
    @Command fun pickFiles(invoke: Invoke) = guarded(invoke) {
        val intent=Intent(Intent.ACTION_OPEN_DOCUMENT).apply { type="*/*"; addCategory(Intent.CATEGORY_OPENABLE); putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true); addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        startActivityForResult(invoke,intent,"filesPicked")
    }
    @ActivityCallback fun filesPicked(invoke: Invoke, result: ActivityResult) {
        if(result.resultCode!=Activity.RESULT_OK){ resolve(invoke,JSONObject().put("files",JSONArray()));return }
        val account=try { currentId() } catch(_:Exception){invoke.reject("请先选择账号");return}
        io.execute { guarded(invoke) {
            val uris=mutableListOf<Uri>(); result.data?.clipData?.let { for(i in 0 until it.itemCount) uris.add(it.getItemAt(i).uri) } ?: result.data?.data?.let { uris.add(it) }
            val files=JSONArray()
            for(uri in uris.distinct()) {
                var name="附件"; var size:Long=-1
                activity.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE),null,null,null)?.use { if(it.moveToFirst()){name=it.getString(0)?:name;if(!it.isNull(1))size=it.getLong(1)} }
                val safe=name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"),"_").take(180).ifBlank { "附件" }
                val folder=File(activity.cacheDir,"uploads/${accountHash(account)}/${UUID.randomUUID()}").apply { mkdirs() }
                val target=File(folder,safe)
                activity.contentResolver.openInputStream(uri)?.use { input -> target.outputStream().use { output -> input.copyTo(output) } } ?: error("Unable to read document")
                files.put(JSONObject().put("name",name).put("path",target.path).put("size",target.length()).put("mime",activity.contentResolver.getType(uri)?:"application/octet-stream"))
            }
            resolve(invoke,JSONObject().put("files",files))
        } }
    }
    @Command fun openFile(invoke: Invoke) = guarded(invoke) {
        val args=data(invoke);val uri=resolveShareUri(args)
        val ext=args.optString("name").ifBlank { uri.lastPathSegment.orEmpty() }.substringAfterLast('.',"").lowercase()
        val mime=when(ext){
            "py","md","csv","c","cpp","json","ts","txt","tex","srt","log" -> "text/plain"
            else -> android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                ?: args.optString("mime","").takeIf { it.isNotBlank() }
                ?: activity.contentResolver.getType(uri)
                ?: "application/octet-stream"
        }
        val local=mime=="application/pdf"||mime.startsWith("text/")||mime.startsWith("image/")
        val intent=(if(local)Intent(activity,LocalReader::class.java) else Intent(Intent.ACTION_VIEW)).setDataAndType(uri,mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try { activity.startActivity(intent);invoke.resolve() } catch(_:android.content.ActivityNotFoundException){invoke.reject("手机上没有兼容的查看应用，可以分享或另存为文件")}
    }
    @Command fun shareFile(invoke: Invoke) = guarded(invoke) {
        val args=data(invoke);val uri=resolveShareUri(args)
        val mime=args.optString("mime","").takeIf { it.isNotBlank() && it!="application/octet-stream" }
            ?: activity.contentResolver.getType(uri) ?: "application/octet-stream"
        val intent=Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply {
            clipData=ClipData.newRawUri("file",uri)
        }
        activity.startActivity(Intent.createChooser(intent,"分享文件"));invoke.resolve()
    }
    @Command fun printHomeworkPdf(invoke: Invoke) {
        activity.runOnUiThread { guarded(invoke) { HomeworkPdfPrint.open(activity,data(invoke),invoke) } }
    }
    @Command fun exportFile(invoke:Invoke)=io.execute { guarded(invoke){
        val args=data(invoke)
        val tree=folder.requireTree()
        val name=args.optString("name",args.optString("path").substringAfterLast('/')).ifBlank { args.optString("uri").substringBefore('?').substringAfterLast('/') }.replace(Regex("[\\p{Cntrl}\\\\/:*?\"<>|]"),"_").trim().take(120).ifBlank{"学习文档.txt"}
        val mime=args.optString("mime","application/octet-stream")
        val source=when {
            args.has("text")->args.getString("text").byteInputStream()
            args.has("base64")->Base64.decode(args.getString("base64"),Base64.DEFAULT).inputStream()
            else->checkNotNull(activity.contentResolver.openInputStream(resolveShareUri(args)))
        }
        val saved=source.use{folder.saveReplacing(tree,name,mime,it)}
        resolve(invoke,JSONObject().put("savedPath",saved.second).put("savedUri",saved.first.toString()).put("name",saved.second.substringAfterLast('/')).put("direct",true))
    }}
    @Command fun enqueueDownload(invoke:Invoke)=guarded(invoke){
        val args=data(invoke);val account=currentId();require(args.getString("accountId")==account)
        val resource=args.getString("resourceId");val course=args.optString("courseId")
        val version=args.optString("studyVersion")
        val tree=if(version.isBlank())folder.requireTree() else null
        db.readableDatabase.rawQuery("SELECT id,path,version FROM tasks WHERE account=? AND resource=? AND course=? AND cancelled=0 AND COALESCE(tree,'')=? AND transferError=0",arrayOf(account,resource,course,tree?.toString().orEmpty())).use { cursor -> while(cursor.moveToNext()){val id=cursor.getLong(0);manager.query(DownloadManager.Query().setFilterById(id))?.use { q -> if(q.moveToFirst()){
            val status=q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));val rawPath=cursor.getString(1);val isPublic=rawPath.startsWith("public:")
            val localOk=if(isPublic) downloadUri(id,account)!=null else File(rawPath).isFile
            val actualSize=if(isPublic) downloadUri(id,account)?.let{uri->runCatching{activity.contentResolver.openAssetFileDescriptor(uri,"r")?.use{it.length}}.getOrNull()}?:-1L else File(rawPath).length()
            val sameVersion=version.isEmpty()||cursor.getString(2)==version
            val freshCompleted=status==DownloadManager.STATUS_SUCCESSFUL&&args.optLong("requiredAfter",0)>0&&q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_LAST_MODIFIED_TIMESTAMP))>=args.getLong("requiredAfter")
            val sizeOk=!args.has("expectedSize")||actualSize==args.getLong("expectedSize")
            if(status!=DownloadManager.STATUS_FAILED&&(sameVersion||freshCompleted)&&(status!=DownloadManager.STATUS_SUCCESSFUL||(localOk&&sizeOk))){resolve(invoke,JSONObject().put("id",id).put("existing",true));return@guarded}
        }}} }
        val url=Uri.parse(args.getString("url"));require(url.scheme=="https")
        val name=args.getString("name").replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"),"_").take(180).ifBlank{"课程资料"}
        val request=DownloadManager.Request(url).setTitle(name).setDescription("Canvas 随行 · 课程资料").setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        val relative="${accountHash(account)}/${UUID.randomUUID()}/$name"
        request.setDestinationInExternalFilesDir(activity,Environment.DIRECTORY_DOWNLOADS,relative)
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        val storedPath=File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),relative).path
        args.optJSONObject("headers")?.let { headers -> for(key in headers.keys()) request.addRequestHeader(key,headers.getString(key)) }
        val id=manager.enqueue(request)
        val values=ContentValues().apply{put("id",id);put("account",account);put("resource",resource);put("name",name);put("path",storedPath);put("course",course);put("version",version);tree?.let{put("tree",it.toString())}}
        try{db.writableDatabase.insertOrThrow("tasks",null,values)}catch(e:Exception){manager.remove(id);throw e}
        resolve(invoke,JSONObject().put("id",id))
    }
    @Command fun listDownloads(invoke:Invoke)=guarded(invoke){
        val out=JSONArray();val account=currentId()
        db.readableDatabase.rawQuery("SELECT id,resource,name,path,course,cancelled,tree,finalUri,transferError,version FROM tasks WHERE account=? ORDER BY id DESC",arrayOf(account)).use{cursor->while(cursor.moveToNext()){
            val id=cursor.getLong(0);val rawPath=cursor.getString(3);val task=JSONObject().put("id",id.toString()).put("resourceId",cursor.getString(1)).put("name",cursor.getString(2)).put("path",rawPath).put("courseId",cursor.getString(4))
            var status=if(cursor.getInt(5)==1)"cancelled" else "failed";var done=0L;var total=0L;var reason=0
            manager.query(DownloadManager.Query().setFilterById(id))?.use{q->if(q.moveToFirst()&&cursor.getInt(5)!=1){
                done=q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));total=q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));reason=q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
                status=when(q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))){DownloadManager.STATUS_SUCCESSFUL->if(if(rawPath.startsWith("public:")) downloadUri(id,account)!=null else File(rawPath).isFile)"completed" else "failed";DownloadManager.STATUS_FAILED->"failed";DownloadManager.STATUS_PAUSED->"waiting";DownloadManager.STATUS_PENDING->"queued";else->"running"}
            }}
            if(cursor.getInt(5)==0 && !cursor.isNull(6)){
                when {
                    !cursor.isNull(7)->{status=if(downloadUri(id,account)!=null)"completed" else "failed"; done=1;total=1}
                    cursor.getInt(8)!=0->{status="failed";reason=-700}
                    status=="completed"->{status="running";FolderWorker.enqueue(activity,id)}
                }
            }else if(cursor.getString(9).isNotEmpty()) task.put("preview",true)
            task.put("status",status).put("progress",if(total>0)(done*100/total).coerceIn(0,100) else 0).put("bytes",done).put("total",total).put("reason",reason);out.put(task)
        }}
        resolve(invoke,JSONObject().put("tasks",out))
    }
    @Command fun cancelDownload(invoke:Invoke)=guarded(invoke){val id=data(invoke).getLong("id");val account=currentId();db.writableDatabase.update("tasks",ContentValues().apply{put("cancelled",1)},"id=? AND account=?",arrayOf(id.toString(),account)).let{if(it>0)manager.remove(id)};invoke.resolve()}
    @Command fun deleteDownload(invoke:Invoke)=guarded(invoke){
        val id=data(invoke).getLong("id");val account=currentId();var path=""
        db.readableDatabase.rawQuery("SELECT path FROM tasks WHERE id=? AND account=?",arrayOf(id.toString(),account)).use{if(it.moveToFirst())path=it.getString(0)}
        require(path.isNotBlank())
        manager.remove(id)
        if(path.isNotBlank()&&!path.startsWith("public:")){val file=File(path).canonicalFile;val root=File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),accountHash(account)).canonicalFile;require(file.path.startsWith(root.path+File.separator));if(file.isFile)file.delete();file.parentFile?.let{parent->if(parent.listFiles()?.isEmpty()==true)parent.delete()}}
        db.writableDatabase.delete("tasks","id=? AND account=?",arrayOf(id.toString(),account));invoke.resolve()
    }
    @Command fun clearAccount(invoke:Invoke)=guarded(invoke){
        val account=data(invoke).getString("accountId")
        db.readableDatabase.rawQuery("SELECT id FROM tasks WHERE account=? AND cancelled=0",arrayOf(account)).use{c->while(c.moveToNext()){val id=c.getLong(0);manager.query(DownloadManager.Query().setFilterById(id))?.use{q->if(q.moveToFirst()&&q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))!=DownloadManager.STATUS_SUCCESSFUL)manager.remove(id)}}}
        ReminderEngine(activity).clear(account);CalendarReminders(activity).clear(account);FocusTimerEngine(activity).clearForAccount(account);CookieManager.getInstance().removeAllCookies(null);invoke.resolve()
    }
    @Command fun clearCache(invoke:Invoke)=guarded(invoke){
        val root=File(activity.cacheDir,"uploads/${accountHash(currentId())}").canonicalFile
        require(root.path.startsWith(activity.cacheDir.canonicalPath+File.separator))
        root.deleteRecursively();root.mkdirs();val ai=File(activity.cacheDir,"ai/${accountHash(currentId())}").canonicalFile;require(ai.path.startsWith(activity.cacheDir.canonicalPath+File.separator));ai.deleteRecursively();invoke.resolve()
    }
    @Command fun openLogin(invoke:Invoke)=guarded(invoke){
        val account=currentId();require(account!="@local")
        val args=data(invoke)
        val url=args.optString("url","https://my.sjtu.edu.cn/ui/appmyinfo")
        val uri=Uri.parse(url)
        require(url=="https://my.sjtu.edu.cn/ui/appmyinfo" || (uri.scheme=="https" && uri.host=="jaccount.sjtu.edu.cn" && uri.path=="/jaccount/confirmscancode"))
        val store=SecureStore(activity)
        val fresh=args.optBoolean("fresh",false)||store.read("web-login-account")!=account
        activity.runOnUiThread {
            val cookies=CookieManager.getInstance()
            val opened=java.util.concurrent.atomic.AtomicBoolean(false)
            val openOnce={
                if(opened.compareAndSet(false,true))activity.runOnUiThread{
                    cookies.flush()
                    try{startActivityForResult(invoke,Intent(activity,LoginActivity::class.java).putExtra("accountId",account).putExtra("url",url),"loginFinished")}catch(e:Exception){invoke.reject("无法打开登录页，请重试")}
                }
            }
            // Fallback posts are cancelled once the page is opening, so a cancelled login is never left unresolved.
            val fallback=Runnable{openOnce()}
            val guardedOpen={openOnce();activity.window?.decorView?.removeCallbacks(fallback)}
            if(!fresh)openOnce() else {
                // Explicit reauthentication only. Leave encrypted accounts and unrelated sites alone.
                val origins=listOf("jaccount.sjtu.edu.cn","my.sjtu.edu.cn","oc.sjtu.edu.cn","v.sjtu.edu.cn","courses.sjtu.edu.cn")
                val removals=origins.flatMap { host ->
                    val origin="https://$host/"
                    cookies.getCookie(origin).orEmpty().split(';').map{it.substringBefore('=').trim()}
                        .filter{it.matches(Regex("[a-zA-Z0-9_.-]+"))}.distinct().flatMap { name ->
                            listOf("", "; Domain=$host", "; Domain=sjtu.edu.cn").map { domain ->
                                origin to "$name=; Max-Age=0; Path=/; Secure$domain"
                            }
                        }
                }
                if(removals.isEmpty())openOnce() else {
                    var remaining=removals.size
                    for((origin,expired) in removals)cookies.setCookie(origin,expired){
                        if(--remaining==0)activity.runOnUiThread{guardedOpen()}
                    }
                    // Cookie callbacks run off the UI thread and can be dropped; never leave the button without a page.
                    activity.window?.decorView?.postDelayed(fallback,2000)
                }
            }
        }
    }
    @Command fun saveQrImage(invoke:Invoke)=guarded(invoke){
        val bytes=Base64.decode(data(invoke).getString("base64"),Base64.DEFAULT)
        require(bytes.size in 8..262144 && bytes.take(8)==listOf(137,80,78,71,13,10,26,10).map{it.toByte()})
        val values=ContentValues().apply{put(MediaStore.Images.Media.DISPLAY_NAME,"Canvas登录二维码-${System.currentTimeMillis()}.png");put(MediaStore.Images.Media.MIME_TYPE,"image/png");put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/Canvas随行");put(MediaStore.Images.Media.IS_PENDING,1)}
        val resolver=activity.contentResolver;val uri=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values)?:error("Unable to create image")
        try{resolver.openOutputStream(uri)?.use{it.write(bytes)}?:error("Unable to save image");resolver.update(uri,ContentValues().apply{put(MediaStore.Images.Media.IS_PENDING,0)},null,null)}catch(e:Exception){resolver.delete(uri,null,null);throw e}
        invoke.resolve()
    }
    @Command fun openWeChat(invoke:Invoke)=guarded(invoke){
        val launch=activity.packageManager.getLaunchIntentForPackage("com.tencent.mm")
        if(launch==null)invoke.reject("未找到微信，可使用官方网页登录")else{activity.startActivity(launch);invoke.resolve()}
    }
    @ActivityCallback fun loginFinished(invoke:Invoke,result:ActivityResult){if(result.resultCode==Activity.RESULT_OK){val id=result.data?.getStringExtra("accountId")?:"";if(id!=currentId()){invoke.reject("账号已切换，请重新验证");return};val cookie=result.data?.getStringExtra("cookie")?:"";resolve(invoke,JSONObject().put("cookie",cookie))}else invoke.reject("登录已取消")}
    @Command fun openPlayer(invoke:Invoke)=guarded(invoke){val args=data(invoke);args.put("accountId",currentId());PlayerActivity.pending=args;activity.startActivity(Intent(activity,PlayerActivity::class.java));invoke.resolve()}
    @Command fun embedPlayer(invoke:Invoke){val args=data(invoke);activity.runOnUiThread{guarded(invoke){(activity as MainActivity).embeddedPlayer.open(args,currentId());invoke.resolve()}}}
    @Command fun playerControl(invoke:Invoke){val args=data(invoke);activity.runOnUiThread{guarded(invoke){val player=(activity as MainActivity).embeddedPlayer;player.control(args);resolve(invoke,player.snapshot())}}}
    @Command fun capturePlayer(invoke:Invoke){activity.runOnUiThread{try{resolve(invoke,(activity as MainActivity).embeddedPlayer.capture())}catch(_:Exception){invoke.reject("截图暂未就绪，请待画面稳定后重试")}}}
    @Command fun playerStatus(invoke:Invoke){activity.runOnUiThread{guarded(invoke){resolve(invoke,(activity as MainActivity).embeddedPlayer.snapshot())}}}
    @Command fun captureVideoFrame(invoke:Invoke){
        val args=data(invoke)
        val rawUrl=args.optString("url","").trim()
        val uri=try{Uri.parse(rawUrl)}catch(_:Exception){null}
        if(uri==null||!"https".equals(uri.scheme,ignoreCase=true)||!uri.userInfo.isNullOrBlank()){
            invoke.reject("仅支持安全 HTTPS 录播地址截帧");return
        }
        val positionMs=args.optLong("positionMs",0L).coerceAtLeast(0L)
        val maxSide=args.optInt("maxSide",1280).coerceIn(320,1440)
        val saveToGallery=args.optBoolean("saveToGallery",false)
        val fileNameHint=args.optString("fileName","课堂截帧-${positionMs/1000}s")
            .replace(Regex("[\\p{Cntrl}\\\\/:*?\"<>|]"),"_").trim().take(72).ifEmpty{"课堂截帧"}
        val headersObj=args.optJSONObject("headers")
        val reqHeaders=HashMap<String,String>()
        reqHeaders["User-Agent"]="CanvasMobile/0.2"
        headersObj?.let{h->for(key in h.keys()){
            if(key.equals("Referer",true)||key.equals("Cookie",true)){
                val v=h.optString(key,"")
                if(v.isNotBlank())reqHeaders[key]=v
            }
        }}
        SlideImages.executor.execute{
            val retriever=MediaMetadataRetriever()
            try{
                retriever.setDataSource(rawUrl,reqHeaders)
                val timeUs=positionMs*1000L
                val raw=retriever.getFrameAtTime(timeUs,MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                    ?:retriever.getFrameAtTime(timeUs,MediaMetadataRetriever.OPTION_CLOSEST)
                    ?:error("未能解码该时间点画面")
                val maxDim=maxOf(raw.width,raw.height)
                val scaled=if(maxDim>maxSide&&maxDim>0){
                    val ratio=maxSide.toFloat()/maxDim.toFloat()
                    Bitmap.createScaledBitmap(raw,(raw.width*ratio).toInt().coerceAtLeast(1),(raw.height*ratio).toInt().coerceAtLeast(1),true)
                }else raw
                val resultObj=try{
                    val output=java.io.ByteArrayOutputStream()
                    check(scaled.compress(Bitmap.CompressFormat.JPEG,88,output)){"画面编码失败"}
                    val jpegBytes=output.toByteArray()
                    val dataUrl="data:image/jpeg;base64,"+Base64.encodeToString(jpegBytes,Base64.NO_WRAP)
                    var savedPath:String?=null
                    if(saveToGallery){
                        val safeTitle=if(fileNameHint.endsWith(".jpg",true)||fileNameHint.endsWith(".jpeg",true))fileNameHint else "$fileNameHint.jpg"
                        val values=ContentValues().apply{
                            put(MediaStore.Images.Media.DISPLAY_NAME,safeTitle)
                            put(MediaStore.Images.Media.MIME_TYPE,"image/jpeg")
                            put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/Canvas随行")
                            put(MediaStore.Images.Media.IS_PENDING,1)
                        }
                        val resolver=activity.contentResolver
                        val outUri=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values)?:error("无法创建相册图片")
                        try{
                            resolver.openOutputStream(outUri)?.use{it.write(jpegBytes)}?:error("无法写入相册")
                            resolver.update(outUri,ContentValues().apply{put(MediaStore.Images.Media.IS_PENDING,0)},null,null)
                            savedPath="Pictures/Canvas随行/$safeTitle"
                        }catch(e:Exception){resolver.delete(outUri,null,null);throw e}
                    }
                    JSONObject().put("image",dataUrl).put("width",scaled.width).put("height",scaled.height).put("positionMs",positionMs).apply{if(savedPath!=null)put("savedPath",savedPath)}
                }finally{
                    if(scaled!==raw&&!scaled.isRecycled)scaled.recycle()
                    if(!raw.isRecycled)raw.recycle()
                }
                activity.runOnUiThread{resolve(invoke,resultObj)}
            }catch(e:Exception){
                activity.runOnUiThread{invoke.reject(e.message?:"视频截帧失败，可改用当前播放器截图或课件切片")}
            }finally{
                try{retriever.release()}catch(_:Exception){}
            }
        }
    }
    @Command fun syncCalendar(invoke:Invoke)=guarded(invoke){val args=data(invoke);require(args.getString("accountId")==currentId());CalendarReminders(activity).replace(args);invoke.resolve()}

    @Command fun scheduleFocusTimer(invoke:Invoke)=guarded(invoke){val args=data(invoke);FocusTimerEngine(activity).schedule(args.getString("scope"),args.getLong("endAt"));invoke.resolve()}
    @Command fun cancelFocusTimer(invoke:Invoke)=guarded(invoke){val args=data(invoke);FocusTimerEngine(activity).cancel(args.getString("scope"));invoke.resolve()}
    @Command fun syncReminders(invoke:Invoke)=guarded(invoke){val args=data(invoke);require(args.getString("accountId")==currentId());ReminderEngine(activity).replace(args);resolve(invoke,AndroidNotifications.status(activity))}

    private data class SandboxDownloadEntry(
        val name: String,
        val size: Long,
        val modifiedAt: Long,
        val uri: Uri?,
        val file: File?,
    )

    private data class SandboxLinkedEntry(
        val rel: String,
        val name: String,
        val size: Long,
        val modifiedAt: Long,
        val uri: Uri,
    )

    private fun sandboxRoot(account: String): File =
        File(activity.filesDir, "agent_sandbox/${accountHash(account)}").apply {
            mkdirs()
            File(this, "imported").mkdirs()
            File(this, "work").mkdirs()
            File(this, "out").mkdirs()
        }

    private fun sandboxTotalBytes(root: File): Long {
        var total = 0L
        root.walkTopDown().forEach { f ->
            if (f.isFile && !f.name.endsWith(".tmp")) {
                total += f.length()
            }
        }
        return total
    }

    private fun sanitizeSandboxRel(raw: String, allowNested: Boolean = true): String {
        val normalized = raw.trim().trimStart('/').trimEnd('/')
        require(normalized.isNotEmpty() && normalized.length <= 240) { "无效的文件名或相对路径" }
        require(!normalized.contains('\\') && !normalized.any { it.code < 32 }) { "路径包含非法字符" }
        val parts = normalized.split('/').filter { it.isNotEmpty() }
        require(parts.isNotEmpty()) { "路径不能为空" }
        require(allowNested || parts.size == 1) { "该目录不支持嵌套子目录" }
        for (part in parts) {
            require(part != "." && part != ".." && !part.startsWith('.')) { "禁止路径穿越或隐藏文件" }
            require(!Regex("[\\\\:*?\"<>|]").containsMatchIn(part)) { "文件名包含非法符号" }
        }
        return parts.joinToString("/")
    }

    private fun canonicalSandboxPath(zone: String, rel: String): String = when (zone) {
        "in/downloads" -> "/workspace/downloads/$rel"
        "in/imported" -> "/workspace/imported/$rel"
        "in/linked" -> "/workspace/linked/$rel"
        "out" -> "/workspace/out/$rel"
        else -> "/workspace/$rel"
    }

    private fun parseSandboxPath(raw: String): Pair<String, String> {
        val trimmed = raw.trim().replace('\\', '/').let { if (it.startsWith("/")) it else "/$it" }
        return when {
            trimmed.startsWith("/workspace/downloads/") -> "in/downloads" to sanitizeSandboxRel(trimmed.removePrefix("/workspace/downloads/"), allowNested = false)
            trimmed.startsWith("/in/downloads/") -> "in/downloads" to sanitizeSandboxRel(trimmed.removePrefix("/in/downloads/"), allowNested = false)
            trimmed.startsWith("/workspace/imported/") -> "in/imported" to sanitizeSandboxRel(trimmed.removePrefix("/workspace/imported/"))
            trimmed.startsWith("/in/imported/") -> "in/imported" to sanitizeSandboxRel(trimmed.removePrefix("/in/imported/"))
            trimmed.startsWith("/workspace/linked/") -> "in/linked" to sanitizeSandboxRel(trimmed.removePrefix("/workspace/linked/"))
            trimmed.startsWith("/in/linked/") -> "in/linked" to sanitizeSandboxRel(trimmed.removePrefix("/in/linked/"))
            trimmed.startsWith("/workspace/out/") -> "out" to sanitizeSandboxRel(trimmed.removePrefix("/workspace/out/"))
            trimmed.startsWith("/out/") -> "out" to sanitizeSandboxRel(trimmed.removePrefix("/out/"))
            trimmed.startsWith("/workspace/") -> {
                val rel = sanitizeSandboxRel(trimmed.removePrefix("/workspace/"))
                when {
                    rel == "downloads" || rel == "imported" || rel == "linked" || rel == "out" ->
                        throw IllegalArgumentException("必须指定具体文件名")
                    else -> "work" to rel
                }
            }
            trimmed.startsWith("/work/") -> "work" to sanitizeSandboxRel(trimmed.removePrefix("/work/"))
            else -> throw IllegalArgumentException("仅允许访问 /workspace/...、/in/...、/work/...、/out/... 目录")
        }
    }

    private fun resolveSandboxFile(root: File, zone: String, rel: String): File {
        val base = File(root, if (zone == "in/imported") "imported" else zone).canonicalFile
        val target = File(base, rel).canonicalFile
        require(target.path.startsWith(base.path + File.separator)) { "文件路径超出沙箱边界" }
        return target
    }

    private fun queryLinkedEntries(): List<SandboxLinkedEntry> {
        val out = ArrayList<SandboxLinkedEntry>()
        val folders = SandboxMaintenance.getLinkedFolders(activity)
        val resolver = activity.contentResolver
        for (i in 0 until folders.length()) {
            val fObj = folders.optJSONObject(i) ?: continue
            val label = fObj.optString("label", "外挂目录").ifBlank { "外挂目录" }
            val uriStr = fObj.optString("treeUri", "")
            if (uriStr.isBlank()) continue
            val treeUri = runCatching { Uri.parse(uriStr) }.getOrNull() ?: continue
            val rootDocId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrNull() ?: continue
            var count = 0
            fun walkTree(docId: String, relPrefix: String, depth: Int) {
                if (depth > 2 || count >= 200) return
                val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
                val cols = arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                )
                runCatching {
                    resolver.query(childrenUri, cols, null, null, null)?.use { c ->
                        val idIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                        val nameIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                        val mimeIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                        val sizeIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                        val modIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                        while (c.moveToNext() && count < 200) {
                            val cid = if (idIdx >= 0) c.getString(idIdx) else null
                            val cname = if (nameIdx >= 0) c.getString(nameIdx) else null
                            if (cid.isNullOrBlank() || cname.isNullOrBlank() || cname.startsWith('.')) continue
                            val safeName = cname.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
                            val mime = if (mimeIdx >= 0) c.getString(mimeIdx) else ""
                            val rel = if (relPrefix.isEmpty()) "$label/$safeName" else "$relPrefix/$safeName"
                            if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                                walkTree(cid, rel, depth + 1)
                            } else {
                                val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, cid)
                                val sz = if (sizeIdx >= 0 && !c.isNull(sizeIdx)) c.getLong(sizeIdx) else 0L
                                val lm = if (modIdx >= 0 && !c.isNull(modIdx)) c.getLong(modIdx) else System.currentTimeMillis()
                                out.add(SandboxLinkedEntry(rel, safeName, sz.coerceAtLeast(0L), lm, docUri))
                                count++
                            }
                        }
                    }
                }
            }
            walkTree(rootDocId, "", 0)
        }
        return out
    }

    private fun queryDownloadEntries(account: String): List<SandboxDownloadEntry> {
        val map = LinkedHashMap<String, SandboxDownloadEntry>()
        fun putEntry(entry: SandboxDownloadEntry) {
            val prev = map[entry.name]
            if (prev == null || entry.modifiedAt >= prev.modifiedAt) {
                map[entry.name] = entry
            }
        }
        val exportsDir = File(activity.filesDir, "exports/${accountHash(account)}")
        if (exportsDir.isDirectory) {
            exportsDir.listFiles()?.forEach { f ->
                if (f.isFile && !f.name.startsWith('.')) {
                    putEntry(SandboxDownloadEntry(f.name, f.length(), f.lastModified(), null, f))
                }
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = activity.contentResolver
            val cols = arrayOf(
                MediaStore.Downloads._ID,
                MediaStore.Downloads.DISPLAY_NAME,
                MediaStore.Downloads.SIZE,
                MediaStore.Downloads.DATE_MODIFIED,
                MediaStore.Downloads.RELATIVE_PATH,
            )
            runCatching {
                resolver.query(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    cols,
                    "${MediaStore.Downloads.RELATIVE_PATH} LIKE ? AND ${MediaStore.Downloads.IS_PENDING}=0",
                    arrayOf("%Canvas随行%"),
                    "${MediaStore.Downloads.DATE_MODIFIED} DESC",
                )?.use { c ->
                    val idIdx = c.getColumnIndexOrThrow(MediaStore.Downloads._ID)
                    val nameIdx = c.getColumnIndexOrThrow(MediaStore.Downloads.DISPLAY_NAME)
                    val sizeIdx = c.getColumnIndexOrThrow(MediaStore.Downloads.SIZE)
                    val modIdx = c.getColumnIndexOrThrow(MediaStore.Downloads.DATE_MODIFIED)
                    while (c.moveToNext()) {
                        val id = c.getLong(idIdx)
                        val name = c.getString(nameIdx) ?: continue
                        val size = c.getLong(sizeIdx)
                        val modMs = c.getLong(modIdx) * 1000L
                        val uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id)
                        val readable = runCatching { resolver.openAssetFileDescriptor(uri, "r")?.use { true } }.getOrNull() == true
                        if (readable) {
                            putEntry(SandboxDownloadEntry(name, size, modMs, uri, null))
                        }
                    }
                }
            }
        }
        runCatching {
            db.readableDatabase.rawQuery(
                "SELECT id,name,path FROM tasks WHERE account=? AND cancelled=0 AND tree IS NULL ORDER BY id DESC",
                arrayOf(account),
            ).use { c ->
                while (c.moveToNext()) {
                    val id = c.getLong(0)
                    val rawName = c.getString(1) ?: continue
                    val rawPath = c.getString(2) ?: continue
                    if (rawPath.startsWith("public:")) {
                        val uri = downloadUri(id, account) ?: continue
                        val size = runCatching { activity.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } }.getOrNull() ?: 0L
                        putEntry(SandboxDownloadEntry(rawName, size.coerceAtLeast(0L), System.currentTimeMillis(), uri, null))
                    } else {
                        val f = File(rawPath)
                        if (f.isFile) {
                            putEntry(SandboxDownloadEntry(rawName, f.length(), f.lastModified(), null, f))
                        }
                    }
                }
            }
        }
        return map.values.sortedByDescending { it.modifiedAt }
    }

    private fun sandboxGuarded(invoke: Invoke, action: () -> Unit) {
        try {
            action()
        } catch (e: IllegalArgumentException) {
            invoke.reject(e.message ?: "沙箱参数无效")
        } catch (e: SecurityException) {
            invoke.reject("沙箱权限受限，请确认目标文件可读写")
        } catch (e: Exception) {
            val msg = e.message?.take(120)?.takeIf { it.isNotBlank() && !it.contains('/') }
            invoke.reject(msg ?: "沙箱文件操作未完成，请重试")
        }
    }

    @Command fun sandboxListFiles(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            SandboxMaintenance.schedulePeriodic(activity)
            val account = currentId()
            val root = sandboxRoot(account)
            val pinned = SandboxMaintenance.getPinnedPaths(activity)
            val out = JSONArray()
            var totalBytes = 0L

            for (entry in queryDownloadEntries(account)) {
                totalBytes += entry.size.coerceAtLeast(0L)
                out.put(
                    JSONObject()
                        .put("path", "/workspace/downloads/${entry.name}")
                        .put("name", entry.name)
                        .put("dir", "/workspace/downloads")
                        .put("size", entry.size.coerceAtLeast(0L))
                        .put("modifiedAt", entry.modifiedAt)
                        .put("readonly", true)
                        .put("pinned", false),
                )
            }

            for (linked in queryLinkedEntries()) {
                totalBytes += linked.size
                out.put(
                    JSONObject()
                        .put("path", "/workspace/linked/${linked.rel}")
                        .put("name", linked.name)
                        .put("dir", "/workspace/linked")
                        .put("size", linked.size)
                        .put("modifiedAt", linked.modifiedAt)
                        .put("readonly", true)
                        .put("pinned", false),
                )
            }

            fun walkZone(zoneDir: String, virtualDir: String, readonly: Boolean) {
                val base = File(root, zoneDir).canonicalFile
                if (!base.isDirectory) return
                base.walkTopDown()
                    .filter { it.isFile && !it.name.endsWith(".tmp") }
                    .sortedByDescending { it.lastModified() }
                    .forEach { f ->
                        val rel = f.canonicalPath.removePrefix(base.path + File.separator).replace('\\', '/')
                        val sz = f.length()
                        val vPath = "$virtualDir/$rel"
                        totalBytes += sz
                        val isPinned = pinned.contains(vPath) || pinned.contains("/work/$rel") || pinned.contains("/out/$rel")
                        out.put(
                            JSONObject()
                                .put("path", vPath)
                                .put("name", f.name)
                                .put("dir", virtualDir)
                                .put("size", sz)
                                .put("modifiedAt", f.lastModified())
                                .put("readonly", readonly)
                                .put("pinned", isPinned),
                        )
                    }
            }

            walkZone("imported", "/workspace/imported", true)
            walkZone("work", "/workspace", false)
            walkZone("out", "/workspace/out", false)

            val res = JSONObject()
                .put("files", out)
                .put(
                    "stats",
                    JSONObject()
                        .put("totalFiles", out.length())
                        .put("totalBytes", totalBytes)
                        .put("workspaceBytes", sandboxTotalBytes(root))
                        .put("maxWorkspaceBytes", SandboxMaintenance.MAX_WORKSPACE_BYTES)
                        .put("retentionDays", SandboxMaintenance.getRetentionDays(activity))
                        .put("linkedFolders", SandboxMaintenance.getLinkedFolders(activity)),
                )
            activity.runOnUiThread { resolve(invoke, res) }
        }
    }

    @Command fun sandboxReadFile(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val account = currentId()
            val root = sandboxRoot(account)
            val (zone, rel) = parseSandboxPath(args.getString("path"))
            val canonical = canonicalSandboxPath(zone, rel)
            val encoding = if (args.optString("encoding", "utf8") == "base64") "base64" else "utf8"
            val maxBytes = args.optInt("maxBytes", 24_000_000).coerceIn(1, 32_000_000)

            val rawBytes: ByteArray
            val fullSize: Long
            val fileName: String
            if (zone == "in/downloads") {
                val entry = queryDownloadEntries(account).firstOrNull { it.name == rel }
                    ?: throw IllegalArgumentException("未在 /workspace/downloads/ 中找到该文件")
                fileName = entry.name
                rawBytes = when {
                    entry.uri != null -> activity.contentResolver.openInputStream(entry.uri)?.use { stream ->
                        val buf = ByteArray(maxBytes + 1)
                        var offset = 0
                        while (offset < buf.size) {
                            val n = stream.read(buf, offset, buf.size - offset)
                            if (n <= 0) break
                            offset += n
                        }
                        buf.copyOf(offset)
                    } ?: error("无法读取下载文件")
                    entry.file != null -> entry.file.inputStream().use { stream ->
                        val buf = ByteArray(maxBytes + 1)
                        var offset = 0
                        while (offset < buf.size) {
                            val n = stream.read(buf, offset, buf.size - offset)
                            if (n <= 0) break
                            offset += n
                        }
                        buf.copyOf(offset)
                    }
                    else -> error("下载文件引用不可用")
                }
                fullSize = if (entry.size > 0) entry.size else rawBytes.size.toLong()
            } else if (zone == "in/linked") {
                val linked = queryLinkedEntries().firstOrNull { it.rel == rel }
                    ?: throw IllegalArgumentException("未在外部授权目录找到该文件")
                fileName = linked.name
                fullSize = linked.size
                rawBytes = activity.contentResolver.openInputStream(linked.uri)?.use { stream ->
                    val buf = ByteArray(maxBytes + 1)
                    var offset = 0
                    while (offset < buf.size) {
                        val n = stream.read(buf, offset, buf.size - offset)
                        if (n <= 0) break
                        offset += n
                    }
                    buf.copyOf(offset)
                } ?: error("无法读取外部授权文件")
            } else {
                val file = resolveSandboxFile(root, zone, rel)
                require(file.isFile) { "沙箱中不存在该文件" }
                fileName = file.name
                fullSize = file.length()
                rawBytes = file.inputStream().use { stream ->
                    val buf = ByteArray(maxBytes + 1)
                    var offset = 0
                    while (offset < buf.size) {
                        val n = stream.read(buf, offset, buf.size - offset)
                        if (n <= 0) break
                        offset += n
                    }
                    buf.copyOf(offset)
                }
            }

            val truncated = rawBytes.size > maxBytes
            val sliced = if (truncated) rawBytes.copyOf(maxBytes) else rawBytes
            val content = if (encoding == "base64") {
                Base64.encodeToString(sliced, Base64.NO_WRAP)
            } else {
                String(sliced, Charsets.UTF_8)
            }
            val res = JSONObject()
                .put("path", canonical)
                .put("name", fileName)
                .put("size", fullSize)
                .put("encoding", encoding)
                .put("content", content)
                .put("truncated", truncated)
            activity.runOnUiThread { resolve(invoke, res) }
        }
    }

    @Command fun sandboxWriteFile(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val account = currentId()
            val root = sandboxRoot(account)
            val (zone, rel) = parseSandboxPath(args.getString("path"))
            require(zone == "work" || zone == "out") { "输入与外挂目录为只读，仅允许写入 /workspace/ 或 /workspace/out/" }

            val bytes = if (args.has("base64")) {
                val decoded = Base64.decode(args.getString("base64"), Base64.DEFAULT)
                require(decoded.size <= 36_000_000) { "单次传输写入不能超过 36 MB" }
                decoded
            } else {
                val raw = args.optString("text", "").toByteArray(Charsets.UTF_8)
                require(raw.size <= 36_000_000) { "单次传输写入不能超过 36 MB" }
                raw
            }

            val target = resolveSandboxFile(root, zone, rel)
            val existingSize = if (target.isFile) target.length() else 0L
            var nextWorkspaceBytes = sandboxTotalBytes(root) - existingSize + bytes.size
            if (nextWorkspaceBytes > SandboxMaintenance.LRU_TRIGGER_BYTES) {
                SandboxMaintenance.runCleanup(activity, forceAllTemp = false)
                nextWorkspaceBytes = sandboxTotalBytes(root) - existingSize + bytes.size
            }
            require(nextWorkspaceBytes <= SandboxMaintenance.MAX_WORKSPACE_BYTES) { "沙箱工作区总容量已达 1 GB 上限，请先清理旧文件" }

            target.parentFile?.mkdirs()
            val tmp = File(target.parentFile, "${target.name}.tmp")
            tmp.writeBytes(bytes)
            if (!tmp.renameTo(target)) {
                target.writeBytes(bytes)
                tmp.delete()
            }

            // Writes stay inside the sandbox. Exporting is an explicit final step
            // through sandboxExportFile after the user-facing approval boundary.
            val exportToDownloads = args.optBoolean("exportToDownloads", false)
            var savedPath: String? = null
            if (exportToDownloads) {
                val mime = args.optString("mime", "application/octet-stream").ifBlank { "application/octet-stream" }
                savedPath = bytes.inputStream().use { folder.saveReplacing(folder.requireTree(),target.name,mime,it).second }
            }

            val canonical = canonicalSandboxPath(zone, rel)
            val res = JSONObject()
                .put("path", canonical)
                .put("name", target.name)
                .put("bytes", bytes.size)
                .apply { if (savedPath != null) put("savedPath", savedPath) }
            activity.runOnUiThread { resolve(invoke, res) }
        }
    }

    @Command fun sandboxExportFile(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val account = currentId()
            val root = sandboxRoot(account)
            val (zone, rel) = parseSandboxPath(args.getString("path"))
            require(zone == "out") { "只有确认完成的 /workspace/out/ 成品才能导出到下载目录" }
            val target = resolveSandboxFile(root, zone, rel)
            require(target.isFile) { "沙箱中不存在该成品" }
            val tree = folder.requireTree()
            val mime = args.optString("mime", "application/octet-stream").ifBlank { "application/octet-stream" }
            val saved = target.inputStream().use { folder.saveReplacing(tree, target.name, mime, it) }
            activity.runOnUiThread {
                resolve(
                    invoke,
                    JSONObject()
                        .put("ok", true)
                        .put("path", canonicalSandboxPath(zone, rel))
                        .put("name", saved.second.substringAfterLast('/'))
                        .put("bytes", target.length())
                        .put("savedPath", saved.second)
                        .put("savedUri", saved.first.toString()),
                )
            }
        }
    }

    @Command fun sandboxDownload(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val rawTargetDir = args.optString("targetDir", "").trim().ifBlank { args.optString("target_dir", "").trim() }
                .ifBlank { "/workspace/work/downloads" }
            val (zone, relDir) = validateDownloadTargetPath(rawTargetDir)
            require(zone == "work" || zone == "out") { "仅允许下载到可写工作区目录" }

            val merged = LinkedHashMap<String, Pair<String, String?>>()
            args.optJSONArray("items")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val u = obj.optString("url", "").trim()
                    if (u.isNotEmpty() && !merged.containsKey(u)) {
                        val fn = obj.optString("filename", "").ifBlank { obj.optString("name", "") }.trim().ifBlank { null }
                        merged[u] = Pair(u, fn)
                    }
                }
            }
            val singleUrl = args.optString("url", "").trim()
            if (singleUrl.isNotEmpty() && !merged.containsKey(singleUrl)) merged[singleUrl] = Pair(singleUrl, null)
            args.optJSONArray("urls")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val u = arr.optString(i, "").trim()
                    if (u.isNotEmpty() && !merged.containsKey(u)) merged[u] = Pair(u, null)
                }
            }
            require(merged.isNotEmpty()) { "请至少提供一个 http/https 下载 URL" }
            val totalRequested = merged.size
            val batch = merged.values.take(50)
            val truncated = totalRequested > 50

            val root = sandboxRoot(currentId())
            val dirFile = if (relDir.isEmpty()) File(root, zone).canonicalFile else resolveSandboxFile(root, zone, relDir)
            dirFile.mkdirs()
            require(dirFile.isDirectory) { "无法创建下载目标目录" }
            val canonicalDir = canonicalSandboxPath(zone, relDir).trimEnd('/')

            val maxSingleBytes = 200L * 1024 * 1024
            val maxWorkspaceBytes = SandboxMaintenance.MAX_WORKSPACE_BYTES
            var workspaceUsed = sandboxTotalBytes(root)
            // Keep the whole batch inside the Rust bridge's 300 s client-tool timeout budget.
            val batchDeadline = System.currentTimeMillis() + 280_000L
            val filesArr = JSONArray()
            val errorsArr = JSONArray()
            val usedNames = HashSet<String>()
            var totalBytes = 0L

            for ((index, item) in batch.withIndex()) {
                val u = item.first
                val itemFileName = item.second
                if (System.currentTimeMillis() >= batchDeadline) {
                    errorsArr.put(JSONObject().put("url", u).put("error", "批次下载超出时间上限，未继续处理"))
                    continue
                }
                var conn: java.net.HttpURLConnection? = null
                val partFile = File(dirFile, "download_tmp_${System.currentTimeMillis()}_${index}.part")
                try {
                    var currentUrl = u
                    run {
                        val initialScheme = java.net.URI(currentUrl).scheme?.lowercase()
                        require(initialScheme == "http" || initialScheme == "https") { "仅支持 http/https 链接" }
                    }
                    var responseCode = 0
                    var redirects = 0
                    while (true) {
                        val parsed = java.net.URI(currentUrl)
                        val scheme = parsed.scheme?.lowercase()
                        require((scheme == "http" || scheme == "https") && !parsed.host.isNullOrBlank()) { "下载链接格式无效" }
                        val open = (java.net.URL(currentUrl).openConnection() as java.net.HttpURLConnection).apply {
                            instanceFollowRedirects = false
                            connectTimeout = 20_000
                            readTimeout = 60_000
                            setRequestProperty("User-Agent", "YanSi-Sandbox/1.0")
                        }
                        conn = open
                        responseCode = open.responseCode
                        if (responseCode in intArrayOf(301, 302, 303, 307, 308)) {
                            val loc = open.getHeaderField("Location")
                            open.disconnect()
                            conn = null
                            require(!loc.isNullOrBlank() && redirects < 5) { "重定向次数过多或缺少目标地址" }
                            currentUrl = java.net.URL(java.net.URL(currentUrl), loc).toExternalForm()
                            redirects++
                            continue
                        }
                        break
                    }
                    require(responseCode in 200..299) { "服务器返回 HTTP $responseCode" }
                    val activeConn = conn ?: error("连接已断开")
                    val declaredLen = activeConn.contentLengthLong
                    require(declaredLen < 0 || declaredLen <= maxSingleBytes) { "文件超过单文件 200MB 上限" }
                    val mime = activeConn.contentType?.substringBefore(';')?.trim().orEmpty().ifBlank { "application/octet-stream" }
                    val suggested = itemFileName?.let { sanitizeExportFileName(it) }
                    val desiredName = if (!suggested.isNullOrBlank()) {
                        suggested
                    } else {
                        val cd = activeConn.getHeaderField("Content-Disposition").orEmpty()
                        val cdMatch = Regex("filename\\*?=([^;]+)", RegexOption.IGNORE_CASE).find(cd)?.groupValues?.get(1)?.trim()?.trim('"')
                        val cdName = cdMatch?.removePrefix("UTF-8''")
                        if (!cdName.isNullOrBlank()) {
                            downloadFileNameFromUrl(cdName, index, mime)
                        } else {
                            downloadFileNameFromUrl(u, index, mime)
                        }
                    }
                    val finalName = uniqueBatchFileName(desiredName, usedNames)
                    val targetFile = File(dirFile, finalName).canonicalFile
                    require(targetFile.parentFile?.canonicalPath == dirFile.canonicalPath) { "目标文件路径无效" }

                    val singleDeadline = System.currentTimeMillis() + 240_000L
                    val oldTargetSize = if (targetFile.isFile) targetFile.length() else 0L
                    var written = 0L
                    partFile.outputStream().use { output ->
                        activeConn.inputStream.use { input ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                if (System.currentTimeMillis() > minOf(singleDeadline, batchDeadline)) {
                                    throw IllegalArgumentException("单文件下载超时或批次超时")
                                }
                                val n = input.read(buf)
                                if (n < 0) break
                                written += n
                                require(written <= maxSingleBytes) { "文件超过单文件 200MB 上限" }
                                require(workspaceUsed + written <= maxWorkspaceBytes) { "超出沙箱 1GB 存储配额" }
                                output.write(buf, 0, n)
                            }
                        }
                    }
                    if (targetFile.exists()) targetFile.delete()
                    val moved = runCatching {
                        java.nio.file.Files.move(
                            partFile.toPath(),
                            targetFile.toPath(),
                            java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                            java.nio.file.StandardCopyOption.ATOMIC_MOVE,
                        )
                        true
                    }.getOrDefault(false)
                    if (!moved) {
                        require(partFile.renameTo(targetFile)) { "无法保存下载文件" }
                    }
                    workspaceUsed = workspaceUsed - oldTargetSize + targetFile.length()
                    totalBytes += targetFile.length()
                    val canonicalFile = canonicalSandboxPath(zone, if (relDir.isEmpty()) finalName else "$relDir/$finalName")
                    filesArr.put(
                        JSONObject()
                            .put("url", u)
                            .put("path", canonicalFile)
                            .put("name", finalName)
                            .put("bytes", targetFile.length())
                            .put("mime", mime),
                    )
                } catch (e: Exception) {
                    partFile.delete()
                    errorsArr.put(JSONObject().put("url", u).put("error", (e.message ?: "下载失败").take(200)))
                } finally {
                    runCatching { conn?.disconnect() }
                    partFile.delete()
                }
            }

            val res = JSONObject()
                .put("ok", filesArr.length() > 0)
                .put("dir", canonicalDir)
                .put("files", filesArr)
                .put("errors", errorsArr)
                .put("totalBytes", totalBytes)
                .put("truncated", truncated)
            activity.runOnUiThread { resolve(invoke, res) }
        }
    }

    @Command fun sandboxDeleteFile(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val account = currentId()
            val root = sandboxRoot(account)
            val (zone, rel) = parseSandboxPath(args.getString("path"))
            val allowImported = args.optBoolean("allowImported", false)
            require(zone == "work" || zone == "out" || (zone == "in/imported" && allowImported)) {
                "系统下载与外部授权目录仅只读映射，仅可删除 /workspace/ 或 /workspace/out/ 文件"
            }
            val target = resolveSandboxFile(root, zone, rel)
            val deleted = if (target.isFile) target.delete() else false
            activity.runOnUiThread {
                resolve(
                    invoke,
                    JSONObject()
                        .put("ok", true)
                        .put("deleted", deleted)
                        .put("path", canonicalSandboxPath(zone, rel)),
                )
            }
        }
    }

    @Command fun sandboxImportFiles(invoke: Invoke) = sandboxGuarded(invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "*/*"
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivityForResult(invoke, intent, "sandboxFilesImported")
    }

    @ActivityCallback fun sandboxFilesImported(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            resolve(invoke, JSONObject().put("files", JSONArray()))
            return
        }
        io.execute {
            sandboxGuarded(invoke) {
                val account = currentId()
                val root = sandboxRoot(account)
                val importedDir = File(root, "imported").apply { mkdirs() }
                val uris = mutableListOf<Uri>()
                result.data?.clipData?.let { for (i in 0 until it.itemCount) uris.add(it.getItemAt(i).uri) }
                    ?: result.data?.data?.let { uris.add(it) }
                val imported = JSONArray()
                for (uri in uris.distinct().take(32)) {
                    var name = "导入文件_${System.currentTimeMillis()}"
                    activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) name = c.getString(0) ?: name
                    }
                    val safeName = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().trimStart('.').take(140).ifBlank { "imported_file" }
                    val dest = File(importedDir, safeName)
                    val tmp = File(importedDir, "$safeName.tmp")
                    var copied = 0L
                    activity.contentResolver.openInputStream(uri)?.use { input ->
                        tmp.outputStream().use { output ->
                            val buf = ByteArray(32768)
                            while (true) {
                                val n = input.read(buf)
                                if (n <= 0) break
                                copied += n
                                require(copied <= SandboxMaintenance.MAX_SINGLE_FILE_BYTES) { "导入的单文件不能超过 100 MB" }
                                output.write(buf, 0, n)
                            }
                        }
                    } ?: error("无法读取所选文件")
                    val existing = if (dest.isFile) dest.length() else 0L
                    if (sandboxTotalBytes(root) - existing + copied > SandboxMaintenance.MAX_WORKSPACE_BYTES) {
                        SandboxMaintenance.runCleanup(activity, forceAllTemp = false)
                    }
                    if (sandboxTotalBytes(root) - existing + copied > SandboxMaintenance.MAX_WORKSPACE_BYTES) {
                        tmp.delete()
                        throw IllegalArgumentException("沙箱工作区容量超出 1 GB 上限")
                    }
                    if (!tmp.renameTo(dest)) {
                        tmp.copyTo(dest, overwrite = true)
                        tmp.delete()
                    }
                    imported.put(
                        JSONObject()
                            .put("path", "/workspace/imported/$safeName")
                            .put("name", safeName)
                            .put("size", dest.length())
                            .put("mime", activity.contentResolver.getType(uri) ?: "application/octet-stream"),
                    )
                }
                activity.runOnUiThread { resolve(invoke, JSONObject().put("files", imported)) }
            }
        }
    }

    @Command fun sandboxLinkFolder(invoke: Invoke) = sandboxGuarded(invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        startActivityForResult(invoke, intent, "sandboxFolderLinked")
    }

    @ActivityCallback fun sandboxFolderLinked(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            resolve(invoke, JSONObject().put("cancelled", true))
            return
        }
        io.execute {
            sandboxGuarded(invoke) {
                val treeUri = result.data!!.data!!
                runCatching {
                    activity.contentResolver.takePersistableUriPermission(
                        treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION,
                    )
                }
                val docId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrDefault("folder")
                val rawLabel = docId.substringAfterLast(':').substringAfterLast('/').ifBlank { "外挂文件夹" }
                val safeLabel = rawLabel.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().take(48).ifBlank { "外挂文件夹" }
                val id = UUID.randomUUID().toString().take(8)
                val folders = SandboxMaintenance.addLinkedFolder(activity, id, safeLabel, treeUri.toString())
                activity.runOnUiThread {
                    resolve(invoke, JSONObject().put("ok", true).put("id", id).put("label", safeLabel).put("linkedFolders", folders))
                }
            }
        }
    }

    @Command fun sandboxUnlinkFolder(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val id = data(invoke).getString("id")
            val (removedUri, folders) = SandboxMaintenance.removeLinkedFolder(activity, id)
            if (removedUri != null) {
                runCatching {
                    activity.contentResolver.releasePersistableUriPermission(
                        Uri.parse(removedUri),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION,
                    )
                }
            }
            activity.runOnUiThread {
                resolve(invoke, JSONObject().put("ok", true).put("linkedFolders", folders))
            }
        }
    }

    @Command fun sandboxGetConfig(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            SandboxMaintenance.schedulePeriodic(activity)
            val root = sandboxRoot(currentId())
            val summary = SandboxMaintenance.lastCleanupSummary(activity)
            val res = JSONObject()
                .put("retentionDays", SandboxMaintenance.getRetentionDays(activity))
                .put("maxWorkspaceBytes", SandboxMaintenance.MAX_WORKSPACE_BYTES)
                .put("workspaceBytes", sandboxTotalBytes(root))
                .put("pinnedPaths", JSONArray(SandboxMaintenance.getPinnedPaths(activity)))
                .put("linkedFolders", SandboxMaintenance.getLinkedFolders(activity))
                .put("lastCleanupAt", summary.optLong("lastCleanupAt", 0L))
                .put("lastRemovedFiles", summary.optInt("lastRemovedFiles", 0))
                .put("lastFreedBytes", summary.optLong("lastFreedBytes", 0L))
            activity.runOnUiThread { resolve(invoke, res) }
        }
    }

    @Command fun sandboxSaveConfig(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            if (args.has("retentionDays")) {
                SandboxMaintenance.setRetentionDays(activity, args.optInt("retentionDays", 7))
            }
            if (args.has("pinnedPaths")) {
                val arr = args.optJSONArray("pinnedPaths") ?: JSONArray()
                val next = ArrayList<String>()
                for (i in 0 until arr.length()) {
                    arr.optString(i, "").trim().takeIf { it.isNotEmpty() }?.let { next.add(it) }
                }
                SandboxMaintenance.setPinnedPaths(activity, next)
            }
            sandboxGetConfig(invoke)
        }
    }

    @Command fun sandboxRunCleanup(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val forceAllTemp = data(invoke).optBoolean("forceAllTemp", false)
            val result = SandboxMaintenance.runCleanup(activity, forceAllTemp)
            activity.runOnUiThread { resolve(invoke, result.put("ok", true)) }
        }
    }

    @Command fun sandboxClearWorkspace(invoke: Invoke) = io.execute {
        sandboxGuarded(invoke) {
            val args = data(invoke)
            val includeImported = args.optBoolean("includeImported", true)
            val root = sandboxRoot(currentId())
            File(root, "work").apply { deleteRecursively(); mkdirs() }
            File(root, "out").apply { deleteRecursively(); mkdirs() }
            if (includeImported) {
                File(root, "imported").apply { deleteRecursively(); mkdirs() }
            }
            activity.runOnUiThread {
                resolve(invoke, JSONObject().put("ok", true).put("workspaceBytes", sandboxTotalBytes(root)))
            }
        }
    }
}
