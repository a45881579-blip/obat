import { json, requireDevice, unauthorized } from "@/lib/auth";
import { pushConfigured, sendToDevice } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Kirim notifikasi uji ke semua HP yang terhubung dengan kode ini. */
export async function POST(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  if (!pushConfigured()) {
    return json({ error: "Kunci VAPID belum diisi di Vercel (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)." }, 503);
  }
  const r = await sendToDevice(dev.id, {
    title: "💊 Saatnya minum obat (TES)",
    body: "Ini notifikasi uji. Jika Anda melihat ini, pengingat berfungsi.",
    tag: "obat-test",
    deviceId: dev.id,
    url: "/",
    test: true,
  });
  if (r.sent === 0) {
    return json({ error: "Belum ada HP yang berlangganan notifikasi. Tekan 'Aktifkan alarm' dahulu.", ...r }, 409);
  }
  return json({ ok: true, ...r });
}
