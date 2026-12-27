export type Med = {
  id: string;
  name: string;
  dose_note: string;
  times: string[];
  active: boolean;
  days: number[];
  start_date: string | null;
  end_date: string | null;
  stock: number | null;
  per_dose: number;
  color: string;
  today: string;
};
export type Dose = {
  medication_id: string;
  name: string;
  dose_note: string;
  color: string;
  dose_time: string;
  local_date: string;
  status: "pending" | "taken" | "missed" | "skipped" | null;
  taken_at: string | null;
  snooze_until: string | null;
};
export type Pending = { id: string; dose_time: string; name: string; dose_note: string };
export type ReportRow = {
  local_date: string;
  dose_time: string;
  status: "pending" | "taken" | "missed" | "skipped";
  medication_id: string;
  name: string;
  color: string;
};
export type Mark = "taken" | "skipped" | "undo";

export const DAY_SHORT = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export function longDate(date: string): string {
  return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
/** Stok dianggap menipis bila tinggal cukup untuk 3 hari atau kurang. */
export function lowStock(m: Med): boolean {
  return m.active && m.stock !== null && m.stock <= m.per_dose * m.times.length * 3;
}
