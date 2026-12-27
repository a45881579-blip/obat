import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { parseMed } from "@/lib/medInput";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function parseId(raw: string): number | null {
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}

/** Ubah obat: {active} untuk menyalakan/mematikan, atau seluruh isian untuk mengedit. */
export async function PATCH(req: Request, ctx: Ctx) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const id = parseId((await ctx.params).id);
  if (id === null) return json({ error: "ID tidak valid." }, 400);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }

  if (typeof body.active === "boolean" && body.name === undefined) {
    const rows = await q(
      `UPDATE medications
       SET active = $1, schedule_since = CASE WHEN $1 AND NOT active THEN now() ELSE schedule_since END
       WHERE id = $2 AND device_id = $3 RETURNING id`,
      [body.active, id, dev.id],
    );
    if (!rows[0]) return json({ error: "Obat tidak ditemukan." }, 404);
    if (!body.active) await q("DELETE FROM dose_events WHERE medication_id = $1 AND status = 'pending'", [id]);
    return json({ ok: true });
  }

  const m = parseMed(body);
  if (typeof m === "string") return json({ error: m }, 400);
  // schedule_since hanya berubah bila jadwalnya berubah.
  const rows = await q(
    `UPDATE medications SET
       schedule_since = CASE WHEN times <> $4::text[] OR days <> $5::int[]
                              OR start_date IS DISTINCT FROM $6::date OR end_date IS DISTINCT FROM $7::date
                             THEN now() ELSE schedule_since END,
       name = $2, dose_note = $3, times = $4::text[], days = $5::int[], start_date = $6::date,
       end_date = $7::date, stock = $8::int, per_dose = $9::int, color = $10
     WHERE id = $1 AND device_id = $11 RETURNING id`,
    [id, m.name, m.doseNote, m.times, m.days, m.startDate, m.endDate, m.stock, m.perDose, m.color, dev.id],
  );
  if (!rows[0]) return json({ error: "Obat tidak ditemukan." }, 404);
  await q("DELETE FROM dose_events WHERE medication_id = $1 AND status = 'pending' AND NOT (dose_time = ANY($2::text[]))", [
    id,
    m.times,
  ]);
  return json({ ok: true });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const id = parseId((await ctx.params).id);
  if (id === null) return json({ error: "ID tidak valid." }, 400);

  const rows = await q(`DELETE FROM medications WHERE id = $1 AND device_id = $2 RETURNING id`, [id, dev.id]);
  if (!rows[0]) return json({ error: "Obat tidak ditemukan." }, 404);
  return json({ ok: true });
}
