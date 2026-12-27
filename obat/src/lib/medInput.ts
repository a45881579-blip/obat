import { TIME_RE } from "./auth";
import { COLOR_IDS } from "./colors";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type MedInput = {
  name: string;
  doseNote: string;
  times: string[];
  days: number[];
  startDate: string | null;
  endDate: string | null;
  stock: number | null;
  perDose: number;
  color: string;
};

function date(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : undefined;
}

/** Memeriksa isian obat. Mengembalikan pesan kesalahan (string) atau data bersih. */
export function parseMed(body: Record<string, unknown>): MedInput | string {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const doseNote = typeof body.doseNote === "string" ? body.doseNote.trim() : "";
  const times = Array.isArray(body.times)
    ? Array.from(new Set(body.times.filter((t): t is string => typeof t === "string" && TIME_RE.test(t)))).sort()
    : [];
  const days = Array.isArray(body.days)
    ? Array.from(new Set(body.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))).sort()
    : [0, 1, 2, 3, 4, 5, 6];
  const startDate = date(body.startDate);
  const endDate = date(body.endDate);
  const stock = body.stock === null || body.stock === undefined || body.stock === "" ? null : Number(body.stock);
  const perDose = body.perDose === undefined ? 1 : Number(body.perDose);
  const color = typeof body.color === "string" && COLOR_IDS.includes(body.color) ? body.color : "biru";

  if (!name || name.length > 80) return "Isi nama obat (maksimal 80 huruf).";
  if (doseNote.length > 120) return "Aturan minum maksimal 120 huruf.";
  if (times.length === 0 || times.length > 12) return "Isi 1 sampai 12 jam minum.";
  if (days.length === 0) return "Pilih minimal satu hari.";
  if (startDate === undefined || endDate === undefined) return "Tanggal tidak valid.";
  if (startDate && endDate && endDate < startDate) return "Tanggal selesai harus setelah tanggal mulai.";
  if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 10000)) return "Stok harus angka 0 sampai 10000.";
  if (!Number.isInteger(perDose) || perDose < 1 || perDose > 20) return "Jumlah sekali minum harus 1 sampai 20.";
  return { name, doseNote, times, days, startDate, endDate, stock, perDose, color };
}
