"use client";

import { colorHex } from "@/lib/colors";
import { DAY_SHORT, Med, longDate, lowStock } from "./types";

function schedule(m: Med): string {
  const days = m.days.length === 7 ? "Setiap hari" : m.days.map((d) => DAY_SHORT[d]).join(", ");
  if (m.end_date) return `${days}, sampai ${longDate(m.end_date)}`;
  if (m.start_date && m.start_date > m.today) return `${days}, mulai ${longDate(m.start_date)}`;
  return days;
}

export default function Meds({
  meds,
  onAdd,
  onEdit,
  onToggle,
  onRestock,
}: {
  meds: Med[];
  onAdd: () => void;
  onEdit: (m: Med) => void;
  onToggle: (m: Med) => void;
  onRestock: (m: Med) => void;
}) {
  return (
    <>
      <div className="page-head">
        <h2 className="headline">Obat saya</h2>
        <button className="btn primary" onClick={onAdd}>
          Tambah obat
        </button>
      </div>
      {meds.length === 0 && <p className="empty">Belum ada obat.</p>}
      <ul className="med-list">
        {meds.map((m) => (
          <li key={m.id} className={`med${m.active ? "" : " off"}`} style={{ borderLeftColor: colorHex(m.color) }}>
            <div className="med-top">
              <div>
                <b className="med-name">{m.name}</b>
                {m.dose_note && <span className="muted">{m.dose_note}</span>}
              </div>
              <label className="switch">
                <input type="checkbox" checked={m.active} onChange={() => onToggle(m)} aria-label={`Pengingat ${m.name}`} />
                <span />
              </label>
            </div>
            <div className="chips">
              {m.times.map((t) => (
                <span className="chip" key={t}>
                  {t}
                </span>
              ))}
            </div>
            <p className="muted">{m.active ? schedule(m) : "Pengingat dimatikan"}</p>
            {m.stock !== null && <p className={lowStock(m) ? "warn-text" : "muted"}>Sisa stok {m.stock}</p>}
            <div className="row">
              <button className="btn small" onClick={() => onEdit(m)}>
                Ubah
              </button>
              {m.stock !== null && (
                <button className="btn small" onClick={() => onRestock(m)}>
                  Tambah stok
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
