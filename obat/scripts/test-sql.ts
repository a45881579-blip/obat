// Uji logika SQL inti dengan Postgres sungguhan (PGlite, tanpa perlu server).
// Jalankan: npm run test:sql
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA, GENERATE_EVENTS, CLAIM_NOTIFY, MARK_MISSED, PENDING_FOR_DEVICE, RECENT_FOR_DEVICE } from "../src/lib/sql";

let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) console.log("  ok  ", name);
  else {
    failed++;
    console.log("  GAGAL", name, extra ?? "");
  }
}

async function main() {
  const db = new PGlite();
  for (const s of SCHEMA) await db.query(s);

  const localMinusMinutes = async (tz: string, minutes: number) => {
    const r = await db.query<{ t: string }>(
      `SELECT to_char((now() AT TIME ZONE $1) - ($2::int * interval '1 minute'), 'HH24:MI') AS t`,
      [tz, minutes],
    );
    return r.rows[0].t;
  };

  await db.query(`INSERT INTO devices (id, tz) VALUES ('dev-jkt', 'Asia/Jakarta'), ('dev-ny', 'America/New_York')`);

  const t5 = await localMinusMinutes("Asia/Jakarta", 5);
  const t100 = await localMinusMinutes("Asia/Jakarta", 100);
  const tFuture = await localMinusMinutes("Asia/Jakarta", -60);
  const tNy = await localMinusMinutes("America/New_York", 3);

  // obat dibuat kemarin supaya jam hari ini tidak ditolak oleh filter created_at
  const old = `now() - interval '2 days'`;
  await db.query(
    `INSERT INTO medications (device_id, name, dose_note, times, created_at) VALUES
     ('dev-jkt', 'Obat A', '1 tablet', $1::text[], ${old}),
     ('dev-ny',  'Obat NY', '', $2::text[], ${old})`,
    [[t5, t100, tFuture], [tNy]],
  );
  // obat baru dibuat SEKARANG dengan jam 5 menit lalu: tidak boleh langsung berbunyi
  await db.query(`INSERT INTO medications (device_id, name, times) VALUES ('dev-jkt', 'Obat Baru', $1::text[])`, [[t5]]);
  // obat nonaktif
  await db.query(`INSERT INTO medications (device_id, name, times, active, created_at) VALUES ('dev-jkt', 'Nonaktif', $1::text[], false, ${old})`, [[t5]]);

  console.log("1. pembuatan dosis");
  await db.query(GENERATE_EVENTS, [null]);
  let ev = await db.query<{ name: string; dose_time: string }>(
    `SELECT m.name, e.dose_time FROM dose_events e JOIN medications m ON m.id = e.medication_id ORDER BY m.name`,
  );
  const names = ev.rows.map((r) => r.name).join(",");
  check("hanya Obat A (jam 5 mnt lalu) dan Obat NY yang dibuat", names === "Obat A,Obat NY", names);
  check("jam >90 menit lalu & jam masa depan tidak dibuat", ev.rows.filter((r) => r.name === "Obat A").length === 1);

  await db.query(GENERATE_EVENTS, [null]);
  await db.query(GENERATE_EVENTS, ["dev-jkt"]);
  const cnt = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM dose_events`);
  check("idempoten (dipanggil berulang tetap 2 baris)", cnt.rows[0].n === 2, cnt.rows[0].n);

  console.log("2. klaim pengingat");
  let c = await db.query<{ id: string; name: string; notify_count: number }>(CLAIM_NOTIFY, [12, 55]);
  check("klaim pertama = 2 dosis", c.rows.length === 2, c.rows.length);
  check("notify_count jadi 1", c.rows.every((r) => r.notify_count === 1));
  c = await db.query(CLAIM_NOTIFY, [12, 55]);
  check("klaim kedua langsung = 0 (ada jeda 55 dtk, aman bila cron ganda)", c.rows.length === 0, c.rows.length);

  await db.query(`UPDATE dose_events SET last_notified_at = now() - interval '2 minutes'`);
  c = await db.query(CLAIM_NOTIFY, [12, 55]);
  check("setelah jeda, diingatkan lagi", c.rows.length === 2, c.rows.length);

  await db.query(`UPDATE dose_events SET last_notified_at = now() - interval '2 minutes', notify_count = 12`);
  c = await db.query(CLAIM_NOTIFY, [12, 55]);
  check("berhenti setelah batas 12 pengingat", c.rows.length === 0, c.rows.length);

  console.log("3. layar alarm, tunda, konfirmasi");
  let p = await db.query<{ id: string; name: string }>(PENDING_FOR_DEVICE, ["dev-jkt"]);
  check("dev-jkt punya 1 dosis menunggu", p.rows.length === 1 && p.rows[0].name === "Obat A", p.rows);
  const id = p.rows[0].id;

  await db.query(
    `UPDATE dose_events SET snooze_until = now() + (10 * interval '1 minute'), notify_count = 0, last_notified_at = NULL WHERE id = $1`,
    [id],
  );
  p = await db.query(PENDING_FOR_DEVICE, ["dev-jkt"]);
  check("saat ditunda, alarm diam", p.rows.length === 0);
  c = await db.query(CLAIM_NOTIFY, [12, 55]);
  check("saat ditunda, tidak ada push", c.rows.every((r) => r.id !== id));

  await db.query(`UPDATE dose_events SET snooze_until = now() - interval '1 second' WHERE id = $1`, [id]);
  p = await db.query(PENDING_FOR_DEVICE, ["dev-jkt"]);
  check("tunda habis, alarm bunyi lagi", p.rows.length === 1);
  c = await db.query(CLAIM_NOTIFY, [12, 55]);
  check("tunda habis, push dikirim lagi", c.rows.some((r) => r.id === id));

  await db.query(`UPDATE dose_events SET status = 'taken', taken_at = now(), snooze_until = NULL WHERE id = $1`, [id]);
  p = await db.query(PENDING_FOR_DEVICE, ["dev-jkt"]);
  check("setelah 'sudah minum', alarm berhenti", p.rows.length === 0);
  const rc = await db.query<{ status: string }>(RECENT_FOR_DEVICE, ["dev-jkt"]);
  check("riwayat memuat status taken", rc.rows[0]?.status === "taken");

  console.log("4. terlewat");
  await db.query(`UPDATE dose_events SET due_at = now() - interval '3 hours' WHERE status = 'pending'`);
  await db.query(MARK_MISSED);
  const ms = await db.query<{ status: string }>(`SELECT status FROM dose_events WHERE medication_id IN (SELECT id FROM medications WHERE name = 'Obat NY')`);
  check("dosis >2 jam tanpa konfirmasi menjadi missed", ms.rows[0]?.status === "missed", ms.rows);
  const tk = await db.query<{ status: string }>(`SELECT status FROM dose_events WHERE id = $1`, [id]);
  check("dosis 'taken' tidak ikut berubah", tk.rows[0].status === "taken");

  console.log(failed === 0 ? "\nSEMUA LULUS" : `\n${failed} GAGAL`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
