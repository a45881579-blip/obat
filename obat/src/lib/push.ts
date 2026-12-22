import webpush from "web-push";
import { q } from "./db";

let configured = false;

export function pushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configure() {
  if (configured) return;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY belum diisi.");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", pub, priv);
  configured = true;
}

type Sub = { endpoint: string; p256dh: string; auth: string };

export type PushPayload = {
  title: string;
  body: string;
  tag: string;
  eventId?: number;
  deviceId: string;
  url?: string;
  test?: boolean;
};

/** Kirim ke semua langganan milik satu perangkat. Mengembalikan jumlah yang berhasil. */
export async function sendToDevice(deviceId: string, payload: PushPayload): Promise<{ sent: number; failed: number }> {
  configure();
  const subs = await q<Sub>("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE device_id = $1", [deviceId]);
  let sent = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 300, urgency: "high" },
        );
        sent++;
      } catch (err: unknown) {
        failed++;
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          // langganan sudah tidak berlaku (aplikasi dihapus / izin dicabut)
          await q("DELETE FROM push_subscriptions WHERE endpoint = $1", [s.endpoint]);
        } else {
          console.error("push gagal", code, (err as Error).message);
        }
      }
    }),
  );
  return { sent, failed };
}
