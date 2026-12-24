package com.canvas.sjtu.mobile

import android.app.Activity
import android.os.Environment
import android.util.Base64
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** Trusted local operations for prepared course files and study excerpts. */
class StudyAttachments(private val activity:Activity){
    private val io=Executors.newSingleThreadExecutor()
    private val store by lazy{StudyBridge(activity)}
    private fun verified(args:JSONObject):String{
        val scope=args.getString("scope");val account=SecureStore(activity).activeAccount()
        if(account==null){require(scope=="anonymous"){"请重新选择账号"}}else{
            val parts=JSONArray(scope);require(parts.length()==2&&parts.getString(0)==account.optString("accountId")&&parts.getString(1)==account.optString("identityId")){"账号已切换，请重新选择"}
        }
        return scope
    }
    fun command(method:String,invoke:Invoke){io.execute{
        try{
            val args=JSONObject(invoke.getRawArgs());val scope=verified(args)
            store.setScope(scope)
            val result:Any?=when(method){
                "studyPrepared"->JSONObject().put("items",store.items(scope))
                "studyRead"->store.payload(scope,args.getString("id"))
                "studyStageForAi"->{
                    val account=SecureStore(activity).activeAccount()?:error("请先连接账号")
                    val file=if(args.has("uploadPath")){
                        val root=File(activity.cacheDir,"uploads/${accountHash(account.getString("accountId"))}").canonicalFile
                        File(args.getString("uploadPath")).canonicalFile.also { picked ->
                            require(picked.parentFile?.parentFile==root && picked.isFile){"请选择当前账号的作业草稿"}
                        }
                    }else store.document(scope,args.getString("id"))
                    val limit=account.optLong("aiFileMaxMb",128).coerceIn(16,256)*1024*1024
                    require(file.length() in 1..limit){"文件过大或为空，请按章节拆分或调整资料读取容量"}
                    val token=account.optString("token").trim().replace(Regex("(?i)^Bearer\\s+"),"").replace(Regex("[\\s\u200b\ufeff]"),"")
                    val accountKey=java.security.MessageDigest.getInstance("MD5").digest((account.getString("accountId")+":"+token).toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
                    val folder=File(activity.cacheDir,"ai-imports/$accountKey").apply{mkdirs()}
                    folder.listFiles()?.filter{System.currentTimeMillis()-it.lastModified()>3600000}?.forEach{it.delete()}
                    val staged=File(folder,java.util.UUID.randomUUID().toString()+".source")
                    file.copyTo(staged)
                    // The Rust reader validates this private cache boundary again and removes the copy.
                    JSONObject().put("path",staged.canonicalPath)
                }
                "studyForget"->{store.forget(scope,args.getString("id"));JSONObject()}
                "studyClear"->JSONObject().put("removed",store.clearTemporary(scope))
                "studySave"->{
                    val name=args.optString("name","课堂资料.txt").replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"),"_").take(180).ifBlank{"课堂资料.txt"}
                    val bytes=if(args.has("base64")){val encoded=args.getString("base64");require(encoded.length<=8*1024*1024){"截图过大，请裁剪后重试"};Base64.decode(encoded,Base64.DEFAULT)}else args.getString("text").toByteArray(Charsets.UTF_8)
                    val id=StudyBridge.hash(args.getString("key")+":"+StudyBridge.hashBytes(bytes))
                    val folder=File(activity.filesDir,"exports/attachments/${StudyBridge.hash(scope)}/$id").apply{mkdirs()};val file=File(folder,name)
                    if(!file.isFile){val temporary=File(folder,".preparing");temporary.writeBytes(bytes);check(temporary.renameTo(file))}
                    store.register(scope,id,name,args.optString("mime","text/plain"),file,args.optString("kind","subtitle"),args.optString("courseId"),args.optString("resourceId"))
                }
                "studyRegisterDownload"->{
                    val account=SecureStore(activity).activeAccount()?:error("No account");val db=TaskDb(activity)
                    val id=args.getString("taskId");val resource=args.getString("resourceId");val course=args.getString("courseId")
                    val rawPath=db.readableDatabase.rawQuery("SELECT path FROM tasks WHERE id=? AND account=? AND resource=? AND course=? AND cancelled=0",arrayOf(id,account.optString("accountId"),resource,course)).use{c->require(c.moveToFirst()){ "下载记录已失效" };c.getString(0)};db.close()
                    val file=if(rawPath.startsWith("public:")){
                        val dm=activity.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                        val uri=dm.getUriForDownloadedFile(id.toLong())?:error("文件已丢失，请重新下载")
                        val safe=args.getString("name").replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"),"_").take(180).ifBlank{"课程资料"}
                        val folder=File(activity.filesDir,"exports/downloads/${StudyBridge.hash(scope)}/${StudyBridge.hash(args.getString("key"))}").apply{mkdirs()}
                        val target=File(folder,safe)
                        if(!target.isFile){
                            val temporary=File(folder,".preparing")
                            activity.contentResolver.openInputStream(uri)?.use{input->temporary.outputStream().use{output->input.copyTo(output)}}?:error("文件已丢失，请重新下载")
                            check(temporary.renameTo(target))
                        }
                        target
                    }else{
                        val privateFile=File(rawPath).canonicalFile
                        val root=File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),accountHash(account.optString("accountId"))).canonicalFile
                        require(privateFile.path.startsWith(root.path+File.separator)&&privateFile.isFile){"文件已丢失，请重新下载"}
                        privateFile
                    }
                    if(args.optLong("size",-1)>=0)require(file.length()==args.getLong("size")){"文件大小不符，请重新下载"}
                    store.register(scope,args.getString("key"),args.getString("name"),args.optString("mime","application/octet-stream"),file,"file",course,resource)
                }
                else->error("Unknown study operation")
            }
            verified(args)
            invoke.resolve(JSObject((result as JSONObject).toString()))
        }catch(e:Exception){invoke.reject(if(e is IllegalArgumentException&&e.message!=null&&!e.message!!.contains(" at "))e.message!!else "资料准备未完成，请检查文件、网络或可用空间后重试")}
    }}
}
