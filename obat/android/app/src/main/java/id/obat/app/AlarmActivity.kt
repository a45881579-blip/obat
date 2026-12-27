package id.obat.app

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** Layar alarm merah yang tampil di atas layar kunci. */
class AlarmActivity : AppCompatActivity() {

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var listView: TextView

    private val tick = object : Runnable {
        override fun run() {
            if (!AlarmService.isRinging()) {
                finish()
                return
            }
            refresh()
            handler.postDelayed(this, 1000)
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD,
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFFE5484D.toInt())
            setPadding(dp(24), dp(32), dp(24), dp(32))
        }

        val icon = TextView(this).apply {
            text = "💊"
            textSize = 72f
            gravity = Gravity.CENTER
        }
        val title = TextView(this).apply {
            text = "SAATNYA\nMINUM OBAT"
            textSize = 34f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        listView = TextView(this).apply {
            textSize = 22f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(0, dp(20), 0, dp(24))
        }

        val btnParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(76),
        ).apply { topMargin = dp(12) }

        val taken = Button(this).apply {
            text = "✔  SUDAH MINUM"
            textSize = 22f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(0xFF15803D.toInt())
                cornerRadius = dp(18).toFloat()
            }
            setOnClickListener {
                AlarmActions.taken(this@AlarmActivity)
                finish()
            }
        }
        val snooze = Button(this).apply {
            text = "Tunda 10 menit"
            textSize = 18f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.TRANSPARENT)
                setStroke(dp(2), Color.WHITE)
                cornerRadius = dp(18).toFloat()
            }
            setOnClickListener {
                AlarmActions.snooze(this@AlarmActivity)
                finish()
            }
        }

        root.addView(icon)
        root.addView(title)
        root.addView(listView)
        root.addView(taken, btnParams)
        root.addView(snooze, btnParams)

        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(
                root,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
            )
        }
        setContentView(scroll)
        refresh()
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(tick)
        handler.post(tick)
    }

    override fun onPause() {
        handler.removeCallbacks(tick)
        super.onPause()
    }

    private fun refresh() {
        listView.text = AlarmService.snapshot().joinToString("\n\n") { d ->
            val note = if (d.note.isBlank()) "" else "\n${d.note}"
            "${d.name}$note\njam ${d.time}"
        }
    }
}
