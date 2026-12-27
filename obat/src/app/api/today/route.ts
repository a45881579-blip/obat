import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { generateEvents } from "@/lib/dose";
import { BACKFILL_MISSED, PENDING_FOR_DEVICE, TODAY_FOR_DEVICE } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Jadwal hari ini + dosis yang sedang menunggu konfirmasi (untuk layar alarm). */
export async function GET(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  await generateEvents(dev.id);
  await q(BACKFILL_MISSED, [dev.id]);
  const [doses, pending] = await Promise.all([q(TODAY_FOR_DEVICE, [dev.id]), q(PENDING_FOR_DEVICE, [dev.id])]);
  return json({ doses, pending, tz: dev.tz });
}
