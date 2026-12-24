package com.canvas.sjtu.mobile

import android.app.DownloadManager
import android.content.*
import android.net.Uri
import android.provider.DocumentsContract as Docs
import android.provider.OpenableColumns
import androidx.work.*
import java.io.File
import java.io.InputStream
import android.provider.DocumentsContract.Document as Doc

internal fun sanitizeExportFileName(raw: String): String {
    val lastSegment = raw.replace('\\', '/').substringAfterLast('/')
    val cleaned = lastSegment
        .replace(Regex("[\\p{Cntrl}\\\\/:*?\"<>|]"), "_")
        .trim()
        .trimEnd('.', ' ')
        .let { if (it.startsWith('.')) "_" + it.trimStart('.') else it }
    val limited = if (cleaned.length <= 120) {
        cleaned
    } else {
        val dot = cleaned.lastIndexOf('.')
        val ext = if (dot > 0 && cleaned.length - dot - 1 in 1..15) cleaned.substring(dot + 1) else ""
        if (ext.isNotEmpty()) {
            val baseLen = (120 - ext.length - 1).coerceAtLeast(1)
            "${cleaned.substring(0, baseLen).trimEnd('.', ' ')}.$ext"
        } else {
            cleaned.take(120)
        }
    }
    return limited.trimEnd('.', ' ').ifBlank { "导出文件" }
}

private fun isIllegalSegment(seg: String): Boolean {
    if (seg.isEmpty() || seg == "." || seg == ".." || seg.startsWith('.')) return true
    if (seg.length > 150 || seg.any { it.code < 32 }) return true
    return Regex("[\\\\:*?\"<>|]").containsMatchIn(seg)
}

// Returns (zone, relativeDirInsideZone) for writable sandbox directories only.
// zone is "work" (base root/work) or "out" (base root/out), matching CanvasPlugin sandbox resolution.
internal fun validateDownloadTargetPath(raw: String): Pair<String, String> {
    val trimmedRaw = raw.trim()
    require(trimmedRaw.isNotEmpty() && !trimmedRaw.contains('\\') && !trimmedRaw.any { it.code < 32 }) {
        "下载目标目录包含非法字符"
    }
    val path = (if (trimmedRaw.startsWith('/')) trimmedRaw else "/$trimmedRaw").trimEnd('/')
    val readonlyRoots = listOf("/workspace/downloads", "/in/downloads", "/workspace/imported", "/in/imported", "/workspace/linked", "/in/linked")
    for (ro in readonlyRoots) {
        require(path != ro && !path.startsWith("$ro/")) {
            "下载目标目录位于只读映射区 $ro，请下载到 /workspace/work/downloads"
        }
    }
    val zone: String
    val relDir: String
    when {
        path == "/workspace/out" || path == "/out" -> {
            zone = "out"
            relDir = ""
        }
        path.startsWith("/workspace/out/") || path.startsWith("/out/") -> {
            zone = "out"
            relDir = path.substringAfter(if (path.startsWith("/workspace/")) "/workspace/out/" else "/out/")
        }
        path.startsWith("/workspace/") -> {
            val rest = path.removePrefix("/workspace/")
            if (rest == "out" || rest.startsWith("out/")) {
                zone = "out"
                relDir = rest.removePrefix("out").trimStart('/')
            } else {
                zone = "work"
                relDir = rest
            }
        }
        path.startsWith("/work/") -> {
            zone = "work"
            relDir = path.removePrefix("/work/")
        }
        else -> throw IllegalArgumentException("下载目标必须是 /workspace/... 或 /out/... 下的可写目录")
    }
    if (relDir.isNotEmpty()) {
        val parts = relDir.split('/').filter { it.isNotEmpty() }
        require(parts.isNotEmpty() && parts.all { !isIllegalSegment(it) } && parts.joinToString("/").length <= 200) {
            "下载目标目录路径无效（禁止隐藏文件、路径穿越与非法符号）"
        }
        val cleanRel = parts.joinToString("/")
        if (zone == "work") {
            require(parts.first() !in setOf("downloads", "imported", "linked", "out")) {
                "请使用 /workspace/work/ 下的目录，避免与 /workspace/downloads、/workspace/out 等映射目录冲突"
            }
        }
        return zone to cleanRel
    }
    return zone to ""
}

private fun extensionForMime(mime: String): String = when (mime.substringBefore(';').trim().lowercase()) {
    "application/zip", "application/x-zip-compressed" -> ".zip"
    "application/pdf" -> ".pdf"
    "video/mp4" -> ".mp4"
    "video/webm" -> ".webm"
    "video/x-matroska" -> ".mkv"
    "audio/mpeg", "audio/mp3" -> ".mp3"
    "audio/mp4", "audio/x-m4a" -> ".m4a"
    "audio/wav", "audio/x-wav" -> ".wav"
    "text/srt", "application/x-subrip", "application/srt" -> ".srt"
    "text/vtt" -> ".vtt"
    "text/csv" -> ".csv"
    "text/plain" -> ".txt"
    "text/markdown" -> ".md"
    "text/html" -> ".html"
    "application/json" -> ".json"
    "application/epub+zip" -> ".epub"
    "image/jpeg" -> ".jpg"
    "image/png" -> ".png"
    "application/msword" -> ".doc"
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> ".docx"
    "application/vnd.ms-powerpoint" -> ".ppt"
    "application/vnd.openxmlformats-officedocument.presentationml.presentation" -> ".pptx"
    "application/vnd.ms-excel" -> ".xls"
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" -> ".xlsx"
    else -> ""
}

