package com.canvas.sjtu.mobile

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

class FocusTimerEngine(private val context: Context) {
    private val prefs = context.getSharedPreferences("canvas-focus-timer", Context.MODE_PRIVATE)
    private val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private companion object {
        val lock = Any()
        fun key(scope: String) = "focus:$scope"
        // The WebView passes JSON.stringify([accountId, identityId]) as its account scope.
        fun webScope(account: JSONObject): String? {
            val id = account.optString("accountId")
            val identity = account.optString("identityId")
            if (id.isBlank()) return null
            return JSONArray().put(id).put(identity).toString()
        }
        fun matches(account: JSONObject, scope: String) =
            webScope(account) == scope || AndroidNotifications.scope(account) == scope
    }

    private fun pending(scope: String): PendingIntent? = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, FocusTimerReceiver::class.java).setAction(key(scope)),
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun cancelLocked(scope: String) {
        pending(scope)?.let {
            alarm.cancel(it)
            it.cancel()
        }
    }

    private fun cancelStoredLocked() {
        prefs.getString("scope", null)?.let(::cancelLocked)
        prefs.edit().clear().apply()
    }

    fun schedule(scope: String, endAt: Long) = synchronized(lock) {
        val active = SecureStore(context).activeAccount() ?: error("No active account")
        require(matches(active, scope)) { "账号已切换，未安排专注提醒" }
        val now = System.currentTimeMillis()
        require(endAt > now + 1000 && endAt <= now + 6L * 60 * 60 * 1000) { "专注时长无效" }
        cancelStoredLocked()
        val intent = Intent(context, FocusTimerReceiver::class.java)
            .setAction(key(scope))
            .putExtra("scope", scope)
            .putExtra("endAt", endAt)
        val pending = PendingIntent.getBroadcast(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, pending)
        prefs.edit().putString("scope", scope).putLong("endAt", endAt).apply()
    }

    fun cancel(scope: String) = synchronized(lock) {
        if (prefs.getString("scope", null) == scope) cancelStoredLocked()
        else cancelLocked(scope)
    }

    fun clearForAccount(accountId: String) = synchronized(lock) {
        val active = SecureStore(context).activeAccount()
        if (active == null || active.optString("accountId") == accountId) cancelStoredLocked()
    }

    fun restore() = synchronized(lock) {
        val scope = prefs.getString("scope", null) ?: return@synchronized
        val endAt = prefs.getLong("endAt", 0)
        val active = SecureStore(context).activeAccount()
        if (active == null || !matches(active, scope) || endAt <= System.currentTimeMillis()) {
            cancelStoredLocked()
            return@synchronized
        }
        schedule(scope, endAt)
    }

    fun notifyFinished(intent: Intent) = synchronized(lock) {
        val scope = intent.getStringExtra("scope") ?: return@synchronized
        val endAt = intent.getLongExtra("endAt", 0)
        if (prefs.getString("scope", null) != scope || prefs.getLong("endAt", -1) != endAt) return@synchronized
        cancelStoredLocked()
        val active = SecureStore(context).activeAccount() ?: return@synchronized
        if (!matches(active, scope)) return@synchronized
        val channel = AndroidNotifications.FOCUS
        AndroidNotifications.prepareChannel(context, channel)
        if (AndroidNotifications.blockedReason(context, channel) != null) return@synchronized
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(
                context,
                key(scope).hashCode(),
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
        val content = "这一轮专注已结束，起来活动一下，再决定是否继续。"
        AndroidNotifications.manager(context).notify(
            key(scope).hashCode(),
            NotificationCompat.Builder(context, channel)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("专注完成")
                .setContentText(content)
                .setStyle(NotificationCompat.BigTextStyle().bigText(content))
                .setContentIntent(launch)
                .setAutoCancel(true)
                .build(),
        )
    }
}

class FocusTimerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            FocusTimerEngine(context).notifyFinished(intent)
        } catch (_: Exception) {
            // Never expose account details in system logs.
        }
    }
}
