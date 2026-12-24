package com.canvas.sjtu.mobile

import android.content.Context
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

/** Fixed content keeps course names and learning questions off the lock screen. */
object AiReplyNotifications {
    fun show(context:Context,args:JSONObject):JSONObject{
        val active=SecureStore(context).activeAccount()?:return JSONObject().put("posted",false).put("reason","no-account")
        val scope=JSONArray(args.getString("scope"))
        require(scope.length()==2&&scope.getString(0)==active.optString("accountId")&&scope.getString(1)==active.optString("identityId"))
        val routeScope=AndroidNotifications.scope(active)?:return JSONObject().put("posted",false).put("reason","no-account")
        val id=args.getString("conversationId");require(id.length in 1..180)
        val channel=AndroidNotifications.AI
        AndroidNotifications.prepareChannel(context,channel)
        AndroidNotifications.blockedReason(context,channel)?.let { return JSONObject().put("posted",false).put("reason",it) }
        val click=AndroidNotifications.click(context,"ai",id,routeScope)
        AndroidNotifications.manager(context).notify("ai-reply:$routeScope:$id",0,NotificationCompat.Builder(context,channel).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("AI 回答已完成").setContentText("打开学习助手继续查看").setCategory(NotificationCompat.CATEGORY_MESSAGE).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(click).setAutoCancel(true).build())
        return JSONObject().put("posted",true)
    }
}
