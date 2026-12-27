import { q } from "@/lib/db";
import { json, requireDevice, unauthorized, TIME_RE } from "@/lib/auth";
import { DELETE_EVENT, MARK_DOSE, STOCK_APPLY, STOCK_RESTORE, UNDO_DOSE } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Catat satu dosis: status = taken | skipped | undo. */
export async function POST(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  let body: { medicationId?: unknown; date?: unknown; time?: unknown; status?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }
  const medId = String(body.medicationId ?? "");
  const day = String(body.date ?? "");
  const time = String(body.time ?? "");
  const status = String(body.status ?? "");
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day);
  if (!/^\d{1,15}$/.test(medId) || !validDay || !TIME_RE.test(time) || !["taken", "skipped", "undo"].includes(status)) {
    return json({ error: "Data dosis tidak valid." }, 400);
  }

  if (status === "undo") {
    const rows = await q<{ id: string; future: boolean }>(UNDO_DOSE, [medId, dev.id, day, time]);
    if (!rows[0]) return json({ ok: true });
    await q(STOCK_RESTORE, [rows[0].id]);
    if (rows[0].future) await q(DELETE_EVENT, [rows[0].id]);
    return json({ ok: true });
  }

  const rows = await q<{ id: string }>(MARK_DOSE, [medId, dev.id, day, time, status]);
  if (!rows[0]) return json({ error: "Obat tidak ditemukan atau tanggal di luar batas." }, 404);
  await q(status === "taken" ? STOCK_APPLY : STOCK_RESTORE, [rows[0].id]);
  return json({ ok: true });
}
