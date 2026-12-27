package id.obat.app

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.TimeZone

/** Panggilan ke server Obat (Vercel). Semua fungsi memblokir: jalankan di thread latar. */
object Api {
    private fun open(ctx: Context, path: String, method: String, fast: Boolean = false): HttpURLConnection {
        val url = URL(BuildConfig.APP_URL.trimEnd('/') + path)
        val c = url.openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = if (fast) 4_000 else 15_000
        c.readTimeout = if (fast) 5_000 else 20_000
        c.setRequestProperty("x-device-id", Prefs.deviceId(ctx))
        c.setRequestProperty("content-type", "application/json")
        c.setRequestProperty("accept", "application/json")
        return c
    }

    private fun send(c: HttpURLConnection, body: String?): Pair<Int, String> {
        try {
            if (body != null) {
                c.doOutput = true
                c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return Pair(code, text)
        } finally {
            c.disconnect()
        }
    }

    fun register(ctx: Context): Boolean = try {
        val body = JSONObject()
            .put("deviceId", Prefs.deviceId(ctx))
            .put("tz", TimeZone.getDefault().id)
            .toString()
        send(open(ctx, "/api/device", "POST"), body).first in 200..299
    } catch (ignored: Exception) {
        false
    }

    /** Daftar obat sebagai JSON array, atau null bila gagal (mis. tidak ada internet). */
    fun fetchMeds(ctx: Context): String? = try {
        val (code, text) = send(open(ctx, "/api/meds", "GET"), null)
        if (code == 200) JSONObject(text).getJSONArray("meds").toString() else null
    } catch (ignored: Exception) {
        null
    }

    /** Kirim catatan "sudah minum" yang tertunda. Format item: "idObat|HH:MM|yyyy-MM-dd". */
    @Synchronized
    fun flush(ctx: Context) {
        for (item in Prefs.queue(ctx)) {
            val p = item.split("|")
            if (p.size != 3) {
                Prefs.dequeue(ctx, item)
                continue
            }
            try {
                val body = JSONObject()
                    .put("medicationId", p[0])
                    .put("time", p[1])
                    .put("date", p[2])
                    .put("status", "taken")
                    .toString()
                val code = send(open(ctx, "/api/doses", "POST", fast = true), body).first
                // Berhasil, atau ditolak permanen (obat dihapus / terlalu lama).
                if (code in 200..299 || code == 400 || code == 404) Prefs.dequeue(ctx, item)
            } catch (ignored: Exception) {
                return
            }
        }
    }

    /** Catat penundaan ke server; dosis dicocokkan lewat nama obat dan jam. */
    fun snooze(ctx: Context, doses: List<Dose>) {
        val real = doses.filter { it.key != "test" }
        if (real.isEmpty()) return
        try {
            val (code, text) = send(open(ctx, "/api/pending", "GET", fast = true), null)
            if (code != 200) return
            val arr = JSONObject(text).optJSONArray("pending") ?: return
            for (i in 0 until arr.length()) {
                val e = arr.getJSONObject(i)
                if (real.any { it.name == e.optString("name") && it.time == e.optString("dose_time") }) {
                    send(open(ctx, "/api/events/${e.optString("id")}/snooze", "POST", fast = true), "{}")
                }
            }
        } catch (ignored: Exception) {
            // gagal sinkron: alarm tunda lokal tetap terpasang
        }
    }
}

object Sync {
    /** Ambil jadwal terbaru dari server lalu pasang ulang alarm. Mengembalikan jumlah alarm. */
    fun run(ctx: Context): Int {
        val app = ctx.applicationContext
        Api.register(app)
        Api.flush(app)
        val meds = Api.fetchMeds(app)
        if (meds != null) Prefs.setMeds(app, meds)
        return Scheduler.scheduleAll(app)
    }
}