internal fun downloadFileNameFromUrl(url: String, index: Int, contentType: String = ""): String {
    val withoutQuery = url.trim().substringBefore('#').substringBefore('?')
    val tail = withoutQuery.replace('\\', '/').substringAfterLast('/').trim()
    val decoded = runCatching {
        java.net.URLDecoder.decode(tail.replace("+", "%2B"), Charsets.UTF_8.name())
    }.getOrDefault(tail)
    var name = sanitizeExportFileName(decoded)
    if (name == "导出文件" || decoded.isBlank()) {
        name = "download_${(index + 1).coerceAtLeast(1)}"
    }
    val dot = name.lastIndexOf('.')
    val hasExtension = dot in 1 until name.length - 1
    if (!hasExtension) {
        val ext = extensionForMime(contentType)
        if (ext.isNotEmpty()) {
            name = sanitizeExportFileName(name + ext)
        }
    }
    return name
}

internal fun uniqueBatchFileName(desired: String, usedLowercaseNames: MutableSet<String>): String {
    val clean = sanitizeExportFileName(desired)
    if (usedLowercaseNames.add(clean.lowercase())) return clean
    val dot = clean.lastIndexOf('.')
    val base = if (dot > 0) clean.substring(0, dot) else clean
    val ext = if (dot > 0) clean.substring(dot) else ""
    for (n in 1..999) {
        val candidate = "${base.take((120 - ext.length - 4).coerceAtLeast(1))} ($n)$ext"
        if (usedLowercaseNames.add(candidate.lowercase())) return candidate
    }
    return "download_${System.currentTimeMillis()}$ext"
}

internal class DownloadFolder(private val context:Context) {
    private val prefs=context.getSharedPreferences("download-folder",Context.MODE_PRIVATE)
    private val resolver=context.contentResolver
    private fun root(tree:Uri)=Docs.buildDocumentUriUsingTree(tree,Docs.getTreeDocumentId(tree))
    private fun title(uri:Uri)=resolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use {
        if(it.moveToFirst()) it.getString(0) else null
    } ?: error("目录不可用")
    fun name(tree:Uri)=title(root(tree))
    fun current():Uri?=runCatching {
        val tree=Uri.parse(prefs.getString("tree",null) ?: return null)
        check(resolver.persistedUriPermissions.any{it.uri==tree && it.isReadPermission && it.isWritePermission})
        name(tree);tree
    }.getOrNull()
    fun requireTree()=current() ?: error("请重新选择下载文件夹")
    fun select(tree:Uri):String {
        resolver.takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        val label=name(tree)
        check(prefs.edit().putString("tree",tree.toString()).commit())
        return label
    }
    private fun resolveMime(file:String,mime:String):String =
        if(mime.isBlank() || mime=="application/octet-stream") {
            android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.substringAfterLast('.',"").lowercase()) ?: "application/octet-stream"
        } else mime.substringBefore(';')

    // Default create-only save (used by DownloadManager transfers tracking partialUri).
    fun save(tree:Uri,file:String,mime:String,source:InputStream,created:(Uri)->Unit={}):Pair<Uri,String> {
        // A generic MIME makes some providers append the duplicate suffix after the extension.
        val type=resolveMime(file,mime)
        val dest=Docs.createDocument(resolver,root(tree),type,file) ?: error("无法创建文件")
        try {
            created(dest)
            val label=name(tree)+"/"+title(dest)
            val output=resolver.openOutputStream(dest,"w") ?: error("无法打开文件")
            output.use { source.copyTo(it,128*1024) }
            return dest to label
        } catch(e:Exception){
            runCatching{Docs.deleteDocument(resolver,dest)}
            throw e
        }
    }

    private fun findExistingNonDirectory(tree:Uri,file:String):List<Uri> {
        val found=ArrayList<Uri>()
        val children=Docs.buildChildDocumentsUriUsingTree(tree,Docs.getTreeDocumentId(tree))
        resolver.query(children,arrayOf(Doc.COLUMN_DOCUMENT_ID,Doc.COLUMN_DISPLAY_NAME,Doc.COLUMN_MIME_TYPE),null,null,null)?.use { c ->
            val idIdx=c.getColumnIndex(Doc.COLUMN_DOCUMENT_ID)
            val nameIdx=c.getColumnIndex(Doc.COLUMN_DISPLAY_NAME)
            val mimeIdx=c.getColumnIndex(Doc.COLUMN_MIME_TYPE)
            if(idIdx>=0&&nameIdx>=0&&mimeIdx>=0){
                while(c.moveToNext()){
                    if(c.getString(nameIdx)==file && c.getString(mimeIdx)!=Doc.MIME_TYPE_DIR){
                        found.add(Docs.buildDocumentUriUsingTree(tree,c.getString(idIdx)))
                    }
                }
            }
        }
        return found
    }

    // Replace an existing same-name file atomically: stage into a temporary document first so
    // write failures never touch the user's previous file, then delete old same-name entries
    // and rename the staged document to the exact requested name.
    fun saveReplacing(tree:Uri,file:String,mime:String,source:InputStream):Pair<Uri,String> {
        val targetName=sanitizeExportFileName(file)
        val type=resolveMime(targetName,mime)
        val parent=root(tree)
        val localStage=File.createTempFile("yansi_export_",".tmp",context.cacheDir)
        try {
            source.use { input -> localStage.outputStream().use { out -> input.copyTo(out,128*1024) } }
            val tempName="yansi_tmp_${System.currentTimeMillis()}_${targetName.take(80)}"
            val staged=Docs.createDocument(resolver,parent,type,tempName) ?: error("无法创建临时文件")
            try {
                localStage.inputStream().use { input ->
                    val output=resolver.openOutputStream(staged,"w") ?: error("无法写入临时文件")
                    output.use { out -> input.copyTo(out,128*1024) }
                }
                for(old in findExistingNonDirectory(tree,targetName)){
                    runCatching { Docs.deleteDocument(resolver,old) }
                }
                val renamed=runCatching { Docs.renameDocument(resolver,staged,targetName) }.getOrNull()
                if(renamed!=null){
                    val actual=runCatching { title(renamed) }.getOrNull()
                    if(actual==targetName){
                        return renamed to (name(tree)+"/"+targetName)
                    }
                }
                runCatching { Docs.deleteDocument(resolver,renamed ?: staged) }
                for(old in findExistingNonDirectory(tree,targetName)){
                    runCatching { Docs.deleteDocument(resolver,old) }
                }
                return localStage.inputStream().use { input -> save(tree,targetName,type,input) }
            } catch(e:Exception){
                runCatching { Docs.deleteDocument(resolver,staged) }
                throw e
            }
        } finally {
            runCatching { localStage.delete() }
        }
    }
}

