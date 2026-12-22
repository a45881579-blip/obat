import { q } from "@/lib/db";
import { json, requireDevice, unauthorized } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SubBody = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

export async function POST(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();

  let body: { subscription?: SubBody };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Permintaan tidak valid." }, 400);
  }
  const s = body.subscription;
  const endpoint = s?.endpoint;
  const p256dh = s?.keys?.p256dh;
  const auth = s?.keys?.auth;
  if (
    typeof endpoint !== "string" || !endpoint.startsWith("https://") || endpoint.length > 1000 ||
    typeof p256dh !== "string" || typeof auth !== "string"
  ) {
    return json({ error: "Langganan notifikasi tidak valid." }, 400);
  }

  await q(
    `INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET device_id = EXCLUDED.device_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [endpoint, dev.id, p256dh, auth],
  );
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const dev = await requireDevice(req);
  if (!dev) return unauthorized();
  let body: { endpoint?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* tanpa body: hapus semua milik perangkat */
  }
  if (typeof body.endpoint === "string") {
    await q("DELETE FROM push_subscriptions WHERE endpoint = $1 AND device_id = $2", [body.endpoint, dev.id]);
  } else {
    await q("DELETE FROM push_subscriptions WHERE device_id = $1", [dev.id]);
  }
  return json({ ok: true });
}
