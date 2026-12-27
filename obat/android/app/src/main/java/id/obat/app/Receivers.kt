package id.obat.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Dipanggil sistem tepat pada jam minum. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra(Scheduler.X_KEY) ?: return
        val dose = Dose(
            key = key,
            name = intent.getStringExtra(Scheduler.X_NAME) ?: "Obat",
            note = intent.getStringExtra(Scheduler.X_NOTE) ?: "",
            time = intent.getStringExtra(Scheduler.X_TIME) ?: "",
            repeat = intent.getIntExtra(Scheduler.X_REPEAT, 0),
            date = intent.getStringExtra(Scheduler.X_DATE) ?: "",
        )
        val isSnooze = intent.getBooleanExtra(Scheduler.X_SNOOZE, false)
        // Bunyikan dulu; baru pasang jadwal hari berikutnya (kegagalan menjadwal tidak boleh membisukan alarm).
        AlarmService.ring(context.applicationContext, dose)
        if (!isSnooze) {
            try {
                Scheduler.scheduleAll(context.applicationContext)
            } catch (ignored: Exception) {
            }
        }
    }
}

/** Tombol "Sudah minum" / "Tunda" pada notifikasi alarm. */
class AlarmActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val done = { pending.finish() }
        when (intent.action) {
            AlarmActions.TAKEN -> AlarmActions.taken(context, done)
            AlarmActions.SNOOZE -> AlarmActions.snooze(context, done)
            else -> done()
        }
    }
}

/** Alarm sistem hilang saat HP restart atau jam diubah: pasang ulang. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        Scheduler.scheduleAll(app)
        // Zona waktu/jam bisa berubah: sinkronkan ke server di latar belakang.
        val pending = goAsync()
        Thread {
            try {
                Sync.run(app)
            } catch (ignored: Exception) {
            } finally {
                pending.finish()
            }
        }.start()
    }
}
