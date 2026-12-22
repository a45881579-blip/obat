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
];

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
  AND ((d.local_date + t.dose_time::time) AT TIME ZONE dv.tz) >= m.created_at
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
