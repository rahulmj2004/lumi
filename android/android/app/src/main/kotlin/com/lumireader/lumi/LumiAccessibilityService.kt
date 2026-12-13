package com.lumireader.lumi

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.annotation.RequiresApi
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs

/**
 * Hosts the floating Lumi bubble on top of every app (TYPE_ACCESSIBILITY_OVERLAY needs no extra
 * "draw over apps" permission) and reads the selected / on-screen text when the user taps it.
 */
class LumiAccessibilityService : AccessibilityService() {

    companion object {
        var instance: LumiAccessibilityService? = null
            private set
        private const val SELECTION_TTL_MS = 2 * 60 * 1000L
        private const val MAX_SCREEN_CHARS = 6000
        private const val WATCHDOG_MS = 3000L
    }

    private lateinit var wm: WindowManager
    private val main = Handler(Looper.getMainLooper())

    private var bubble: View? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var menu: View? = null
    private var lumiInForeground = false

    /** Every few seconds: if the bubble should be on screen but isn't attached, add it again. */
    private val watchdog = object : Runnable {
        override fun run() {
            if (instance !== this@LumiAccessibilityService) return
            val attached = bubble?.isAttachedToWindow == true
            if (LumiPrefs.bubbleEnabled(this@LumiAccessibilityService) && !attached) {
                android.util.Log.w("Lumi", "Bubble missing, re-adding")
                bubble = null
                addBubble()
                updateBubbleVisibility()
            }
            main.postDelayed(this, WATCHDOG_MS)
        }
    }

    private var lastSelection: String? = null
    private var lastSelectionAt = 0L

