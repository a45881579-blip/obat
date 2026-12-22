import { q } from "@/lib/db";
import { json, requireDevice, unauthorized, TIME_RE } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const rows = await q(
    `SELECT id, name, dose_note, times, active FROM medications
     WHERE device_id = $1 ORDER BY active DESC, name`,
    [dev.id],
  );
  return json({ meds: rows, tz: dev.tz });
}

export async function POST(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();

  let body: { name?: unknown; doseNote?: unknown; times?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const doseNote = typeof body.doseNote === "string" ? body.doseNote.trim() : "";
  const times = Array.isArray(body.times)
    ? Array.from(new Set(body.times.filter((t): t is string => typeof t === "string" && TIME_RE.test(t)))).sort()
    : [];

  if (!name || name.length > 80) return json({ error: "Nama obat wajib diisi (maks. 80 huruf)." }, 400);
  if (doseNote.length > 120) return json({ error: "Catatan dosis maks. 120 huruf." }, 400);
  if (times.length === 0 || times.length > 12) return json({ error: "Isi 1 sampai 12 jam minum." }, 400);

  const count = await q<{ n: string }>("SELECT count(*)::text AS n FROM medications WHERE device_id = $1", [dev.id]);
  if (Number(count[0]?.n ?? 0) >= 50) return json({ error: "Maksimal 50 obat." }, 400);

  const rows = await q(
    `INSERT INTO medications (device_id, name, dose_note, times)
     VALUES ($1, $2, $3, $4::text[])
     RETURNING id, name, dose_note, times, active`,
    [dev.id, name, doseNote, times],
  );
  return json({ med: rows[0] }, 201);
}
