package id.obat.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.Locale

private fun alarmAttrs(): AudioAttributes =
    AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

/**
 * Layanan latar depan yang membunyikan sirene di jalur ALARM pada volume maksimal,
 * getar, dan ucapan "Saatnya minum obat" sampai pengguna menekan tombol.
 */
class AlarmService : Service() {

    companion object {
        const val CHANNEL = "obat_alarm"
        const val NOTIF_ID = 4242

        // Hanya diakses dari thread utama.
        private val ringing = LinkedHashMap<String, Dose>()

        fun snapshot(): List<Dose> = ArrayList(ringing.values)
        fun isRinging(): Boolean = ringing.isNotEmpty()

        fun ring(ctx: Context, d: Dose) {
            val i = Intent(ctx, AlarmService::class.java)
                .putExtra(Scheduler.X_KEY, d.key)
                .putExtra(Scheduler.X_NAME, d.name)
                .putExtra(Scheduler.X_NOTE, d.note)
                .putExtra(Scheduler.X_TIME, d.time)
                .putExtra(Scheduler.X_REPEAT, d.repeat)
                .putExtra(Scheduler.X_DATE, d.date)
            try {
                ContextCompat.startForegroundService(ctx, i)
            } catch (ignored: Exception) {
                Notifs.fallback(ctx, d)
            }
        }

        /** Dosis dicatat lewat layar aplikasi: keluarkan hanya dosis itu. */
        fun remove(ctx: Context, name: String, time: String) {
            val gone = ringing.values.filter { it.name == name && it.time == time }
            if (gone.isEmpty()) return
            for (d in gone) ringing.remove(d.key)
            if (ringing.isEmpty()) stop(ctx)
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, AlarmService::class.java))
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private var started = false
    private var player: MediaPlayer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var wake: PowerManager.WakeLock? = null
    private var prevVolume = -1

    private val speakTask = object : Runnable {
        override fun run() {
            if (ttsReady) tts?.speak("Saatnya minum obat", TextToSpeech.QUEUE_FLUSH, null, "obat")
            handler.postDelayed(this, 9000)
        }
    }

    // Setelah 3 menit tanpa respons: diam, lalu bunyi lagi 5 menit kemudian (maks. 3 kali).
    private val timeout = Runnable {
        for (d in ringing.values.toList()) {
            if (d.key != "test" && d.repeat < 3) Scheduler.scheduleSnooze(applicationContext, d, 5, d.repeat + 1)
        }
        stopSelf()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val d = Dose(
            key = intent?.getStringExtra(Scheduler.X_KEY) ?: "test",
            name = intent?.getStringExtra(Scheduler.X_NAME) ?: "Obat",
            note = intent?.getStringExtra(Scheduler.X_NOTE) ?: "",
            time = intent?.getStringExtra(Scheduler.X_TIME) ?: "",
            repeat = intent?.getIntExtra(Scheduler.X_REPEAT, 0) ?: 0,
            date = intent?.getStringExtra(Scheduler.X_DATE) ?: "",
        )
        ringing[d.key] = d
        createChannel()
        try {
            ServiceCompat.startForeground(
                this, NOTIF_ID, buildNotification(),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
            )
        } catch (ignored: Exception) {
            // Sistem menolak layanan latar depan: pakai notifikasi cadangan yang tetap bernada alarm.
            Notifs.fallback(applicationContext, d)
            ringing.remove(d.key)
            stopSelf()
            return START_NOT_STICKY
        }

        acquireWake()
        if (!started) {
            started = true
            startSound()
            startVibration()
            startSpeech()
        }
        // Setiap dosis baru memperpanjang waktu bunyi 3 menit.
        handler.removeCallbacks(timeout)
        handler.postDelayed(timeout, 3 * 60 * 1000L)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            player?.stop()
        } catch (ignored: Exception) {
        }
        player?.release()
        player = null
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (ignored: Exception) {
        }
        tts = null
        try {
            (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel()
        } catch (ignored: Exception) {
        }
        if (prevVolume >= 0) {
            try {
                (getSystemService(Context.AUDIO_SERVICE) as AudioManager)
                    .setStreamVolume(AudioManager.STREAM_ALARM, prevVolume, 0)
            } catch (ignored: Exception) {
            }
        }
        try {
            if (wake?.isHeld == true) wake?.release()
        } catch (ignored: Exception) {
        }
        ringing.clear()
        super.onDestroy()
    }

