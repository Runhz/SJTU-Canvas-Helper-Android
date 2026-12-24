package com.canvas.sjtu.mobile

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

object SandboxMaintenance {
    const val MAX_WORKSPACE_BYTES = 1_073_741_824L // 1 GB
    const val MAX_SINGLE_FILE_BYTES = 104_857_600L // 100 MB
    const val LRU_TRIGGER_BYTES = 858_993_459L // 80% (~819 MB)
    const val LRU_TARGET_BYTES = 751_619_276L // 70% (~717 MB)
    const val PROTECT_RECENT_MS = 24L * 3600L * 1000L

    private const val PREFS_NAME = "yansi-sandbox-prefs"
    private const val KEY_RETENTION_DAYS = "retention_days"
    private const val KEY_PINNED_PATHS = "pinned_paths"
    private const val KEY_LINKED_FOLDERS = "linked_folders"
    private const val KEY_LAST_CLEANUP_AT = "last_cleanup_at"
    private const val KEY_LAST_CLEANUP_REMOVED = "last_cleanup_removed"
    private const val KEY_LAST_CLEANUP_FREED = "last_cleanup_freed"
    private const val WORK_NAME = "yansi-sandbox-cleanup"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun schedulePeriodic(context: Context) {
        runCatching {
            val req = PeriodicWorkRequestBuilder<SandboxCleanupWorker>(24, TimeUnit.HOURS).build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }
    }

    fun getRetentionDays(context: Context): Int {
        val raw = prefs(context).getInt(KEY_RETENTION_DAYS, 7)
        return if (raw in setOf(3, 7, 14, 30)) raw else 7
    }

    fun setRetentionDays(context: Context, days: Int) {
        val normalized = if (days in setOf(3, 7, 14, 30)) days else 7
        prefs(context).edit().putInt(KEY_RETENTION_DAYS, normalized).apply()
    }

