import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";
import { generateEvents } from "@/lib/dose";
import { PENDING_FOR_DEVICE, RECENT_FOR_DEVICE } from "@/lib/sql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Dipanggil layar utama tiap beberapa detik. Sekaligus membuat dosis yang jatuh tempo,
 * sehingga alarm tetap berbunyi saat aplikasi terbuka walaupun cron belum dipasang.
 */
export async function GET(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  await generateEvents(dev.id);
  const [pending, recent] = await Promise.all([
    q(PENDING_FOR_DEVICE, [dev.id]),
    q(RECENT_FOR_DEVICE, [dev.id]),
  ]);
  return json({ pending, recent, now: new Date().toISOString(), tz: dev.tz });
}
