package com.canvas.sjtu.mobile

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

internal fun canvasDueMillis(value:String?):Long?{
    val text=value?.trim()?:return null
    if(text.isEmpty()||text.equals("null",ignoreCase=true))return null
    return runCatching{java.time.OffsetDateTime.parse(text).toInstant().toEpochMilli()}.getOrElse{
        runCatching{java.time.Instant.parse(text).toEpochMilli()}.getOrNull()
    }
}

internal data class CanvasOverrideDate(val id:String?,val dueAtPresent:Boolean,val dueAt:String?,val studentIds:List<String>,val sectionId:Long?)
internal data class CanvasAllDate(val id:String?,val base:Boolean,val dueAtPresent:Boolean,val dueAt:String?)

internal const val NO_DEADLINE_MS = 8_640_000_000_000_000L

internal fun isRemindableDue(due:Long,deadlineUncertain:Boolean):Boolean =
    due>0L && due<1_000_000_000_000_000L && !deadlineUncertain

internal fun effectiveCanvasDueAt(assignmentDueAt:String?,overrides:List<CanvasOverrideDate>,allDates:List<CanvasAllDate>,userId:String,sectionIds:Set<Long>?,createdAt:String?=null):Long?{
    fun sameId(left:String?,right:String?):Boolean=left!=null&&right!=null&&left==right
    fun parseDueOrNoDeadline(raw:String?):Long?{
        if(raw==null||raw.isBlank()||raw.equals("null",ignoreCase=true))return NO_DEADLINE_MS
        return canvasDueMillis(raw)
    }
    fun overrideDue(override:CanvasOverrideDate):Long?{
        if(override.dueAtPresent)return parseDueOrNoDeadline(override.dueAt)
        val date=allDates.firstOrNull{!it.base&&it.id!=null&&sameId(it.id,override.id)}
        if(date!=null&&date.dueAtPresent)return parseDueOrNoDeadline(date.dueAt)
        return null
    }
    val baseDate=allDates.firstOrNull{it.base&&it.dueAtPresent}
    val baseRaw=if(baseDate!=null)baseDate.dueAt else assignmentDueAt
    val baseMs=parseDueOrNoDeadline(baseRaw)
    val sectionMatch=sectionIds?.let{ids->overrides.firstOrNull{it.sectionId!=null&&ids.contains(it.sectionId)}}
    val studentMatch=if(userId.isNotBlank())overrides.firstOrNull{override->override.studentIds.any{it==userId}}else null
    val matched=studentMatch?:sectionMatch
    val resolved=if(matched!=null){
        overrideDue(matched)?:baseMs
    }else{
        fun differsFromBase(override:CanvasOverrideDate):Boolean{
            val raw=if(override.dueAtPresent)override.dueAt else allDates.firstOrNull{!it.base&&it.id!=null&&sameId(it.id,override.id)}?.takeIf{it.dueAtPresent}?.dueAt
            if(raw==null||raw.isBlank()||raw.equals("null",ignoreCase=true))return baseMs!=NO_DEADLINE_MS
            val ms=canvasDueMillis(raw)?:return true
            return ms!=baseMs
        }
        val unknownExtension=overrides.any{override->
            if(!differsFromBase(override))return@any false
            val sectionKnown=sectionIds!=null
            val ruledOutBySection=sectionKnown&&override.sectionId!=null&&!sectionIds!!.contains(override.sectionId)
            val ruledOutByStudent=userId.isNotBlank()&&override.studentIds.isNotEmpty()&&!override.studentIds.contains(userId)&&(override.sectionId==null||sectionKnown)
            !(ruledOutBySection||ruledOutByStudent)
        }
        if(unknownExtension)null else baseMs
    }
    if(resolved==null||resolved==NO_DEADLINE_MS)return resolved
    val createdMs=canvasDueMillis(createdAt)
    if(createdMs!=null&&createdMs>0L&&resolved<createdMs-30L*24*3600*1000)return null
    return resolved
}