    fun getPinnedPaths(context: Context): MutableSet<String> {
        val out = LinkedHashSet<String>()
        val raw = prefs(context).getString(KEY_PINNED_PATHS, "[]") ?: "[]"
        runCatching {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val item = arr.optString(i, "").trim()
                if (item.isNotEmpty()) out.add(item)
            }
        }
        return out
    }

    fun setPinnedPaths(context: Context, paths: Collection<String>) {
        val arr = JSONArray()
        paths.map { it.trim() }.filter { it.isNotEmpty() }.distinct().take(200).forEach { arr.put(it) }
        prefs(context).edit().putString(KEY_PINNED_PATHS, arr.toString()).apply()
    }

    fun getLinkedFolders(context: Context): JSONArray {
        val raw = prefs(context).getString(KEY_LINKED_FOLDERS, "[]") ?: "[]"
        return runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    fun addLinkedFolder(context: Context, id: String, label: String, treeUri: String): JSONArray {
        val current = getLinkedFolders(context)
        val next = JSONArray()
        for (i in 0 until current.length()) {
            val obj = current.optJSONObject(i) ?: continue
            if (obj.optString("treeUri") != treeUri && obj.optString("id") != id) {
                next.put(obj)
            }
        }
        next.put(
            JSONObject()
                .put("id", id)
                .put("label", label)
                .put("treeUri", treeUri),
        )
        prefs(context).edit().putString(KEY_LINKED_FOLDERS, next.toString()).apply()
        return next
    }

    fun removeLinkedFolder(context: Context, id: String): Pair<String?, JSONArray> {
        val current = getLinkedFolders(context)
        val next = JSONArray()
        var removedUri: String? = null
        for (i in 0 until current.length()) {
            val obj = current.optJSONObject(i) ?: continue
            if (obj.optString("id") == id) {
                removedUri = obj.optString("treeUri", "").ifBlank { null }
            } else {
                next.put(obj)
            }
        }
        prefs(context).edit().putString(KEY_LINKED_FOLDERS, next.toString()).apply()
        return removedUri to next
    }

    fun lastCleanupSummary(context: Context): JSONObject {
        val p = prefs(context)
        return JSONObject()
            .put("lastCleanupAt", p.getLong(KEY_LAST_CLEANUP_AT, 0L))
            .put("lastRemovedFiles", p.getInt(KEY_LAST_CLEANUP_REMOVED, 0))
            .put("lastFreedBytes", p.getLong(KEY_LAST_CLEANUP_FREED, 0L))
    }

    private fun isPathPinned(zone: String, rel: String, pinned: Set<String>): Boolean {
        if (pinned.isEmpty()) return false
        val candidates = when (zone) {
            "work" -> listOf("/workspace/$rel", "/work/$rel")
            "out" -> listOf("/workspace/out/$rel", "/out/$rel")
            else -> listOf("/workspace/imported/$rel", "/in/imported/$rel")
        }
        return candidates.any { pinned.contains(it) }
    }

    private data class CandidateFile(
        val file: File,
        val zone: String,
        val rel: String,
        val size: Long,
        val lastModified: Long,
        val pinned: Boolean,
    )

    fun runCleanup(context: Context, forceAllTemp: Boolean = false): JSONObject {
        val baseDir = File(context.filesDir, "agent_sandbox")
        val now = System.currentTimeMillis()
        val retentionDays = getRetentionDays(context)
        val retentionCutoff = now - retentionDays.toLong() * 24L * 3600L * 1000L
        val recentGuardCutoff = now - PROTECT_RECENT_MS
        val pinned = getPinnedPaths(context)

        var removedFiles = 0
        var freedBytes = 0L
        val candidates = ArrayList<CandidateFile>()

        if (baseDir.isDirectory) {
            baseDir.listFiles()?.forEach { accountDir ->
                if (!accountDir.isDirectory) return@forEach
                for (zone in listOf("work", "out", "imported")) {
                    val zoneDir = File(accountDir, zone)
                    if (!zoneDir.isDirectory) continue
                    val zoneCanonical = zoneDir.canonicalFile
                    zoneDir.walkTopDown().forEach { f ->
                        if (!f.isFile) return@forEach
                        val sz = f.length()
                        val lm = f.lastModified()
                        val staleTemp = f.name.endsWith(".tmp") && (forceAllTemp || lm < now - 3600_000L)
                        if (staleTemp) {
                            if (f.delete()) {
                                removedFiles++
                                freedBytes += sz
                            }
                            return@forEach
                        }
                        val rel = f.canonicalPath.removePrefix(zoneCanonical.path + File.separator).replace('\\', '/')
                        val isPinned = isPathPinned(zone, rel, pinned)
                        // Final outputs and imported user files are never removed by
                        // background cleanup. A manual cleanup only trims old,
                        // unprotected intermediate files under /workspace itself.
                        val expiredIntermediate = forceAllTemp
                            && zone == "work"
                            && !isPinned
                            && lm < retentionCutoff
                            && lm < recentGuardCutoff
                        if (expiredIntermediate) {
                            if (f.delete()) {
                                removedFiles++
                                freedBytes += sz
                                return@forEach
                            }
                        }
                        candidates.add(CandidateFile(f, zone, rel, sz, lm, isPinned))
                    }
                }
                // Prune empty nested subdirectories inside work/ and out/.
                for (zone in listOf("work", "out")) {
                    val zoneDir = File(accountDir, zone)
                    if (!zoneDir.isDirectory) continue
                    zoneDir.walkBottomUp().forEach { d ->
                        if (d.isDirectory && d != zoneDir && (d.listFiles()?.isEmpty() == true)) {
                            d.delete()
                        }
                    }
                }
            }
        }

        var remainingBytes = candidates.sumOf { it.size }
        if (forceAllTemp && remainingBytes > LRU_TRIGGER_BYTES) {
            val evictable = candidates
                .filter { !it.pinned && it.zone == "work" && it.lastModified < retentionCutoff && it.lastModified < recentGuardCutoff }
                .sortedBy { it.lastModified }
            for (cand in evictable) {
                if (remainingBytes <= LRU_TARGET_BYTES) break
                if (cand.file.delete()) {
                    removedFiles++
                    freedBytes += cand.size
                    remainingBytes -= cand.size
                }
            }
        }

        prefs(context).edit()
            .putLong(KEY_LAST_CLEANUP_AT, now)
            .putInt(KEY_LAST_CLEANUP_REMOVED, removedFiles)
            .putLong(KEY_LAST_CLEANUP_FREED, freedBytes)
            .apply()

        return JSONObject()
            .put("removedFiles", removedFiles)
            .put("freedBytes", freedBytes)
            .put("remainingBytes", remainingBytes)
            .put("retentionDays", retentionDays)
            .put("protectedOutputFiles", candidates.count { it.zone == "out" || it.zone == "imported" })
    }
}

class SandboxCleanupWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        SandboxMaintenance.runCleanup(applicationContext, forceAllTemp = false)
        return Result.success()
    }
}
