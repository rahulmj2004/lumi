package com.lumireader.lumi

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.provider.Settings
import java.io.File
import java.util.concurrent.Executors
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        const val EXTRA_TYPE = "lumi_type"      // "text" | "image"
        const val EXTRA_TEXT = "lumi_text"
        const val EXTRA_IMAGE = "lumi_image"
        const val EXTRA_SOURCE = "lumi_source"  // "selection" | "screen" | "menu" | "scan"
    }

    private var channel: MethodChannel? = null
    private var pending: Map<String, String>? = null
    private var pickResult: MethodChannel.Result? = null
    private val worker = Executors.newSingleThreadExecutor()
    private val pickNoticeCode = 4107

    override fun onCreate(savedInstanceState: Bundle?) {
        pending = parse(intent)
        super.onCreate(savedInstanceState)
    }

    override fun onResume() {
        super.onResume()
        // Repair the bubble whenever the user opens Lumi (e.g. right after an app update).
        LumiAccessibilityService.instance?.refreshBubble()
    }

    /** Accessibility switch is ON in system settings (even if the service isn't running yet). */
    private fun enabledInSettings(): Boolean {
        val list = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return list.split(':').any { it.startsWith("$packageName/") }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val request = parse(intent) ?: return
        val ch = channel
        if (ch != null) ch.invokeMethod("onRequest", request) else pending = request
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "lumi/native").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "isServiceEnabled" -> result.success(LumiAccessibilityService.instance != null)
                    "isServiceEnabledInSettings" -> result.success(enabledInSettings())
                    "openAccessibilitySettings" -> {
                        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        result.success(null)
                    }
                    "isBubbleEnabled" -> result.success(LumiPrefs.bubbleEnabled(this@MainActivity))
                    "setBubbleEnabled" -> {
                        LumiPrefs.setBubbleEnabled(this@MainActivity, call.arguments as Boolean)
                        LumiAccessibilityService.instance?.refreshBubble()
                        result.success(null)
                    }
                    "pickNotice" -> {
                        pickResult?.success(null)
                        pickResult = result
                        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/pdf", "image/*"))
                        }
                        startActivityForResult(pick, pickNoticeCode)
                    }
                    "renderNotice" -> {
                        val uri = Uri.parse(call.arguments as String)
                        worker.execute {
                            try {
                                val pages = renderNotice(uri)
                                runOnUiThread { result.success(pages) }
                            } catch (e: Exception) {
                                runOnUiThread { result.error("render", e.message ?: "Could not open this file.", null) }
                            }
                        }
                    }
                    "remindersAdd" -> {
                        @Suppress("UNCHECKED_CAST")
                        val items = (call.arguments as? List<Map<*, *>>) ?: emptyList()
                        askNotificationPermission()
                        result.success(Reminders.add(this@MainActivity, items))
                    }
                    "remindersList" -> result.success(Reminders.list(this@MainActivity).map { r ->
                        mapOf("id" to r.optString("id"), "what" to r.optString("what"), "iso" to r.optString("iso"),
                            "by" to r.optString("by"), "title" to r.optString("title"), "lang" to r.optString("lang"))
                    })
                    "remindersRemove" -> {
                        Reminders.remove(this@MainActivity, call.arguments as String)
                        result.success(null)
                    }
                    "remindersTest" -> {
                        // "Try it": exactly what the person gets on the day, in 3 seconds
                        askNotificationPermission()
                        val r = Reminders.list(this@MainActivity).firstOrNull { it.optString("id") == call.arguments as String }
                        if (r != null) android.os.Handler(mainLooper).postDelayed({ Reminders.fire(this@MainActivity, org.json.JSONObject(r.toString()).put("id", "test-" + r.optString("id")), "day") }, 3000)
                        result.success(r != null)
                    }
                    "addToCalendar" -> {
                        // Opens the phone's calendar with the deadline filled in; the person saves it there.
                        val a = call.arguments as Map<*, *>
                        val p = (a["iso"] as String).split("-").map { it.toInt() }
                        val start = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")).apply { clear(); set(p[0], p[1] - 1, p[2]) }.timeInMillis
                        val i = Intent(Intent.ACTION_INSERT).setData(android.provider.CalendarContract.Events.CONTENT_URI)
                            .putExtra(android.provider.CalendarContract.Events.TITLE, a["title"] as String)
                            .putExtra(android.provider.CalendarContract.Events.DESCRIPTION, (a["note"] as? String) ?: "From Lumi")
                            .putExtra(android.provider.CalendarContract.EXTRA_EVENT_ALL_DAY, true)
                            .putExtra(android.provider.CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
                            .putExtra(android.provider.CalendarContract.EXTRA_EVENT_END_TIME, start + 86_400_000L)
                        try { startActivity(i); result.success(true) } catch (_: Exception) { result.success(false) }
                    }
                    "takePendingRequest" -> {
                        result.success(pending)
                        pending = null
                    }
                    else -> result.notImplemented()
                }
            }
        }
    }

    private fun askNotificationPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 4108)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != pickNoticeCode) return
        val r = pickResult ?: return
        pickResult = null
        r.success(if (resultCode == Activity.RESULT_OK) data?.data?.toString() else null)
    }

    /**
     * Turns a notice into page images for on-device text recognition:
     * every page of a PDF (up to 10), or the picture itself.
     */
    private fun renderNotice(uri: Uri): List<String> {
        val dir = File(cacheDir, "notice").apply { deleteRecursively(); mkdirs() }
        val mime = contentResolver.getType(uri) ?: ""
        val src = File(dir, "source")
        contentResolver.openInputStream(uri)?.use { input -> src.outputStream().use { input.copyTo(it) } }
            ?: throw IllegalStateException("Could not open this file.")
        val isPdf = mime == "application/pdf" || src.inputStream().use { s ->
            val head = ByteArray(5); s.read(head) == 5 && String(head) == "%PDF-"
        }
        if (!isPdf) {
            val img = File(dir, "page0.jpg")
            src.renameTo(img)
            return listOf(img.absolutePath)
        }
        val pages = mutableListOf<String>()
        ParcelFileDescriptor.open(src, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
            PdfRenderer(fd).use { pdf ->
                for (i in 0 until minOf(pdf.pageCount, 10)) {
                    pdf.openPage(i).use { page ->
                        // about 200 dpi, enough for small print, capped for memory
                        val scale = minOf(2200f / page.width, 2.8f)
                        val bmp = Bitmap.createBitmap((page.width * scale).toInt(), (page.height * scale).toInt(), Bitmap.Config.ARGB_8888)
                        bmp.eraseColor(Color.WHITE)
                        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        val out = File(dir, "page$i.jpg")
                        out.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 90, it) }
                        bmp.recycle()
                        pages.add(out.absolutePath)
                    }
                }
            }
        }
        return pages
    }

    private fun parse(intent: Intent?): Map<String, String>? {
        // A PDF or picture shared or opened from another app (WhatsApp, Files, Gmail…)
        if (intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_VIEW) {
            @Suppress("DEPRECATION")
            val uri = if (intent.action == Intent.ACTION_SEND) intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) else intent.data
            if (uri != null) {
                intent.action = Intent.ACTION_MAIN // don't replay it on relaunch
                return mapOf("type" to "notice", "uri" to uri.toString(), "source" to "shared")
            }
        }
        val type = intent?.getStringExtra(EXTRA_TYPE) ?: return null
        val map = mutableMapOf("type" to type)
        intent.getStringExtra(EXTRA_TEXT)?.let { map["text"] = it }
        intent.getStringExtra(EXTRA_IMAGE)?.let { map["image"] = it }
        intent.getStringExtra(EXTRA_SOURCE)?.let { map["source"] = it }
        // Consume so a config change / relaunch doesn't replay it.
        intent.removeExtra(EXTRA_TYPE)
        return map
    }
}