    // ---------------------------------------------------------------- lifecycle

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        android.util.Log.i("Lumi", "Accessibility service connected")
        refreshBubble()
        main.removeCallbacks(watchdog)
        main.postDelayed(watchdog, WATCHDOG_MS)
    }

    override fun onUnbind(intent: Intent?): Boolean {
        main.removeCallbacks(watchdog)
        removeBubble()
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        main.removeCallbacks(watchdog)
        removeBubble()
        instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        when (event.eventType) {
            AccessibilityEvent.TYPE_VIEW_TEXT_SELECTION_CHANGED -> captureSelection(event)
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED,
            AccessibilityEvent.TYPE_WINDOWS_CHANGED -> {
                if (bubble == null && LumiPrefs.bubbleEnabled(this)) addBubble()
                updateBubbleVisibility()
            }
        }
    }

    /** Hide the bubble only while Lumi itself is the app on screen. */
    private fun updateBubbleVisibility() {
        val activePkg = runCatching {
            windows.firstOrNull { it.isActive && it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                ?.root?.packageName?.toString()
        }.getOrNull() ?: return
        val inLumi = activePkg == packageName
        if (inLumi != lumiInForeground) {
            lumiInForeground = inLumi
            if (inLumi) closeMenu()
        }
        val want = if (inLumi) View.GONE else View.VISIBLE
        bubble?.let { if (it.visibility != want && it.visibility != View.INVISIBLE) it.visibility = want }
    }

    private fun captureSelection(event: AccessibilityEvent) {
        if (event.packageName?.toString() == packageName) return
        val node = event.source
        var text: CharSequence? = node?.text
        var start = node?.textSelectionStart ?: -1
        var end = node?.textSelectionEnd ?: -1
        if (text == null || start < 0) {
            text = event.text.firstOrNull()
            start = event.fromIndex
            end = event.toIndex
        }
        if (text == null) return
        val s = minOf(start, end)
        val e = maxOf(start, end)
        if (s >= 0 && e > s && e <= text.length) {
            lastSelection = text.subSequence(s, e).toString().trim()
            lastSelectionAt = System.currentTimeMillis()
        }
    }

    // ---------------------------------------------------------------- bubble

    fun refreshBubble() {
        main.post {
            if (LumiPrefs.bubbleEnabled(this)) {
                if (bubble?.isAttachedToWindow != true) {
                    bubble = null
                    addBubble()
                }
                updateBubbleVisibility()
            } else {
                removeBubble()
            }
        }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    @SuppressLint("ClickableViewAccessibility")
    private fun addBubble() {
        val size = dp(58)
        val view = FrameLayout(this).apply {
            // The Lumi logo: white helping hand with the orange spark, on Lumi blue
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#2F6FED"))
                setStroke(dp(3), Color.WHITE)
            }
            elevation = dp(8).toFloat()
            contentDescription = "Lumi reading helper"
            addView(android.widget.ImageView(context).apply {
                setImageResource(R.drawable.lumi_logo_mark)
                scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
                setPadding(dp(5), dp(5), dp(5), dp(5))
            }, FrameLayout.LayoutParams(size, size))
        }

        val metrics = resources.displayMetrics
        val saved = LumiPrefs.bubblePos(this)
        val params = WindowManager.LayoutParams(
            size, size,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = saved?.first ?: (metrics.widthPixels - size - dp(6))
            y = saved?.second ?: (metrics.heightPixels * 0.4).toInt()
        }

        val slop = ViewConfiguration.get(this).scaledTouchSlop
        var downX = 0f
        var downY = 0f
        var startX = 0
        var startY = 0
        var dragging = false

        view.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = ev.rawX; downY = ev.rawY
                    startX = params.x; startY = params.y
                    dragging = false
                    v.animate().scaleX(0.9f).scaleY(0.9f).setDuration(80).start()
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = ev.rawX - downX
                    val dy = ev.rawY - downY
                    if (!dragging && (abs(dx) > slop || abs(dy) > slop)) {
                        dragging = true
                        closeMenu()
                    }
                    if (dragging) {
                        params.x = startX + dx.toInt()
                        params.y = startY + dy.toInt()
                        wm.updateViewLayout(v, params)
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(80).start()
                    if (dragging) {
                        // Snap to the nearest screen edge.
                        val w = resources.displayMetrics.widthPixels
                        params.x = if (params.x + size / 2 < w / 2) dp(6) else w - size - dp(6)
                        params.y = params.y.coerceIn(dp(24), resources.displayMetrics.heightPixels - size - dp(24))
                        wm.updateViewLayout(v, params)
                        LumiPrefs.saveBubblePos(this, params.x, params.y)
                    } else if (ev.actionMasked == MotionEvent.ACTION_UP) {
                        toggleMenu()
                    }
                }
            }
            true
        }

        if (lumiInForeground) view.visibility = View.GONE
        try {
            wm.addView(view, params)
        } catch (e: Exception) {
            android.util.Log.e("Lumi", "Could not add bubble", e)
            return
        }
        android.util.Log.i("Lumi", "Bubble added")
        bubble = view
        bubbleParams = params
    }

    private fun removeBubble() {
        closeMenu()
        bubble?.let { runCatching { wm.removeView(it) } }
        bubble = null
        bubbleParams = null
    }

    // ---------------------------------------------------------------- menu

    private fun toggleMenu() {
        if (menu != null) closeMenu() else openMenu()
    }

    private fun closeMenu() {
        menu?.let { runCatching { wm.removeView(it) } }
        menu = null
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun openMenu() {
        val bp = bubbleParams ?: return
        val width = dp(236)

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), dp(10), dp(8), dp(8))
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(Color.parseColor("#FFFDF7"))
                setStroke(dp(1), Color.parseColor("#E4DDF7"))
            }
            elevation = dp(12).toFloat()
        }
        card.addView(TextView(this).apply {
            text = "Lumi"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#2F6FED"))
            setPadding(dp(10), 0, dp(10), dp(6))
        })

        val selectionFresh = lastSelection != null &&
            System.currentTimeMillis() - lastSelectionAt < SELECTION_TTL_MS
        card.addView(menuItem("📖", if (selectionFresh) "Simplify selected text" else "Simplify this screen") {
            closeMenu(); readText()
        })
        card.addView(menuItem("📸", "Scan screen (images, PDFs)") { closeMenu(); scanScreen() })
        card.addView(menuItem("✨", "Open Lumi") { closeMenu(); launch(mapOf()) })
        card.addView(menuItem("✕", "Hide bubble") {
            closeMenu()
            LumiPrefs.setBubbleEnabled(this, false)
            removeBubble()
            toast("Bubble hidden. Turn it back on in the Lumi app.")
        })

        val screenW = resources.displayMetrics.widthPixels
        val bubbleSize = bp.width
        val onRight = bp.x + bubbleSize / 2 > screenW / 2
        val params = WindowManager.LayoutParams(
            width, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = if (onRight) bp.x - width - dp(8) else bp.x + bubbleSize + dp(8)
            y = bp.y
        }
        card.setOnTouchListener { _, ev ->
            if (ev.actionMasked == MotionEvent.ACTION_OUTSIDE) closeMenu()
            false
        }
        wm.addView(card, params)
        menu = card
    }

    private fun menuItem(icon: String, label: String, onClick: () -> Unit) = TextView(this).apply {
        text = "$icon   $label"
        textSize = 16f
        setTextColor(Color.parseColor("#1F1B2E"))
        setPadding(dp(12), dp(12), dp(12), dp(12))
        background = GradientDrawable().apply {
            cornerRadius = dp(12).toFloat()
            setColor(Color.TRANSPARENT)
        }
        setOnClickListener { onClick() }
    }

    // ---------------------------------------------------------------- actions

    private fun readText() {
        val fresh = System.currentTimeMillis() - lastSelectionAt < SELECTION_TTL_MS
        val selection = lastSelection?.takeIf { fresh && it.isNotBlank() }
        val text = selection ?: collectScreenText()
        if (text.isBlank()) {
            toast("No text found here. Try \"Scan screen\".")
            return
        }
        lastSelection = null
        launch(mapOf(
            MainActivity.EXTRA_TYPE to "text",
            MainActivity.EXTRA_TEXT to text,
            MainActivity.EXTRA_SOURCE to if (selection != null) "selection" else "screen",
        ))
    }

    /** Text of the app window the user is looking at (not Lumi's own overlay). */
    private fun collectScreenText(): String {
        val roots = mutableListOf<AccessibilityNodeInfo>()
        runCatching {
            windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                .mapNotNull { it.root }
                .filter { it.packageName?.toString() != packageName }
                .let { roots.addAll(it) }
        }
        if (roots.isEmpty()) rootInActiveWindow?.let { roots.add(it) }

        val seen = LinkedHashSet<String>()
        fun walk(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || depth > 60 || seen.sumOf { it.length } > MAX_SCREEN_CHARS) return
            if (n.isVisibleToUser) {
                val t = (n.text ?: n.contentDescription)?.toString()?.trim()
                if (!t.isNullOrEmpty() && t.length > 1) seen.add(t)
            }
            for (i in 0 until n.childCount) walk(n.getChild(i), depth + 1)
        }
        roots.forEach { walk(it, 0) }
        return seen.joinToString("\n").take(MAX_SCREEN_CHARS)
    }

    private fun scanScreen() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            toast("Screen scan needs Android 11 or newer.")
            return
        }
        captureScreen()
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun captureScreen() {
        bubble?.visibility = View.INVISIBLE
        // Wait a frame so the bubble/menu are not in the screenshot.
        main.postDelayed({
            takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    val file = runCatching {
                        val hw = Bitmap.wrapHardwareBuffer(result.hardwareBuffer, result.colorSpace)
                        val bmp = hw?.copy(Bitmap.Config.ARGB_8888, false)
                        result.hardwareBuffer.close()
                        val f = File(cacheDir, "lumi_scan_${System.currentTimeMillis()}.png")
                        FileOutputStream(f).use { bmp?.compress(Bitmap.CompressFormat.PNG, 100, it) }
                        f
                    }.getOrNull()
                    bubble?.visibility = View.VISIBLE
                    if (file == null) toast("Couldn't capture the screen.") else launch(mapOf(
                        MainActivity.EXTRA_TYPE to "image",
                        MainActivity.EXTRA_IMAGE to file.absolutePath,
                        MainActivity.EXTRA_SOURCE to "scan",
                    ))
                }

                override fun onFailure(errorCode: Int) {
                    bubble?.visibility = View.VISIBLE
                    toast("This app blocks screenshots (code $errorCode).")
                }
            })
        }, 250)
    }

    private fun launch(extras: Map<String, String>) {
        startActivity(Intent(this, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
            extras.forEach { (k, v) -> putExtra(k, v) }
        })
    }

    private fun toast(msg: String) = main.post { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
}
