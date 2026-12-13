package com.lumireader.lumi

import android.content.Context

object LumiPrefs {
    private fun prefs(c: Context) = c.getSharedPreferences("lumi_native", Context.MODE_PRIVATE)

    fun bubbleEnabled(c: Context) = prefs(c).getBoolean("bubble", true)
    fun setBubbleEnabled(c: Context, on: Boolean) = prefs(c).edit().putBoolean("bubble", on).apply()

    fun bubblePos(c: Context): Pair<Int, Int>? {
        val p = prefs(c)
        if (!p.contains("bx")) return null
        return p.getInt("bx", 0) to p.getInt("by", 0)
    }
    fun saveBubblePos(c: Context, x: Int, y: Int) = prefs(c).edit().putInt("bx", x).putInt("by", y).apply()
}
