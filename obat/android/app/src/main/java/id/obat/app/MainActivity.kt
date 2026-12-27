package id.obat.app

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.Calendar

/** Membungkus situs Obat dalam WebView dan menyiapkan izin alarm. */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private val ui = Handler(Looper.getMainLooper())

    private var askedNotif = false
    private var askedNotifSettings = false
    private var askedFull = false
    private var askedBattery = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        web = WebView(this)
        setContentView(web)

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.userAgentString = s.userAgentString + " ObatApp/1"

        web.addJavascriptInterface(Bridge(), "ObatNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = Uri.parse(BuildConfig.APP_URL).host
                if (!request.isForMainFrame || request.url.host == host) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (ignored: Exception) {
                }
                return true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline(view)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        web.loadUrl(BuildConfig.APP_URL.trimEnd('/') + "/?device=" + Prefs.deviceId(this))
    }

    override fun onResume() {
        super.onResume()
        Thread { Sync.run(applicationContext) }.start()
        runSetup()
    }

    override fun onDestroy() {
        web.removeJavascriptInterface("ObatNative")
        web.destroy()
        super.onDestroy()
    }

    private fun showOffline(view: WebView) {
        val html = """
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
            <body style="font-family:sans-serif;background:#f6f3ec;color:#12332f;text-align:center;padding:48px 24px">
            <h2>Tidak ada internet</h2>
            <p>Alarm yang sudah terpasang tetap berbunyi sesuai jadwal terakhir.</p>
            <button style="font-size:20px;padding:14px 28px;border:0;border-radius:14px;background:#0f766e;color:#fff"
              onclick="location.href='${BuildConfig.APP_URL}'">Coba lagi</button>
            </body></html>
        """.trimIndent()
        view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    // ---------- izin ----------

    private fun resetAsked() {
        askedNotif = false
        askedNotifSettings = false
        askedFull = false
        askedBattery = false
    }

    private fun confirm(title: String, message: String, intent: Intent) {
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("Buka pengaturan") { _, _ ->
                try {
                    startActivity(intent)
                } catch (ignored: Exception) {
                }
            }
            .setNegativeButton("Nanti", null)
            .show()
    }

    /** Memeriksa izin satu per satu; berhenti pada izin pertama yang belum diberikan. */
    private fun runSetup() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            if (!askedNotif) {
                askedNotif = true
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
            }
            return
        }
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            if (!askedNotifSettings) {
                askedNotifSettings = true
                confirm(
                    "Izinkan notifikasi",
                    "Alarm obat butuh izin notifikasi agar bisa tampil dan berbunyi.",
                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
                )
            }
            return
        }
        if (Build.VERSION.SDK_INT >= 34) {
            val nm = getSystemService(NotificationManager::class.java)
            if (!nm.canUseFullScreenIntent()) {
                if (!askedFull) {
                    askedFull = true
                    confirm(
                        "Alarm di layar terkunci",
                        "Aktifkan \"Notifikasi layar penuh\" agar layar alarm muncul walau HP terkunci.",
                        Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName")),
                    )
                }
                return
            }
        }
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            if (!askedBattery) {
                askedBattery = true
                confirm(
                    "Baterai tanpa batas",
                    "Pilih \"Izinkan\" agar HP tidak menghentikan alarm obat di latar belakang.",
                    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")),
                )
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        runSetup()
    }

    // ---------- jembatan ke halaman web ----------

    inner class Bridge {
        @JavascriptInterface
        fun setDeviceId(id: String) {
            val app = applicationContext
            if (Prefs.isUuid(id) && !id.equals(Prefs.deviceId(app), ignoreCase = true)) {
                Prefs.setDeviceId(app, id)
                Thread { Sync.run(app) }.start()
            }
        }

        @JavascriptInterface
        fun sync() {
            val app = applicationContext
            Thread { Sync.run(app) }.start()
        }

        /** Dipanggil layar web saat pengguna menekan tombol: action = "taken" atau "snooze". */
        @JavascriptInterface
        fun stopAlarm(action: String) {
            val app = applicationContext
            ui.post {
                val doses = AlarmService.snapshot()
                AlarmService.stop(app)
                if (action == "snooze") {
                    for (d in doses) if (d.key != "test") Scheduler.scheduleSnooze(app, d, 10, 0)
                } else {
                    for (d in doses) Scheduler.cancelSnooze(app, d.key)
                }
            }
        }

        /** Dosis sudah diminum (dari layar web): batalkan alarm tunda yang masih menunggu. */
        @JavascriptInterface
        fun doseTaken(name: String, time: String) {
            val app = applicationContext
            ui.post { AlarmService.remove(app, name, time) }
            Thread { Scheduler.cancelSnoozeFor(app, name, time) }.start()
        }

        @JavascriptInterface
        fun testAlarm() {
            val app = applicationContext
            val c = Calendar.getInstance()
            val now = String.format(java.util.Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
            ui.post { AlarmService.ring(app, Dose("test", "Tes alarm", "Ini hanya uji coba", now)) }
        }

        @JavascriptInterface
        fun share(text: String) {
            ui.post {
                val send = Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, text)
                startActivity(Intent.createChooser(send, "Kirim laporan"))
            }
        }

        @JavascriptInterface
        fun openSetup() {
            ui.post {
                resetAsked()
                runSetup()
            }
        }

        @JavascriptInterface
        fun status(): String {
            val app = applicationContext
            val full = if (Build.VERSION.SDK_INT >= 34) {
                app.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
            } else {
                true
            }
            val pm = app.getSystemService(Context.POWER_SERVICE) as PowerManager
            return JSONObject()
                .put("alarms", Prefs.scheduledIds(app).size)
                .put("notif", NotificationManagerCompat.from(app).areNotificationsEnabled())
                .put("fullScreen", full)
                .put("battery", pm.isIgnoringBatteryOptimizations(app.packageName))
                .toString()
        }
    }
}
