import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { SNOOZE_MINUTES } from "@/lib/dose";
import { STOCK_APPLY } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; action: string }> };

/** action = taken (sudah minum) | snooze (tunda). Dipanggil juga dari tombol notifikasi. */
export async function POST(req: Request, ctx: Ctx) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const { id: rawId, action } = await ctx.params;
  if (!/^\d{1,15}$/.test(rawId)) return json({ error: "ID tidak valid." }, 400);
  const id = Number(rawId);

  if (action === "taken") {
    const rows = await q(
      `UPDATE dose_events
       SET status = 'taken', taken_at = now(), snooze_until = NULL
       WHERE id = $1 AND device_id = $2 AND status <> 'taken'
       RETURNING id`,
      [id, dev.id],
    );
    // Sudah 'taken' sebelumnya juga dianggap sukses (idempoten).
    if (!rows[0]) {
      const exists = await q(`SELECT 1 FROM dose_events WHERE id = $1 AND device_id = $2`, [id, dev.id]);
      if (!exists[0]) return json({ error: "Dosis tidak ditemukan." }, 404);
    }
    await q(STOCK_APPLY, [id]);
    return json({ ok: true });
  }

  if (action === "snooze") {
    const rows = await q(
      `UPDATE dose_events
       SET snooze_until = now() + ($3::int * interval '1 minute'),
           notify_count = 0,
           last_notified_at = NULL
       WHERE id = $1 AND device_id = $2 AND status = 'pending'
       RETURNING id`,
      [id, dev.id, SNOOZE_MINUTES],
    );
    if (!rows[0]) return json({ error: "Dosis tidak ditemukan atau sudah dikonfirmasi." }, 404);
    return json({ ok: true, minutes: SNOOZE_MINUTES });
  }

  return json({ error: "Aksi tidak dikenal." }, 400);
}
