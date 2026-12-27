"use client";

import { useState } from "react";
import { COLORS } from "@/lib/colors";
import { DAY_SHORT, Med } from "./types";
import Sheet from "./Sheet";

export type MedPayload = {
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

const RULES = ["Sebelum makan", "Sesudah makan", "Saat makan", "Sebelum tidur"];
const PRESETS = [
  { label: "1x sehari", times: ["08:00"] },
  { label: "2x sehari", times: ["08:00", "20:00"] },
  { label: "3x sehari", times: ["07:00", "13:00", "19:00"] },
];

export default function MedForm({
  med,
  onClose,
  onSave,
  onDelete,
}: {
  med: Med | null;
  onClose: () => void;
  onSave: (p: MedPayload) => Promise<string | null>;
  onDelete: () => Promise<void>;
}) {
  const [name, setName] = useState(med?.name ?? "");
  const [doseNote, setDoseNote] = useState(med?.dose_note ?? "");
  const [times, setTimes] = useState<string[]>(med?.times ?? ["08:00"]);
  const [days, setDays] = useState<number[]>(med?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [startDate, setStart] = useState(med?.start_date ?? "");
  const [endDate, setEnd] = useState(med?.end_date ?? "");
  const [stock, setStock] = useState(med?.stock === null || med?.stock === undefined ? "" : String(med.stock));
  const [perDose, setPerDose] = useState(String(med?.per_dose ?? 1));
  const [color, setColor] = useState(med?.color ?? "biru");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const err = await onSave({
      name,
      doseNote,
      times: times.filter(Boolean),
      days,
      startDate: startDate || null,
      endDate: endDate || null,
      stock: stock === "" ? null : Number(stock),
      perDose: Number(perDose) || 1,
      color,
    });
    setSaving(false);
    if (err) setError(err);
  };

  return (
    <Sheet title={med ? "Ubah obat" : "Tambah obat"} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          <span>Nama obat</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="mis. Amlodipin 5 mg" required />
        </label>

        <div className="field">
          <span>Aturan minum</span>
          <div className="chips">
            {RULES.map((r) => (
              <button type="button" key={r} className="toggle" aria-pressed={doseNote === r} onClick={() => setDoseNote(doseNote === r ? "" : r)}>
                {r}
              </button>
            ))}
          </div>
          <input type="text" value={doseNote} onChange={(e) => setDoseNote(e.target.value)} maxLength={120} placeholder="atau tulis sendiri" aria-label="Aturan minum" />
        </div>

        <div className="field">
          <span>Jam minum</span>
          <div className="chips">
            {PRESETS.map((p) => (
              <button type="button" key={p.label} className="toggle" aria-pressed={times.join() === p.times.join()} onClick={() => setTimes(p.times)}>
                {p.label}
              </button>
            ))}
          </div>
          {times.map((t, i) => (
            <div className="time-row" key={i}>
              <input type="time" value={t} required aria-label={`Jam ke-${i + 1}`} onChange={(e) => setTimes((a) => a.map((x, j) => (j === i ? e.target.value : x)))} />
              {times.length > 1 && (
                <button type="button" className="btn small" onClick={() => setTimes((a) => a.filter((_, j) => j !== i))}>
                  Hapus jam
                </button>
              )}
            </div>
          ))}
          {times.length < 12 && (
            <button type="button" className="link" onClick={() => setTimes((a) => [...a, "12:00"])}>
              + Tambah jam
            </button>
          )}
        </div>

        <fieldset className="field">
          <legend>Hari</legend>
          <div className="days">
            {DAY_SHORT.map((d, i) => (
              <button type="button" key={d} className="toggle" aria-pressed={days.includes(i)} onClick={() => setDays((a) => (a.includes(i) ? a.filter((x) => x !== i) : [...a, i].sort()))}>
                {d}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="pair">
          <label className="field">
            <span>Mulai</span>
            <input type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="field">
            <span>Selesai</span>
            <input type="date" value={endDate} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <p className="muted hint">Kosongkan tanggal bila obat diminum terus.</p>

        <div className="pair">
          <label className="field">
            <span>Stok sekarang</span>
            <input type="number" inputMode="numeric" min={0} max={10000} value={stock} onChange={(e) => setStock(e.target.value)} placeholder="opsional" />
          </label>
          <label className="field">
            <span>Sekali minum</span>
            <input type="number" inputMode="numeric" min={1} max={20} value={perDose} onChange={(e) => setPerDose(e.target.value)} />
          </label>
        </div>

        <fieldset className="field">
          <legend>Warna penanda</legend>
          <div className="swatches">
            {COLORS.map((c) => (
              <button type="button" key={c.id} className="swatch" style={{ background: c.hex }} aria-label={c.label} aria-pressed={color === c.id} onClick={() => setColor(c.id)} />
            ))}
          </div>
        </fieldset>

        {error && <p className="banner err" role="alert">{error}</p>}
        <button className="btn primary wide" type="submit" disabled={saving}>
          {saving ? "Menyimpan…" : "Simpan obat"}
        </button>

        {med && !confirming && (
          <button type="button" className="link danger" onClick={() => setConfirming(true)}>
            Hapus obat ini
          </button>
        )}
        {med && confirming && (
          <div className="banner err">
            <p>Hapus {med.name} beserta riwayatnya? Kalau hanya ingin berhenti diingatkan, cukup matikan sakelarnya.</p>
            <div className="row">
              <button type="button" className="btn danger" onClick={onDelete}>
                Ya, hapus
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                Tidak jadi
              </button>
            </div>
          </div>
        )}
      </form>
    </Sheet>
  );
}
