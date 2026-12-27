"use client";

import { useState } from "react";
import { colorHex } from "@/lib/colors";
import { ReportRow, longDate, shiftDate } from "./types";

const STATUS = { taken: "Diminum", missed: "Terlewat", skipped: "Dilewati", pending: "Menunggu" } as const;

function summarize(rows: ReportRow[]) {
  const done = rows.filter((r) => r.status !== "pending");
  const taken = done.filter((r) => r.status === "taken").length;
  return { total: done.length, taken, pct: done.length ? Math.round((taken / done.length) * 100) : null };
}

export default function Report({ today, rows, onShare }: { today: string; rows: ReportRow[]; onShare: (t: string) => void }) {
  const [range, setRange] = useState<7 | 30>(7);
  const [showAll, setShowAll] = useState(false);
  const from = shiftDate(today, -(range - 1));
  const list = rows.filter((r) => r.local_date >= from);
  const all = summarize(list);
  const meds = Array.from(new Set(list.map((r) => r.medication_id))).map((id) => {
    const own = list.filter((r) => r.medication_id === id);
    return { id, name: own[0].name, color: own[0].color, ...summarize(own) };
  });
  const dates = Array.from(new Set(list.map((r) => r.local_date)));

  const share = () =>
    onShare(
      [
        `Laporan minum obat ${range} hari terakhir (sampai ${longDate(today)})`,
        `Kepatuhan: ${all.pct ?? 0}% (${all.taken} dari ${all.total} jadwal)`,
        ...meds.map((m) => `- ${m.name}: ${m.taken} dari ${m.total}`),
      ].join("\n"),
    );

  return (
    <>
      <div className="page-head">
        <h2 className="headline">Laporan</h2>
        <div className="segment" role="group" aria-label="Rentang laporan">
          {([7, 30] as const).map((n) => (
            <button key={n} aria-pressed={range === n} onClick={() => setRange(n)}>
              {n} hari
            </button>
          ))}
        </div>
      </div>

      {all.pct === null ? (
        <p className="empty">Belum ada catatan. Laporan terisi setelah jadwal pertama lewat.</p>
      ) : (
        <>
          <section className="card score">
            <strong>{all.pct}%</strong>
            <p>
              {all.taken} dari {all.total} jadwal diminum
            </p>
          </section>

          <section className="card">
            {meds.map((m) => (
              <div className="bar-row" key={m.id}>
                <div className="bar-label">
                  <b>{m.name}</b>
                  <span>
                    {m.taken}/{m.total}
                  </span>
                </div>
                <div className="bar">
                  <span style={{ width: `${m.pct ?? 0}%`, background: colorHex(m.color) }} />
                </div>
              </div>
            ))}
            <button className="btn wide" onClick={share}>
              Kirim ke keluarga atau dokter
            </button>
          </section>

          <section className="card">
            {dates.slice(0, showAll ? dates.length : 3).map((d) => (
              <div key={d} className="day-group">
                <h3>{longDate(d)}</h3>
                <ul>
                  {list
                    .filter((r) => r.local_date === d)
                    .map((r) => (
                      <li key={`${r.medication_id}${r.dose_time}`}>
                        <time>{r.dose_time}</time>
                        <span>{r.name}</span>
                        <em className={`tag ${r.status}`}>{STATUS[r.status]}</em>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {dates.length > 3 && (
              <button className="link" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Ringkas" : "Lihat semua hari"}
              </button>
            )}
          </section>
        </>
      )}
    </>
  );
}
