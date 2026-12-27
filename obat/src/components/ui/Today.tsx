"use client";

import { colorHex } from "@/lib/colors";
import { formatClock, nowHHMM } from "@/lib/client";
import { DAY_SHORT, Dose, Mark, Med, ReportRow, lowStock, shiftDate, weekday } from "./types";

/** Kotak obat mingguan: satu kompartemen per hari, terisi sesuai obat yang sudah diminum. */
function PillBox({ today, rows, doses }: { today: string; rows: ReportRow[]; doses: Dose[] }) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
  return (
    <ol className="pillbox" aria-label="Kepatuhan 7 hari terakhir">
      {days.map((d) => {
        const isToday = d === today;
        const list = isToday ? doses.map((x) => x.status) : rows.filter((r) => r.local_date === d).map((r) => r.status);
        const taken = list.filter((s) => s === "taken").length;
        const missed = list.some((s) => s === "missed");
        const full = list.length > 0 && taken === list.length;
        const pct = list.length ? Math.round((taken / list.length) * 100) : 0;
        return (
          <li key={d} className={`cell${isToday ? " today" : ""}${full ? " full" : ""}${missed ? " missed" : ""}`}>
            <span className="cell-day">{DAY_SHORT[weekday(d)]}</span>
            <span className="cell-box" aria-label={list.length ? `${taken} dari ${list.length} diminum` : "tidak ada jadwal"}>
              <span className="cell-fill" style={{ height: `${pct}%` }} />
              <span className="cell-mark">{full ? "✓" : missed ? "!" : ""}</span>
            </span>
            <span className="cell-date">{Number(d.slice(8))}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function Today({
  today,
  tz,
  doses,
  rows,
  meds,
  busy,
  onMark,
  onAdd,
  onRestock,
}: {
  today: string;
  tz: string;
  doses: Dose[];
  rows: ReportRow[];
  meds: Med[];
  busy: string | null;
  onMark: (d: Dose, s: Mark) => void;
  onAdd: () => void;
  onRestock: (m: Med) => void;
}) {
  const now = nowHHMM(tz);
  const taken = doses.filter((d) => d.status === "taken").length;
  const open = doses.filter((d) => d.status === null || d.status === "pending");
  const next = open.find((d) => d.dose_time >= now);
  const late = open.filter((d) => d.dose_time < now).length;

  let headline = "Belum ada jadwal hari ini";
  if (doses.length) {
    if (taken === doses.length) headline = "Semua obat hari ini sudah diminum";
    else if (late) headline = `${late} obat belum dicatat`;
    else if (next) headline = `Berikutnya ${next.name}, jam ${next.dose_time}`;
    else headline = "Jadwal hari ini selesai";
  }

  return (
    <>
      <section className="summary">
        <h2 className="headline">{headline}</h2>
        {doses.length > 0 && (
          <p className="muted">
            {taken} dari {doses.length} sudah diminum
          </p>
        )}
        <PillBox today={today} rows={rows} doses={doses} />
      </section>

      {meds.filter(lowStock).map((m) => (
        <div className="banner warn stock" key={m.id}>
          <span>
            Stok <b>{m.name}</b> tinggal {m.stock}
          </span>
          <button className="btn small" onClick={() => onRestock(m)}>
            Tambah stok
          </button>
        </div>
      ))}

      {doses.length === 0 && (
        <div className="empty">
          <p>{meds.length === 0 ? "Tambahkan obat pertama Anda, lalu aplikasi akan mengingatkan tepat waktu." : "Tidak ada obat yang dijadwalkan hari ini."}</p>
          <button className="btn primary" onClick={onAdd}>
            Tambah obat
          </button>
        </div>
      )}

      <ul className="timeline">
        {doses.map((d) => {
          const key = `${d.medication_id}|${d.dose_time}`;
          const done = d.status === "taken" || d.status === "skipped";
          const snoozed = d.status === "pending" && d.snooze_until && new Date(d.snooze_until) > new Date();
          let note = "";
          if (d.status === "taken") note = d.taken_at ? `Diminum ${formatClock(d.taken_at, tz)}` : "Sudah diminum";
          else if (d.status === "skipped") note = "Dilewati";
          else if (d.status === "missed") note = "Terlewat";
          else if (snoozed) note = `Ditunda sampai ${formatClock(d.snooze_until as string, tz)}`;
          else if (d.dose_time <= now) note = "Sudah waktunya";
          return (
            <li key={key} className={`dose ${d.status ?? "upcoming"}${!done && d.dose_time <= now ? " due" : ""}`}>
              <div className="dose-card" style={{ borderLeftColor: colorHex(d.color) }}>
                <div className="dose-info">
                  <time className="dose-time">{d.dose_time}</time>
                  <b>{d.name}</b>
                  {d.dose_note && <span>{d.dose_note}</span>}
                  {note && <em>{note}</em>}
                  {done ? (
                    <button className="link" disabled={busy === key} onClick={() => onMark(d, "undo")}>
                      Batalkan
                    </button>
                  ) : (
                    <button className="link" disabled={busy === key} onClick={() => onMark(d, "skipped")}>
                      Lewati
                    </button>
                  )}
                </div>
                <button
                  className="check"
                  aria-pressed={d.status === "taken"}
                  disabled={busy === key || d.status === "taken"}
                  onClick={() => onMark(d, "taken")}
                >
                  <span aria-hidden>✓</span>
                  <small>{d.status === "taken" ? "Sudah" : "Minum"}</small>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
