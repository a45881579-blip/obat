import { q } from "@/lib/db";
import { isValidDeviceId, isValidTimezone, json } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mendaftarkan perangkat (atau memperbarui zona waktunya). */
export async function POST(req: Request) {
  let body: { deviceId?: unknown; tz?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }
  if (!isValidDeviceId(body.deviceId)) return json({ error: "Kode perangkat tidak valid." }, 400);
  const tz = isValidTimezone(body.tz) ? body.tz : "Asia/Jakarta";

  await q(
    `INSERT INTO devices (id, tz) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET tz = EXCLUDED.tz`,
    [body.deviceId, tz],
  );
  return json({ ok: true, tz });
}