class TransferReceiver:BroadcastReceiver(){
    override fun onReceive(context:Context,intent:Intent){
        if(intent.action==DownloadManager.ACTION_DOWNLOAD_COMPLETE) FolderWorker.enqueue(context,intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID,-1))
    }
}

class FolderWorker(context:Context,params:WorkerParameters):Worker(context,params){
    companion object {
        fun enqueue(context:Context,id:Long){
            if(id<0)return
            val request=OneTimeWorkRequestBuilder<FolderWorker>().setInputData(workDataOf("id" to id)).build()
            WorkManager.getInstance(context).enqueueUniqueWork("folder-$id",ExistingWorkPolicy.KEEP,request)
        }
    }
    override fun doWork():Result {
        val id=inputData.getLong("id",-1)
        val args=arrayOf(id.toString())
        val ctx=applicationContext
        val dm=ctx.getSystemService(DownloadManager::class.java)
        val resolver=ctx.contentResolver
        TaskDb(ctx).use { helper ->
            val db=helper.writableDatabase
            val pending="id=? AND cancelled=0 AND tree IS NOT NULL AND finalUri IS NULL AND transferError=0"
            val row=db.rawQuery("SELECT tree,name,partialUri FROM tasks WHERE $pending",args).use { c ->
                if(!c.moveToFirst())return Result.success()
                Triple(Uri.parse(c.getString(0)),c.getString(1),c.getString(2))
            }
            val src=dm.getUriForDownloadedFile(id) ?: return Result.success()
            try {
                row.third?.let { runCatching { Docs.deleteDocument(resolver,Uri.parse(it)) } }
                val saved=checkNotNull(resolver.openInputStream(src)).use { input ->
                    DownloadFolder(ctx).save(row.first,row.second,dm.getMimeTypeForDownloadedFile(id) ?: "application/octet-stream",input){ uri ->
                        check(db.update("tasks",ContentValues().apply{put("partialUri",uri.toString())},pending,args)==1)
                    }
                }
                val values=ContentValues().apply {
                    put("path","public:folder/"+saved.second);put("finalUri",saved.first.toString());putNull("partialUri")
                }
                if(db.update("tasks",values,pending,args)==0)Docs.deleteDocument(resolver,saved.first)
                runCatching{dm.remove(id)}
            } catch(e:Exception){
                db.update("tasks",ContentValues().apply{put("transferError",1)},pending,args)
            }
        }
        return Result.success()
    }
}
