import { json } from "@/lib/auth";
import { pushConfigured } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({
    pushReady: pushConfigured(),
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    dbReady: Boolean(process.env.DATABASE_URL),
  });
}