    private fun acquireWake() {
        val lock = wake ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "obat:alarm")
            .also {
                it.setReferenceCounted(false)
                wake = it
            }
        lock.acquire(3 * 60 * 1000L + 10_000L)
    }

    private fun startSound() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            prevVolume = am.getStreamVolume(AudioManager.STREAM_ALARM)
            am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
        } catch (ignored: Exception) {
        }
        try {
            val mp = MediaPlayer()
            mp.setAudioAttributes(alarmAttrs())
            val afd = resources.openRawResourceFd(R.raw.alarm)
            mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
            afd.close()
            mp.isLooping = true
            mp.setVolume(1f, 1f)
            mp.prepare()
            mp.start()
            player = mp
        } catch (ignored: Exception) {
            // jika gagal, notifikasi + getar tetap berjalan
        }
    }

    @Suppress("DEPRECATION")
    private fun startVibration() {
        try {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            val effect = VibrationEffect.createWaveform(longArrayOf(0, 700, 300, 700, 300, 1000, 600), 0)
            v.vibrate(effect, alarmAttrs())
        } catch (ignored: Exception) {
        }
    }

    private fun startSpeech() {
        try {
            tts = TextToSpeech(applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    tts?.setAudioAttributes(alarmAttrs())
                    tts?.setLanguage(Locale("id", "ID"))
                    ttsReady = true
                }
            }
        } catch (ignored: Exception) {
        }
        handler.postDelayed(speakTask, 1500)
    }

    private fun createChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL) != null) return
        val ch = NotificationChannel(CHANNEL, "Alarm minum obat", NotificationManager.IMPORTANCE_HIGH)
        ch.description = "Alarm saat waktunya minum obat"
        ch.setSound(null, null)
        ch.enableVibration(false)
        ch.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        try {
            ch.setBypassDnd(true)
        } catch (ignored: Exception) {
        }
        nm.createNotificationChannel(ch)
    }

    private fun buildNotification(): Notification {
        val list = ringing.values.toList()
        val lines = list.joinToString("\n") { "${it.label()} • ${it.time}" }
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

        val open = PendingIntent.getActivity(
            this, 1,
            Intent(this, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            flags,
        )
        val taken = PendingIntent.getBroadcast(
            this, 2, Intent(this, AlarmActionReceiver::class.java).setAction(AlarmActions.TAKEN), flags,
        )
        val snooze = PendingIntent.getBroadcast(
            this, 3, Intent(this, AlarmActionReceiver::class.java).setAction(AlarmActions.SNOOZE), flags,
        )

        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("💊 Saatnya minum obat")
            .setContentText(list.firstOrNull()?.label() ?: "Obat")
            .setStyle(NotificationCompat.BigTextStyle().bigText(lines))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(open, true)
            .setContentIntent(open)
            .addAction(0, "✔ Sudah minum", taken)
            .addAction(0, "Tunda 10 menit", snooze)
            .build()
    }
}

/** Notifikasi cadangan bila layanan latar depan ditolak sistem: tetap bernada alarm. */
object Notifs {
    private const val FALLBACK_CHANNEL = "obat_fallback"

    fun fallback(ctx: Context, d: Dose) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(FALLBACK_CHANNEL) == null) {
            val ch = NotificationChannel(FALLBACK_CHANNEL, "Alarm minum obat (cadangan)", NotificationManager.IMPORTANCE_HIGH)
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), alarmAttrs())
            ch.enableVibration(true)
            ch.vibrationPattern = longArrayOf(0, 700, 300, 700, 300, 1000)
            ch.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            nm.createNotificationChannel(ch)
        }
        val open = PendingIntent.getActivity(
            ctx, 5, Intent(ctx, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(ctx, FALLBACK_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("💊 Saatnya minum obat")
            .setContentText("${d.label()} • ${d.time}")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(open, true)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        n.flags = n.flags or Notification.FLAG_INSISTENT
        nm.notify(Scheduler.requestCode(d.key), n)
    }
}

object AlarmActions {
    const val TAKEN = "id.obat.app.TAKEN"
    const val SNOOZE = "id.obat.app.SNOOZE"

    /** Pengguna sudah minum: hentikan alarm, lalu catat ke server di thread latar. */
    fun taken(ctx: Context, onDone: (() -> Unit)? = null) {
        val app = ctx.applicationContext
        val doses = AlarmService.snapshot()
        AlarmService.stop(app)
        for (d in doses) Scheduler.cancelSnooze(app, d.key)
        // Simpan dulu, baru kirim: tidak hilang walau sedang offline.
        for (d in doses) if (d.key != "test" && d.date.isNotEmpty()) {
            Prefs.enqueue(app, "${d.key}|${d.date}")
        }
        Thread {
            try {
                Api.flush(app)
            } finally {
                onDone?.invoke()
            }
        }.start()
    }

    fun snooze(ctx: Context, onDone: (() -> Unit)? = null) {
        val app = ctx.applicationContext
        val doses = AlarmService.snapshot()
        AlarmService.stop(app)
        for (d in doses) if (d.key != "test") Scheduler.scheduleSnooze(app, d, 10, 0)
        Thread {
            try {
                Api.snooze(app, doses)
            } finally {
                onDone?.invoke()
            }
        }.start()
    }
}