private fun parseOverrides(assignment:JSONObject):List<CanvasOverrideDate>{
    val array=assignment.optJSONArray("overrides")?:return emptyList()
    return (0 until array.length()).mapNotNull{array.optJSONObject(it)}.map{override->
        val students=override.optJSONArray("student_ids")
        CanvasOverrideDate(
            id=override.opt("id")?.takeUnless{it==JSONObject.NULL}?.toString(),
            dueAtPresent=override.has("due_at"),
            dueAt=override.opt("due_at")?.takeUnless{it==JSONObject.NULL}?.toString(),
            studentIds=if(students==null)emptyList()else(0 until students.length()).mapNotNull{students.opt(it)?.takeUnless{value->value==JSONObject.NULL}?.toString()},
            sectionId=if(override.has("course_section_id"))override.optLong("course_section_id").takeIf{it>0} else null,
        )
    }
}

private fun parseAllDates(assignment:JSONObject):List<CanvasAllDate>{
    val array=assignment.optJSONArray("all_dates")?:return emptyList()
    return (0 until array.length()).mapNotNull{array.optJSONObject(it)}.map{date->
        CanvasAllDate(
            id=date.opt("id")?.takeUnless{it==JSONObject.NULL}?.toString(),
            base=date.optBoolean("base",false),
            dueAtPresent=date.has("due_at"),
            dueAt=date.opt("due_at")?.takeUnless{it==JSONObject.NULL}?.toString(),
        )
    }
}

