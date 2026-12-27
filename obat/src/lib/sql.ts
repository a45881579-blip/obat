// Semua SQL inti ada di sini (murni string) supaya bisa diuji terpisah dengan PGlite.

export const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS devices (
     id          text PRIMARY KEY,
     tz          text NOT NULL DEFAULT 'Asia/Jakarta',
     created_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS medications (
     id          bigserial PRIMARY KEY,
     device_id   text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     name        text NOT NULL,
     dose_note   text NOT NULL DEFAULT '',
     times       text[] NOT NULL,
     active      boolean NOT NULL DEFAULT true,
     created_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS medications_device_idx ON medications(device_id)`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     endpoint    text PRIMARY KEY,
     device_id   text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     p256dh      text NOT NULL,
     auth        text NOT NULL,
     created_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS push_subscriptions_device_idx ON push_subscriptions(device_id)`,
  `CREATE TABLE IF NOT EXISTS dose_events (
     id               bigserial PRIMARY KEY,
     medication_id    bigint NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
     device_id        text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     local_date       date NOT NULL,
     dose_time        text NOT NULL,
     due_at           timestamptz NOT NULL,
     status           text NOT NULL DEFAULT 'pending',   -- pending | taken | missed
     taken_at         timestamptz,
     snooze_until     timestamptz,
     notify_count     int NOT NULL DEFAULT 0,
     last_notified_at timestamptz,
     created_at       timestamptz NOT NULL DEFAULT now(),
     UNIQUE (medication_id, local_date, dose_time)
   )`,
  `CREATE INDEX IF NOT EXISTS dose_events_pending_idx ON dose_events(status, due_at)`,
  `CREATE INDEX IF NOT EXISTS dose_events_device_idx ON dose_events(device_id, due_at)`,
  // Versi 2 (aman untuk data lama)
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS days int[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}'`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS start_date date`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS end_date date`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS stock int`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS per_dose int NOT NULL DEFAULT 1`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT 'biru'`,
  `ALTER TABLE medications ADD COLUMN IF NOT EXISTS schedule_since timestamptz NOT NULL DEFAULT now()`,
  `ALTER TABLE dose_events ADD COLUMN IF NOT EXISTS stock_used int NOT NULL DEFAULT 0`,
];

// Apakah obat m dijadwalkan pada tanggal d (hari dalam minggu + masa pengobatan).
const onDay = (d: string) =>
  `EXTRACT(DOW FROM ${d})::int = ANY(m.days)
   AND (m.start_date IS NULL OR ${d} >= m.start_date)
   AND (m.end_date IS NULL OR ${d} <= m.end_date)`;

// Membuat baris dosis untuk jam minum yang baru saja tiba (90 menit terakhir).
// Idempoten berkat UNIQUE (medication_id, local_date, dose_time).
// $1 = device_id atau NULL (semua perangkat).
export const GENERATE_EVENTS = `
INSERT INTO dose_events (medication_id, device_id, local_date, dose_time, due_at)
SELECT m.id, m.device_id, d.local_date, t.dose_time,
       ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz)
FROM medications m
JOIN devices dv ON dv.id = m.device_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE dv.tz)::date AS today) x
CROSS JOIN LATERAL (VALUES (x.today), (x.today - 1)) AS d(local_date)
CROSS JOIN LATERAL unnest(m.times) AS t(dose_time)
WHERE m.active
  AND ($1::text IS NULL OR m.device_id = $1::text)
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) <= now()
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) >  now() - interval '90 minutes'
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) >= m.schedule_since
  AND ${onDay("d.local_date")}
ON CONFLICT (medication_id, local_date, dose_time) DO NOTHING
`;

// Dosis yang tidak dikonfirmasi dalam 2 jam ditandai terlewat.
export const MARK_MISSED = `
UPDATE dose_events
SET status = 'missed'
WHERE status = 'pending'
  AND due_at < now() - interval '120 minutes'
  AND (snooze_until IS NULL OR snooze_until < now() - interval '30 minutes')
`;

// "Klaim" atomik dosis yang perlu diingatkan sekarang. Aman bila cron berjalan ganda.
// $1 = batas jumlah pengingat per dosis, $2 = jeda minimal antar pengingat (detik)
export const CLAIM_NOTIFY = `
UPDATE dose_events e
SET notify_count = e.notify_count + 1,
    last_notified_at = now()
FROM medications m
WHERE m.id = e.medication_id
  AND e.status = 'pending'
  AND e.due_at <= now()
  AND (e.snooze_until IS NULL OR e.snooze_until <= now())
  AND e.notify_count < $1::int
  AND (e.last_notified_at IS NULL OR e.last_notified_at <= now() - ($2::int * interval '1 second'))
RETURNING e.id, e.device_id, e.dose_time, e.notify_count, m.name, m.dose_note
`;

// Dosis yang menunggu konfirmasi untuk satu perangkat (dipakai layar alarm).
export const PENDING_FOR_DEVICE = `
SELECT e.id, e.dose_time, e.due_at, m.name, m.dose_note
FROM dose_events e
JOIN medications m ON m.id = e.medication_id
WHERE e.device_id = $1
  AND e.status = 'pending'
  AND e.due_at <= now()
  AND (e.snooze_until IS NULL OR e.snooze_until <= now())
ORDER BY e.due_at, e.id
`;

// Riwayat 24 jam terakhir + dosis yang sedang ditunda, untuk layar utama.
export const RECENT_FOR_DEVICE = `
SELECT e.id, e.dose_time, e.due_at, e.status, e.taken_at, e.snooze_until, m.name, m.dose_note
FROM dose_events e
JOIN medications m ON m.id = e.medication_id
WHERE e.device_id = $1
  AND e.due_at > now() - interval '24 hours'
ORDER BY e.due_at DESC, e.id DESC
LIMIT 50
`;

// Dosis lampau (maks. 30 hari) yang tidak pernah tercatat ditandai terlewat, agar laporan jujur
// walaupun aplikasi tidak dibuka dan cron tidak dipasang. $1 = device_id
export const BACKFILL_MISSED = `
INSERT INTO dose_events (medication_id, device_id, local_date, dose_time, due_at, status)
SELECT m.id, m.device_id, d.local_date, t.dose_time,
       ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz), 'missed'
FROM medications m
JOIN devices dv ON dv.id = m.device_id
CROSS JOIN LATERAL (
  SELECT (now() AT TIME ZONE dv.tz)::date - g AS local_date FROM generate_series(0, 30) AS g
) d
CROSS JOIN LATERAL unnest(m.times) AS t(dose_time)
WHERE m.active AND m.device_id = $1
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) <= now() - interval '120 minutes'
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) >= m.schedule_since
  AND ${onDay("d.local_date")}
ON CONFLICT (medication_id, local_date, dose_time) DO NOTHING
`;

// Jadwal hari ini beserta statusnya. $1 = device_id
export const TODAY_FOR_DEVICE = `
SELECT m.id AS medication_id, m.name, m.dose_note, m.color, t.dose_time,
       x.today::text AS local_date, e.status, e.taken_at, e.snooze_until
FROM medications m
JOIN devices dv ON dv.id = m.device_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE dv.tz)::date AS today) x
CROSS JOIN LATERAL unnest(m.times) AS t(dose_time)
LEFT JOIN dose_events e
  ON e.medication_id = m.id AND e.local_date = x.today AND e.dose_time = t.dose_time
WHERE m.device_id = $1
  AND (e.id IS NOT NULL OR (m.active AND ${onDay("x.today")}))
ORDER BY t.dose_time, m.name
`;

export const MEDS_FOR_DEVICE = `
SELECT m.id, m.name, m.dose_note, m.times, m.active, m.days,
       m.start_date::text AS start_date, m.end_date::text AS end_date,
       m.stock, m.per_dose, m.color,
       x.today::text AS today,
       ARRAY(SELECT e.dose_time FROM dose_events e
             WHERE e.medication_id = m.id AND e.local_date = x.today
               AND e.status IN ('taken', 'skipped')) AS done_today
FROM medications m
JOIN devices dv ON dv.id = m.device_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE dv.tz)::date AS today) x
WHERE m.device_id = $1
ORDER BY m.active DESC, m.name
`;

// $1 = device_id, $2 = jumlah hari (termasuk hari ini)
export const REPORT_FOR_DEVICE = `
SELECT e.local_date::text AS local_date, e.dose_time, e.status, m.id AS medication_id, m.name, m.color
FROM dose_events e
JOIN medications m ON m.id = e.medication_id
JOIN devices dv ON dv.id = e.device_id
WHERE e.device_id = $1
  AND e.local_date > (now() AT TIME ZONE dv.tz)::date - $2::int
ORDER BY e.local_date DESC, e.dose_time DESC, m.name
LIMIT 3000
`;

// Catat status satu dosis (boleh lebih awal, atau susulan sampai 7 hari).
// $1 medication_id, $2 device_id, $3 tanggal, $4 jam, $5 'taken' | 'skipped'
export const MARK_DOSE = `
INSERT INTO dose_events (medication_id, device_id, local_date, dose_time, due_at, status, taken_at)
SELECT m.id, m.device_id, $3::date, $4::text,
       (($3::date + $4::time) AT TIME ZONE dv.tz), $5::text,
       CASE WHEN $5::text = 'taken' THEN now() END
FROM medications m
JOIN devices dv ON dv.id = m.device_id
WHERE m.id = $1 AND m.device_id = $2
  AND $3::date <= (now() AT TIME ZONE dv.tz)::date
  AND $3::date >= (now() AT TIME ZONE dv.tz)::date - 7
ON CONFLICT (medication_id, local_date, dose_time) DO UPDATE
  SET status = EXCLUDED.status,
      taken_at = CASE WHEN dose_events.status = 'taken' AND EXCLUDED.status = 'taken'
                      THEN dose_events.taken_at ELSE EXCLUDED.taken_at END,
      snooze_until = NULL
RETURNING id
`;

// Batalkan catatan: dosis yang belum waktunya dihapus, yang sudah lewat kembali "menunggu".
// $1 medication_id, $2 device_id, $3 tanggal, $4 jam
export const UNDO_DOSE = `
UPDATE dose_events
SET status = 'pending', taken_at = NULL, snooze_until = NULL
WHERE medication_id = $1 AND device_id = $2 AND local_date = $3::date AND dose_time = $4
RETURNING id, (due_at > now()) AS future
`;

export const DELETE_EVENT = `DELETE FROM dose_events WHERE id = $1`;

// Kurangi stok sekali untuk dosis yang diminum. $1 = id dosis
export const STOCK_APPLY = `
WITH ev AS (
  UPDATE dose_events e SET stock_used = LEAST(m.per_dose, m.stock)
  FROM medications m
  WHERE e.id = $1 AND m.id = e.medication_id AND e.status = 'taken'
    AND e.stock_used = 0 AND m.stock IS NOT NULL
  RETURNING e.medication_id, e.stock_used
)
UPDATE medications m SET stock = GREATEST(m.stock - ev.stock_used, 0)
FROM ev WHERE m.id = ev.medication_id
`;

// Kembalikan stok bila dosis batal diminum. $1 = id dosis
export const STOCK_RESTORE = `
WITH old AS (
  SELECT id, medication_id, stock_used FROM dose_events
  WHERE id = $1 AND status <> 'taken' AND stock_used > 0
  FOR UPDATE
), cleared AS (
  UPDATE dose_events e SET stock_used = 0 FROM old WHERE e.id = old.id
)
UPDATE medications m SET stock = m.stock + old.stock_used
FROM old WHERE m.id = old.medication_id AND m.stock IS NOT NULL
`;
