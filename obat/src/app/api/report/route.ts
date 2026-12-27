import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { BACKFILL_MISSED, REPORT_FOR_DEVICE } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  const days = new URL(req.url).searchParams.get("days") === "7" ? 7 : 30;
  await q(BACKFILL_MISSED, [dev.id]);
  const rows = await q(REPORT_FOR_DEVICE, [dev.id, days]);
  return json({ rows, days });
}
