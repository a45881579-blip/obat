import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { parseMed } from "@/lib/medInput";
import { MEDS_FOR_DEVICE } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const rows = await q(MEDS_FOR_DEVICE, [dev.id]);
  return json({ meds: rows, tz: dev.tz });
}

export async function POST(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }
  const m = parseMed(body);
  if (typeof m === "string") return json({ error: m }, 400);

  const count = await q<{ n: string }>("SELECT count(*)::text AS n FROM medications WHERE device_id = $1", [dev.id]);
  if (Number(count[0]?.n ?? 0) >= 50) return json({ error: "Maksimal 50 obat." }, 400);

  const rows = await q(
    `INSERT INTO medications (device_id, name, dose_note, times, days, start_date, end_date, stock, per_dose, color)
     VALUES ($1, $2, $3, $4::text[], $5::int[], $6::date, $7::date, $8::int, $9::int, $10)
     RETURNING id`,
    [dev.id, m.name, m.doseNote, m.times, m.days, m.startDate, m.endDate, m.stock, m.perDose, m.color],
  );
  return json({ med: rows[0] }, 201);
}
