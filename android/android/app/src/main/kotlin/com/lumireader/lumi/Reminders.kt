package com.lumireader.lumi

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.speech.tts.TextToSpeech
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale
import java.util.UUID

/**
 * "Remember for me": deadline reminders at 9:00 the day before and at 9:00 on the last day.
 * Stored in Lumi's own preferences so they survive restarts (BootReceiver schedules them again).
 * Uses inexact alarms, so no special alarm permission is needed.
 */
object Reminders {
    private const val PREFS = "lumi_reminders"
    private const val KEY = "list"
    const val CHANNEL = "lumi_reminders"

    fun list(ctx: Context): List<JSONObject> {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]") ?: "[]"
        val arr = JSONArray(raw)
        return (0 until arr.length()).map { arr.getJSONObject(it) }.sortedBy { it.optString("iso") }
    }

    private fun save(ctx: Context, items: List<JSONObject>) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, JSONArray(items).toString()).apply()
    }

    private fun at9(iso: String, daysBefore: Int): Long? {
        val p = iso.split("-").mapNotNull { it.toIntOrNull() }
        if (p.size != 3) return null
        return Calendar.getInstance().apply {
            set(p[0], p[1] - 1, p[2], 9, 0, 0)
            set(Calendar.MILLISECOND, 0)
            add(Calendar.DAY_OF_MONTH, -daysBefore)
        }.timeInMillis
    }

    /** Adds reminders ({what, iso, by, title, lang}); returns how many are now set. */
    fun add(ctx: Context, items: List<Map<*, *>>): Int {
        val all = list(ctx).toMutableList()
        var added = 0
        for (it in items) {
            val iso = it["iso"] as? String ?: continue
            val what = (it["what"] as? String)?.take(200) ?: continue
            val day = at9(iso, 0) ?: continue
            if (day < System.currentTimeMillis() - 86_400_000L) continue
            if (all.any { r -> r.optString("iso") == iso && r.optString("what") == what }) { added++; continue }
            val r = JSONObject()
                .put("id", UUID.randomUUID().toString())
                .put("what", what)
                .put("iso", iso)
                .put("by", (it["by"] as? String ?: "").take(60))
                .put("title", (it["title"] as? String ?: "").take(100))
                .put("lang", it["lang"] as? String ?: "en")
            all.add(r)
            schedule(ctx, r)
            added++
        }
        save(ctx, all)
        return added
    }

    fun remove(ctx: Context, id: String) {
        save(ctx, list(ctx).filter { it.optString("id") != id })
        for (kind in listOf("before", "day")) {
            alarms(ctx).cancel(pending(ctx, id, kind, PendingIntent.FLAG_NO_CREATE) ?: continue)
        }
    }

    fun scheduleAll(ctx: Context) = list(ctx).forEach { schedule(ctx, it) }

    private fun alarms(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun pending(ctx: Context, id: String, kind: String, flag: Int = PendingIntent.FLAG_UPDATE_CURRENT): PendingIntent? =
        PendingIntent.getBroadcast(
            ctx, (id + kind).hashCode(),
            Intent(ctx, ReminderReceiver::class.java).putExtra("id", id).putExtra("kind", kind),
            flag or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun schedule(ctx: Context, r: JSONObject) {
        for ((kind, before) in listOf("before" to 1, "day" to 0)) {
            val at = at9(r.optString("iso"), before) ?: continue
            if (at <= System.currentTimeMillis()) continue
            val pi = pending(ctx, r.optString("id"), kind) ?: continue
            if (Build.VERSION.SDK_INT >= 23) alarms(ctx).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else alarms(ctx).set(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    private val TEXT = mapOf(
        "en" to Triple("Lumi reminder", "Today is the last day to: %s", "Tomorrow is the last day to: %s"),
        "ml" to Triple("Lumi ഓർമ്മപ്പെടുത്തൽ", "ഇന്നാണ് അവസാന ദിവസം: %s", "നാളെയാണ് അവസാന ദിവസം: %s"),
        "hi" to Triple("Lumi रिमाइंडर", "आज आखिरी दिन है: %s", "कल आखिरी दिन है: %s"),
        "ta" to Triple("Lumi நினைவூட்டல்", "இன்றே கடைசி நாள்: %s", "நாளையே கடைசி நாள்: %s"),
    )

    fun message(r: JSONObject, kind: String): Pair<String, String> {
        val t = TEXT[r.optString("lang")] ?: TEXT.getValue("en")
        return t.first to String.format(if (kind == "day") t.second else t.third, r.optString("what"))
    }

    /** Shows the reminder: a notification that vibrates and lights up, then reads it aloud. */
    fun fire(ctx: Context, r: JSONObject, kind: String, done: (() -> Unit)? = null) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Deadline reminders", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Reminders for deadlines you saved in Lumi"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 600)
                enableLights(true)
                lightColor = 0xFFF28C28.toInt()
            })
        }
        val (title, text) = message(r, kind)
        val open = PendingIntent.getActivity(
            ctx, 7, Intent(ctx, MainActivity::class.java)
                .putExtra(MainActivity.EXTRA_TYPE, "reminders")
                .putExtra(MainActivity.EXTRA_SOURCE, "reminder")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        @Suppress("DEPRECATION")
        val b = if (Build.VERSION.SDK_INT >= 26) android.app.Notification.Builder(ctx, CHANNEL) else android.app.Notification.Builder(ctx)
        b.setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF2F6FED.toInt())
            .setContentTitle("⏰ $title")
            .setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text + if (r.optString("title").isNotEmpty()) "\n${r.optString("title")}" else ""))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(android.app.Notification.CATEGORY_REMINDER)
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < 26) b.setPriority(android.app.Notification.PRIORITY_HIGH).setVibrate(longArrayOf(0, 600, 300, 600)).setLights(0xFFF28C28.toInt(), 800, 800)
        try { nm.notify(r.optString("id").hashCode() + kind.hashCode(), b.build()) } catch (_: SecurityException) {}
        speak(ctx, text, r.optString("lang"), done)
    }

    private fun speak(ctx: Context, text: String, lang: String, done: (() -> Unit)?) {
        var tts: TextToSpeech? = null
        tts = TextToSpeech(ctx.applicationContext) { status ->
            val t = tts
            if (status != TextToSpeech.SUCCESS || t == null) { done?.invoke(); return@TextToSpeech }
            val loc = when (lang) { "ml" -> Locale("ml", "IN"); "hi" -> Locale("hi", "IN"); "ta" -> Locale("ta", "IN"); else -> Locale.getDefault() }
            if (t.isLanguageAvailable(loc) >= TextToSpeech.LANG_AVAILABLE) t.language = loc
            t.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) { t.shutdown(); done?.invoke() }
                @Deprecated("Deprecated in Java")
                override fun onError(id: String?) { t.shutdown(); done?.invoke() }
            })
            t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lumi-reminder")
        }
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val kind = intent.getStringExtra("kind") ?: "day"
        val r = Reminders.list(ctx).firstOrNull { it.optString("id") == id } ?: return
        val result = goAsync()
        Reminders.fire(ctx, r, kind) {
            if (kind == "day") Reminders.remove(ctx, id)
            result.finish()
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Reminders.scheduleAll(ctx)
    }
}
