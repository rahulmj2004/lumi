package com.lumireader.lumi

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Adds "Simplify with Lumi", "Remind me (Lumi)" and "Show as pictures (Lumi)" to the text-selection
 * menu of every app (Chrome, PDFs, messages). The two extra entries are aliases of this activity.
 */
class ProcessTextActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
        if (!text.isNullOrBlank()) {
            startActivity(Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                val alias = intent.component?.className.orEmpty()
                putExtra(MainActivity.EXTRA_TYPE, when {
                    alias.endsWith("RemindTextAlias") -> "remind"
                    alias.endsWith("PicturesTextAlias") -> "pictures"
                    else -> "text"
                })
                putExtra(MainActivity.EXTRA_TEXT, text)
                putExtra(MainActivity.EXTRA_SOURCE, "menu")
            })
        }
        finish()
    }
}