class ReminderEngine(private val context:Context){
    private val prefs=context.getSharedPreferences("canvas-reminders",Context.MODE_PRIVATE)
    private val alarm=context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    private fun identity(account:String,assignment:String,due:Long,offset:Long)="${accountHash(account)}:$assignment:$due:$offset"
    private fun intent(key:String,account:String,assignment:String,due:Long,offset:Long)=Intent(context,ReminderReceiver::class.java).setAction(key).putExtra("key",key).putExtra("account",account).putExtra("assignment",assignment).putExtra("due",due).putExtra("offset",offset)
    // The plugin, worker, boot receiver and alarm receiver construct separate engine instances.
    private companion object { val lock = Any() }
    private fun keys(name:String):Set<String> {
        val stored=JSONArray(prefs.getString(name,"[]"))
        return (0 until stored.length()).map { stored.getString(it) }.toSet()
    }
    private fun cancelAlarm(key:String) {
        PendingIntent.getBroadcast(context,0,Intent(context,ReminderReceiver::class.java).setAction(key),PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let {
            alarm.cancel(it); it.cancel()
        }
    }
    fun clear(account:String)=synchronized(lock){
        val hash=accountHash(account)
        val scheduled=keys("scheduled:$hash"); val posted=keys("posted:$hash")
        scheduled.forEach(::cancelAlarm)
        (scheduled+posted).forEach { AndroidNotifications.manager(context).cancel(it.hashCode()) }
        prefs.edit().remove("scheduled:$hash").remove("posted:$hash").remove("snapshot:$hash").remove("failed:$hash").apply()
    }
    fun replace(data:JSONObject)=synchronized(lock){
        val account=data.getString("accountId")
        val active=SecureStore(context).activeAccount()?:error("No active account")
        require(active.optString("accountId")==account)
        val identityId=active.optString("identityId")
        require(!data.has("identityId") || data.optString("identityId")==identityId)
        if(snapshot(account)?.optString("identityId")?.let { it.isNotEmpty() && it!=identityId }==true)clear(account)
        data.put("identityId",identityId)
        val hash=accountHash(account)
        val settings=data.getJSONObject("settings"); val enabled=settings.optBoolean("enabled",true)
        val assignments=data.getJSONArray("assignments");val now=System.currentTimeMillis();val offsets=settings.optJSONArray("offsets")?:JSONArray("[86400000,7200000,1800000]")
        val valid=mutableSetOf<String>()
        val desired=linkedMapOf<String,Pair<Intent,Long>>()
        if(enabled)for(i in 0 until assignments.length()){
            val assignment=assignments.getJSONObject(i);if(assignment.optString("submission")!="unsubmitted"||!inScope(data,assignment))continue
            val due=assignment.optLong("dueAt",0);if(!isRemindableDue(due,assignment.optBoolean("deadlineUncertain",false))||due>now+366L*24*3600*1000)continue
            val id=assignment.getString("id")
            val candidates=mutableListOf<Long>();for(j in 0 until offsets.length())candidates.add(offsets.getLong(j))
            if(settings.optBoolean("overdue",true))candidates.add(0)
            // If a threshold was missed while offline, only issue the most urgent applicable reminder.
            val missed=candidates.filter{due-it<=now}.minOrNull()
            for(offset in candidates.distinct()){
                val key=identity(account,id,due,offset)
                valid.add(key)
                if(prefs.getBoolean("sent:$key",false)||due-offset<=now&&offset!=missed)continue
                desired[key]=intent(key,account,id,due,offset) to maxOf(now+2000,due-offset)
            }
        }
        val oldScheduled=keys("scheduled:$hash")
        // Before this update, the alarm index also contained reminders already posted.
        val posted=keys("posted:$hash")+oldScheduled.filter { prefs.getBoolean("sent:$it",false) }
        (oldScheduled-desired.keys).forEach(::cancelAlarm)
        (posted-valid).forEach { AndroidNotifications.manager(context).cancel(it.hashCode()) }
        val registered=JSONArray();var failed=0
        for((key,value) in desired){
            try {
                val pending=PendingIntent.getBroadcast(context,0,value.first,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,value.second,pending)
                registered.put(key)
            } catch(_:RuntimeException) {
                cancelAlarm(key);failed++
            }
        }
        prefs.edit().putString("snapshot:$hash",data.toString()).putString("scheduled:$hash",registered.toString())
            .putString("posted:$hash",JSONArray(posted.intersect(valid)).toString()).putInt("failed:$hash",failed).apply()
        if(enabled)androidx.work.WorkManager.getInstance(context).enqueueUniquePeriodicWork("canvas-assignment-sync",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<AssignmentSyncWorker>(15,TimeUnit.MINUTES).build())
        Unit
    }
    fun snapshot(account:String):JSONObject?=prefs.getString("snapshot:${accountHash(account)}",null)?.let{JSONObject(it)}
    fun replaceFromWorker(account:String,base:JSONObject,assignments:JSONArray)=synchronized(lock){
        val active=SecureStore(context).activeAccount()
        if(active?.optString("accountId")!=account || (base.has("identityId") && base.optString("identityId")!=active.optString("identityId")) || snapshot(account)?.toString()!=base.toString())return@synchronized
        replace(base.put("assignments",assignments).put("syncedAt",System.currentTimeMillis()))
    }
    fun scheduleStatus(account:String?,identityId:String?):JSONObject=synchronized(lock){
        if(account.isNullOrBlank())return@synchronized JSONObject().put("state","no-account")
        val hash=accountHash(account);val data=snapshot(account)
        if(data==null || !prefs.contains("failed:$hash") || data.optString("identityId")!=identityId)return@synchronized JSONObject().put("state","not-synced")
        val failed=prefs.getInt("failed:$hash",0)
        val state=when{
            !data.getJSONObject("settings").optBoolean("enabled",true)->"disabled"
            failed>0->"partial"
            else->"inexact"
        }
        JSONObject().put("state",state).put("registeredCount",keys("scheduled:$hash").size).put("failedCount",failed)
            .put("syncedAt",data.optLong("syncedAt"))
    }
    private fun inScope(data:JSONObject,item:JSONObject):Boolean{
        val ignored=data.optJSONArray("ignoredIds")?:JSONArray();for(i in 0 until ignored.length())if(ignored.optString(i)==item.optString("id"))return false
        val courses=data.optJSONArray("courseIds")?:return false
        for(i in 0 until courses.length())if(courses.optString(i)==item.optString("courseId"))return true
        return false
    }
    fun restore(account:String)=synchronized(lock){ snapshot(account)?.let { replace(it) } }
    fun notifyReminder(intent:Intent){synchronized(lock){
        val account=intent.getStringExtra("account")?:return
        val key=intent.getStringExtra("key")?:return
        val hash=accountHash(account);val scheduled=keys("scheduled:$hash")
        if(key !in scheduled)return
        prefs.edit().putString("scheduled:$hash",JSONArray(scheduled-key).toString()).apply()
        val active=SecureStore(context).activeAccount()?:return
        if(active.optString("accountId")!=account)return
        val data=snapshot(account)?:return
        if(data.has("identityId")&&data.optString("identityId")!=active.optString("identityId"))return
        if(!data.getJSONObject("settings").optBoolean("enabled",true))return
        val items=data.getJSONArray("assignments");val aid=intent.getStringExtra("assignment")?:return;var item:JSONObject?=null
        for(i in 0 until items.length()){val a=items.getJSONObject(i);if(a.optString("id")==aid)item=a}
        val assignment=item?:return
        if(assignment.optString("submission")!="unsubmitted"||!inScope(data,assignment)||assignment.optLong("dueAt")!=intent.getLongExtra("due",-1)||!isRemindableDue(assignment.optLong("dueAt"),assignment.optBoolean("deadlineUncertain",false)))return
        if(prefs.getBoolean("sent:$key",false))return
        val channel=AndroidNotifications.DEADLINES
        AndroidNotifications.prepareChannel(context,channel)
        if(AndroidNotifications.blockedReason(context,channel)!=null)return
        val scope=AndroidNotifications.scope(active)
        val click=if(scope!=null)AndroidNotifications.click(context,"assignment",aid,scope) else
            context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { PendingIntent.getActivity(context,0,it,PendingIntent.FLAG_IMMUTABLE) }
        val due=assignment.getLong("dueAt");val overdue=System.currentTimeMillis()>=due
        val content="${assignment.optString("title")} · 根据最近同步尚未提交。请打开应用核对最新状态。"
        AndroidNotifications.manager(context).notify(key.hashCode(),NotificationCompat.Builder(context,channel).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(if(overdue)"作业已截止，请核对提交情况" else "作业即将截止").setContentText(content).setStyle(NotificationCompat.BigTextStyle().bigText(content)).setContentIntent(click).setAutoCancel(true).build())
        prefs.edit().putBoolean("sent:$key",true).putString("posted:$hash",JSONArray(keys("posted:$hash")+key).toString()).apply()
    }}
}
class ReminderReceiver:BroadcastReceiver(){override fun onReceive(context:Context,intent:Intent){try{ReminderEngine(context).notifyReminder(intent)}catch(_:Exception){/* Never expose credentials in system logs. */}}}
class BootReceiver:BroadcastReceiver(){override fun onReceive(context:Context,intent:Intent){try{val account=SecureStore(context).settings().optString("currentId");ReminderEngine(context).restore(account);FocusTimerEngine(context).restore();CalendarReminders(context).snapshot(account)?.let{CalendarReminders(context).replace(it)}}catch(_:Exception){}}}
internal fun resolveWorkerDue(
    id:String,
    serverDueAt:Long,
    serverUncertain:Boolean,
    submitted:Boolean,
    customDueMap:Map<String,Long>,
):Triple<Long,Long?,Boolean>{
    if(submitted)return Triple(serverDueAt,null,serverUncertain)
    val customDue=customDueMap[id]?:return Triple(serverDueAt,null,serverUncertain)
    return Triple(customDue,customDue,false)
}
internal fun readWorkerCustomDueMap(snapshot:JSONObject):Map<String,Long>{
    val result=mutableMapOf<String,Long>()
    val items=snapshot.optJSONArray("assignments")?:return result
    for(i in 0 until items.length()){
        val item=items.optJSONObject(i)?:continue
        val id=item.optString("id")
        val customDue=item.optLong("customDueAt",0L)
        if(id.isNotEmpty()&&customDue>0L&&customDue<1_000_000_000_000_000L)result[id]=customDue
    }
    return result
}
internal fun mergeWorkerCustomDue(entry:JSONObject,submitted:Boolean,customDueMap:Map<String,Long>):JSONObject{
    val (dueAt,customDue,uncertain)=resolveWorkerDue(
        entry.optString("id"),
        entry.optLong("dueAt",NO_DEADLINE_MS),
        entry.optBoolean("deadlineUncertain",false),
        submitted,
        customDueMap,
    )
    entry.put("dueAt",dueAt).put("deadlineUncertain",uncertain)
    if(customDue!=null)entry.put("customDueAt",customDue)
    return entry
}
class AssignmentSyncWorker(context:Context,params:WorkerParameters):Worker(context,params){
    private fun get(path:String,token:String):String {
        val connection=URL("https://oc.sjtu.edu.cn/api/v1/$path").openConnection() as HttpURLConnection
        try{connection.connectTimeout=15000;connection.readTimeout=20000;connection.instanceFollowRedirects=false;connection.setRequestProperty("Authorization","Bearer $token");if(connection.responseCode!=200)throw java.io.IOException("Canvas sync unavailable");return connection.inputStream.bufferedReader(Charsets.UTF_8).use{it.readText()}}finally{connection.disconnect()}
    }
    private fun pages(path:String,token:String):JSONArray{val all=JSONArray();var page=1;while(page<=100){val list=JSONArray(get("$path${if(path.contains('?'))'&' else '?'}per_page=100&page=$page",token));if(list.length()==0)break;for(i in 0 until list.length())all.put(list.getJSONObject(i));page++};return all}
    override fun doWork():Result { return try{
        val account=SecureStore(applicationContext).activeAccount()?:return Result.success();val id=account.getString("accountId");val engine=ReminderEngine(applicationContext);val snapshot=engine.snapshot(id)?:return Result.success()
        val token=account.getString("token");val courses=snapshot.optJSONArray("courseIds")?:return Result.success();val assignments=JSONArray()
        val userId=snapshot.optString("identityId","");val sectionScope=snapshot.optJSONObject("courseSections")
        val customDueMap=readWorkerCustomDueMap(snapshot)
        for(i in 0 until courses.length()){
            val cid=courses.getString(i).toLongOrNull()?:continue
            val rawSections=sectionScope?.optJSONArray(cid.toString())
            val sectionIds=rawSections?.let{values->(0 until values.length()).mapNotNull{values.optLong(it,Long.MIN_VALUE).takeIf{value->value!=Long.MIN_VALUE}}.toSet()}
            val list=pages("courses/$cid/assignments?include[]=submission&include[]=overrides&include[]=all_dates",token)
            for(j in 0 until list.length()){
                val a=list.getJSONObject(j);val submission=a.optJSONObject("submission");val submittedAt=submission?.optString("submitted_at","");val state=submission?.optString("workflow_state","")?:""
                val submitted=!submittedAt.isNullOrBlank() && submittedAt!="null" && state!="unsubmitted"
                val assignmentDue=a.opt("due_at")?.takeUnless{it==JSONObject.NULL}?.toString()
                val date=effectiveCanvasDueAt(assignmentDue,parseOverrides(a),parseAllDates(a),userId,sectionIds,a.optString("created_at").takeIf{it.isNotBlank()&&it!="null"})
                val entry=JSONObject().put("id","$cid:${a.getLong("id")}").put("courseId",cid.toString()).put("title",a.optString("name")).put("dueAt",date?:NO_DEADLINE_MS).put("deadlineUncertain",date==null).put("submission",if(submitted)"submitted" else if(submission==null)"unknown" else "unsubmitted")
                assignments.put(mergeWorkerCustomDue(entry,submitted,customDueMap))
            }
        }
        // Do not restore pre-submission results over any newer foreground snapshot.
        engine.replaceFromWorker(id,snapshot,assignments);Result.success()
    }catch(_:Exception){Result.retry()} }
}
