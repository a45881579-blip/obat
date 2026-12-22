import { q } from "./db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidDeviceId(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Device = { id: string; tz: string };

/**
 * Perangkat dikenali dari kode acak (UUID) di header `x-device-id`.
 * Kode ini bersifat rahasia: siapa pun yang memilikinya bisa melihat jadwal.
 */
export async function requireDevice(req: Request): Promise<Device | null> {
  const id = req.headers.get("x-device-id");
  if (!isValidDeviceId(id)) return null;
  const rows = await q<Device>("SELECT id, tz FROM devices WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function unauthorized(): Response {
  return json({ error: "Perangkat tidak dikenali. Muat ulang halaman." }, 401);
}
