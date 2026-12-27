// Helper sisi browser.

export type NativeBridge = {
  setDeviceId(id: string): void;
  sync(): void;
  stopAlarm(action: string): void;
  doseTaken(name: string, time: string): void;
  testAlarm(): void;
  openSetup(): void;
  /** Tidak ada di APK versi lama. */
  share?(text: string): void;
  status(): string;
};

declare global {
  interface Window {
    /** Hanya ada di dalam aplikasi Android Obat. */
    ObatNative?: NativeBridge;
  }
}

const KEY = "obat.deviceId";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isDeviceId(v: string): boolean {
  return UUID_RE.test(v);
}

export function loadDeviceId(): string {
  try {
    // Aplikasi Android mengirim kode perangkatnya lewat ?device=... (hanya diterima di dalam aplikasi).
    if (window.ObatNative) {
      const fromUrl = new URLSearchParams(window.location.search).get("device");
      if (fromUrl && isDeviceId(fromUrl)) {
        const id = fromUrl.toLowerCase();
        localStorage.setItem(KEY, id);
        window.history.replaceState(null, "", window.location.pathname);
        return id;
      }
    }
    const saved = localStorage.getItem(KEY);
    if (saved && isDeviceId(saved)) return saved;
    const fresh = crypto.randomUUID();
    localStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

export function saveDeviceId(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* abaikan */
  }
  try {
    window.ObatNative?.setDeviceId(id);
  } catch {
    /* abaikan */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = Record<string, unknown>>(
  deviceId: string,
  path: string,
  init: Omit<RequestInit, "body"> & { body?: unknown } = {},
): Promise<T> {
  const { body, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      cache: "no-store",
      headers: { "content-type": "application/json", "x-device-id": deviceId, ...(headers as Record<string, string>) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Tidak ada koneksi internet.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error || `Terjadi kesalahan (${res.status}).`, res.status);
  return data as T;
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function nowHHMM(tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export function formatClock(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("id-ID", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(iso))
    .replace(".", ":");
}
