import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function parseId(raw: string): number | null {
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}

/** Aktif/nonaktifkan obat. */
export async function PATCH(req: Request, ctx: Ctx) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const id = parseId((await ctx.params).id);
  if (id === null) return json({ error: "ID tidak valid." }, 400);

  let body: { active?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }
  if (typeof body.active !== "boolean") return json({ error: "Nilai 'active' harus true/false." }, 400);

  const rows = await q(
    `UPDATE medications SET active = $1 WHERE id = $2 AND device_id = $3 RETURNING id, active`,
    [body.active, id, dev.id],
  );
  if (!rows[0]) return json({ error: "Obat tidak ditemukan." }, 404);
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
