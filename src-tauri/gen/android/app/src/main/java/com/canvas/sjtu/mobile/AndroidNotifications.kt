package com.canvas.sjtu.mobile

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import org.json.JSONObject

internal object AndroidNotifications {
    const val DEADLINES = "assignments"
    const val AI = "ai-replies"
    const val FOCUS = "focus-timer"
    private const val OPEN = "com.canvas.sjtu.mobile.OPEN_NOTIFICATION"
    private fun alias(context: Context) = "${context.packageName}.NotificationTarget"

    fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)!!
    fun runtimeGranted(context: Context) = Build.VERSION.SDK_INT < 33 ||
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun channel(context: Context, id: String): String {
        val channel = manager(context).getNotificationChannel(id) ?: return "not-created"
        val blockedGroup = channel.group?.let { manager(context).getNotificationChannelGroup(it)?.isBlocked } == true
        return if (blockedGroup || channel.importance == NotificationManager.IMPORTANCE_NONE) "blocked" else "enabled"
    }

    fun prepareChannel(context: Context, id: String) {
        val title = when (id) {
            DEADLINES -> "作业截止提醒"
            FOCUS -> "专注计时提醒"
            else -> "AI 回答完成"
        }
        manager(context).createNotificationChannel(NotificationChannel(id, title, NotificationManager.IMPORTANCE_HIGH).apply {
            if (id == AI || id == FOCUS) enableVibration(true)
        })
    }

    fun blockedReason(context: Context, id: String): String? = when {
        !runtimeGranted(context) -> "permission-denied"
        !manager(context).areNotificationsEnabled() -> "app-blocked"
        channel(context, id) == "blocked" -> "channel-blocked"
        else -> null
    }

    fun status(context: Context): JSONObject {
        val account = SecureStore(context).activeAccount()
        return JSONObject()
            .put("permissionGranted", runtimeGranted(context))
            .put("appEnabled", manager(context).areNotificationsEnabled())
            .put("deadlineChannel", channel(context, DEADLINES))
            .put("aiChannel", channel(context, AI))
            .put("deadline", ReminderEngine(context).scheduleStatus(account?.optString("accountId"), account?.optString("identityId")))
    }

    data class Target(val kind: String, val id: String, val scope: String) {
        fun json() = JSONObject().put("kind", kind).put("id", id)
    }

    fun scope(account: JSONObject): String? {
        val id = account.optString("accountId"); val identity = account.optString("identityId")
        if (id.isBlank() || identity.isBlank()) return null
        return accountHash("${id.length}:$id$identity")
    }

    fun click(context: Context, kind: String, id: String, scope: String): PendingIntent {
        val route = Uri.Builder().scheme("canvas-notification").authority("open").appendPath(kind).appendPath(id).appendPath(scope).build()
        val intent = Intent(OPEN, route).setClassName(context, alias(context))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
    }

    fun target(context: Context, intent: Intent): Target? {
        // The notification can enter through the non-exported alias only, not the launcher component.
        if (intent.component?.className != alias(context) || intent.action != OPEN) return null
        val route = intent.data ?: return null
        val parts = route.pathSegments
        if (route.scheme != "canvas-notification" || route.authority != "open" || parts.size != 3) return null
        val (kind, id, scope) = parts
        if (kind == "assignment" && !Regex("[0-9]+:[0-9]+").matches(id)) return null
        if (kind == "ai" && id.length !in 1..180) return null
        if (kind !in listOf("assignment", "ai") || !Regex("[a-f0-9]{32}").matches(scope)) return null
        return Target(kind, id, scope)
    }
}
