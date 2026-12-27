package id.obat.app

import android.content.Context
import java.util.UUID

/** Satu jadwal minum: satu obat pada satu jam. */
data class Dose(
    val key: String,
    val name: String,
    val note: String,
    val time: String,
    val repeat: Int = 0,
    /** Tanggal jadwal "yyyy-MM-dd" (kosong untuk tes). */
    val date: String = "",
    val days: Set<Int> = (0..6).toSet(),
    val startDate: String = "",
    val endDate: String = "",
    /** Tanggal hari ini bila dosis ini sudah diminum/dilewati. */
    val doneDate: String = "",
) {
    fun label(): String = if (note.isBlank()) name else "$name — $note"
}

object Prefs {
    private val UUID_RE = Regex(
        "^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
        RegexOption.IGNORE_CASE,
    )

    fun isUuid(s: String): Boolean = UUID_RE.matches(s)

    private fun sp(c: Context) = c.getSharedPreferences("obat", Context.MODE_PRIVATE)

    fun deviceId(c: Context): String {
        val saved = sp(c).getString("deviceId", null)
        if (saved != null) return saved
        val fresh = UUID.randomUUID().toString()
        sp(c).edit().putString("deviceId", fresh).apply()
        return fresh
    }

    fun setDeviceId(c: Context, id: String) {
        sp(c).edit().putString("deviceId", id.lowercase()).apply()
    }

    /** Salinan daftar obat dari server (JSON array) supaya alarm tetap jalan tanpa internet. */
    fun meds(c: Context): String = sp(c).getString("meds", "[]") ?: "[]"

    fun setMeds(c: Context, json: String) {
        sp(c).edit().putString("meds", json).apply()
    }

    /** Catatan "sudah minum" yang belum terkirim (mis. tidak ada internet). */
    @Synchronized
    fun queue(c: Context): Set<String> = HashSet(sp(c).getStringSet("queue", emptySet()) ?: emptySet())

    @Synchronized
    fun enqueue(c: Context, item: String) {
        sp(c).edit().putStringSet("queue", HashSet(queue(c)).apply { add(item) }).apply()
    }

    @Synchronized
    fun dequeue(c: Context, item: String) {
        sp(c).edit().putStringSet("queue", HashSet(queue(c)).apply { remove(item) }).apply()
    }

    fun scheduledIds(c: Context): Set<String> =
        sp(c).getStringSet("scheduled", emptySet()) ?: emptySet()

    fun setScheduledIds(c: Context, ids: Set<String>) {
        sp(c).edit().putStringSet("scheduled", HashSet(ids)).apply()
    }
}
