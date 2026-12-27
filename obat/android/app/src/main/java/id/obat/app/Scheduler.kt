package id.obat.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import java.util.Calendar
import java.util.Locale

/** Memasang alarm sistem (AlarmManager.setAlarmClock) untuk setiap jam minum. */
object Scheduler {
    const val ACTION_RING = "id.obat.app.RING"
    const val X_KEY = "key"
    const val X_NAME = "name"
    const val X_NOTE = "note"
    const val X_TIME = "time"
    const val X_REPEAT = "repeat"
    const val X_SNOOZE = "snooze"
    const val X_DATE = "date"

    private val TIME_RE = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")

    fun requestCode(key: String): Int = key.hashCode() and 0x7fffffff

    fun loadDoses(ctx: Context): List<Dose> {
        val out = ArrayList<Dose>()
        try {
            val arr = JSONArray(Prefs.meds(ctx))
            for (i in 0 until arr.length()) {
                val m = arr.getJSONObject(i)
                if (!m.optBoolean("active", true)) continue
                val id = m.optString("id")
                val name = m.optString("name")
                val note = m.optString("dose_note")
                val times = m.optJSONArray("times") ?: continue
                val daysArr = m.optJSONArray("days")
                val days = if (daysArr == null) (0..6).toSet()
                    else (0 until daysArr.length()).map { daysArr.optInt(it) }.toSet()
                val start = if (m.isNull("start_date")) "" else m.optString("start_date")
                val end = if (m.isNull("end_date")) "" else m.optString("end_date")
                val today = m.optString("today")
                val doneArr = m.optJSONArray("done_today")
                val done = if (doneArr == null) emptySet()
                    else (0 until doneArr.length()).map { doneArr.optString(it) }.toSet()
                for (j in 0 until times.length()) {
                    val t = times.optString(j)
                    if (!TIME_RE.matches(t)) continue
                    out.add(
                        Dose(
                            "$id|$t", name, note, t, days = days, startDate = start, endDate = end,
                            doneDate = if (t in done) today else "",
                        ),
                    )
                }
            }
        } catch (ignored: Exception) {
            // data rusak: abaikan, jadwal kosong
        }
        return out
    }

    fun dateString(millis: Long): String {
        val c = Calendar.getInstance()
        c.timeInMillis = millis
        return String.format(
            Locale.US, "%04d-%02d-%02d",
            c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH),
        )
    }

    /** Waktu (ms) berikutnya sesuai jam, hari, masa pengobatan; null bila tidak ada lagi. */
    fun nextTrigger(d: Dose, afterMillis: Long = System.currentTimeMillis()): Long? {
        val parts = d.time.split(":")
        val c = Calendar.getInstance()
        c.timeInMillis = afterMillis
        c.set(Calendar.HOUR_OF_DAY, parts[0].toInt())
        c.set(Calendar.MINUTE, parts[1].toInt())
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        for (i in 0..400) {
            val date = dateString(c.timeInMillis)
            if (d.endDate.isNotEmpty() && date > d.endDate) return null
            val ok = c.timeInMillis > afterMillis &&
                (c.get(Calendar.DAY_OF_WEEK) - 1) in d.days &&
                (d.startDate.isEmpty() || date >= d.startDate) &&
                date != d.doneDate
            if (ok) return c.timeInMillis
            c.add(Calendar.DAY_OF_YEAR, 1)
        }
        return null
    }

    private fun ringIntent(ctx: Context, d: Dose, snooze: Boolean): Intent =
        Intent(ctx, AlarmReceiver::class.java)
            .setAction(ACTION_RING)
            .putExtra(X_KEY, d.key)
            .putExtra(X_NAME, d.name)
            .putExtra(X_NOTE, d.note)
            .putExtra(X_TIME, d.time)
            .putExtra(X_REPEAT, d.repeat)
            .putExtra(X_SNOOZE, snooze)
            .putExtra(X_DATE, d.date)

    private fun setClock(ctx: Context, at: Long, pi: PendingIntent) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val show = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        try {
            am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pi)
        } catch (ignored: SecurityException) {
            am.set(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    private fun cancel(ctx: Context, requestCode: Int) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi: PendingIntent? = PendingIntent.getBroadcast(
            ctx, requestCode,
            Intent(ctx, AlarmReceiver::class.java).setAction(ACTION_RING),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        )
        if (pi != null) {
            am.cancel(pi)
            pi.cancel()
        }
    }

    /** Batalkan jadwal lama lalu pasang ulang semua dari salinan data. Mengembalikan jumlah alarm. */
    @Synchronized
    fun scheduleAll(ctx: Context): Int {
        for (rc in Prefs.scheduledIds(ctx)) {
            rc.toIntOrNull()?.let { cancel(ctx, it) }
        }
        val ids = HashSet<String>()
        for (d in loadDoses(ctx)) {
            val at = nextTrigger(d) ?: continue
            val rc = requestCode(d.key)
            val pi = PendingIntent.getBroadcast(
                ctx, rc, ringIntent(ctx, d.copy(date = dateString(at)), false),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            setClock(ctx, at, pi)
            ids.add(rc.toString())
        }
        Prefs.setScheduledIds(ctx, ids)
        return ids.size
    }

    /** Batalkan alarm tunda yang menunggu untuk dosis ini (mis. sudah diminum). */
    fun cancelSnooze(ctx: Context, key: String) {
        cancel(ctx, requestCode(key + "|snooze"))
    }

    fun cancelSnoozeFor(ctx: Context, name: String, time: String) {
        for (d in loadDoses(ctx)) {
            if (d.name == name && d.time == time) cancelSnooze(ctx, d.key)
        }
    }

    /** Bunyi lagi beberapa menit kemudian (tunda atau pengingat ulang). */
    fun scheduleSnooze(ctx: Context, d: Dose, minutes: Int, repeat: Int) {
        val next = d.copy(repeat = repeat)
        val rc = requestCode(d.key + "|snooze")
        val pi = PendingIntent.getBroadcast(
            ctx, rc, ringIntent(ctx, next, true),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        setClock(ctx, System.currentTimeMillis() + minutes * 60_000L, pi)
    }
}
