import { timingSafeEqual } from "node:crypto";
import { json } from "@/lib/auth";
import { runTick } from "@/lib/dose";
import { pushConfigured } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const key = new URL(req.url).searchParams.get("key") ?? "";
  return (bearer !== "" && safeEqual(bearer, secret)) || (key !== "" && safeEqual(key, secret));
}

async function handle(req: Request) {
  if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 16) {
    return json({ error: "CRON_SECRET belum diisi (minimal 16 karakter)." }, 503);
  }
  if (!authorized(req)) return json({ error: "Tidak diizinkan." }, 401);
  if (!pushConfigured()) return json({ error: "Kunci VAPID belum diisi." }, 503);
  const result = await runTick();
  return json({ ok: true, at: new Date().toISOString(), ...result });
}

export const GET = handle;
export const POST = handle;
