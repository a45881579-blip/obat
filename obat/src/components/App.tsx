"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  formatClock,
  isDeviceId,
  loadDeviceId,
  nowHHMM,
  saveDeviceId,
  urlBase64ToUint8Array,
} from "@/lib/client";

type Med = { id: string; name: string; dose_note: string; times: string[]; active: boolean };
type Pending = { id: string; dose_time: string; due_at: string; name: string; dose_note: string };
type Recent = {
  id: string;
  dose_time: string;
  due_at: string;
  status: "pending" | "taken" | "missed";
  taken_at: string | null;
  snooze_until: string | null;
  name: string;
  dose_note: string;
};
type Config = { pushReady: boolean; vapidPublicKey: string | null; dbReady: boolean };
interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type NativeStatus = { alarms: number; notif: boolean; fullScreen: boolean; battery: boolean };

const SPEECH_TEXT = "Saatnya minum obat";

function speak() {
  try {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(SPEECH_TEXT);
    u.lang = "id-ID";
    u.rate = 0.9;
    u.volume = 1;
    window.speechSynthesis.speak(u);
  } catch {
    /* tidak didukung */
  }
}

function stopSpeech() {
  try {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  } catch {
    /* abaikan */
  }
}

export default function App() {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [config, setConfig] = useState<Config | null>(null);
  const [tz, setTz] = useState("Asia/Jakarta");
  const [meds, setMeds] = useState<Med[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [subscribed, setSubscribed] = useState(false);
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [native, setNative] = useState<NativeStatus | null>(null);

  // form tambah obat
  const [name, setName] = useState("");
  const [doseNote, setDoseNote] = useState("");
  const [times, setTimes] = useState<string[]>(["08:00"]);

  // kode sinkron
  const [codeInput, setCodeInput] = useState("");

  const audioRef = useRef<HTMLAudioElement>(null);
  const deviceRef = useRef<string | null>(null);
  const alarmOnRef = useRef(false);

  const alarmOn = pending.length > 0;
  alarmOnRef.current = alarmOn;

  const fail = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : "Terjadi kesalahan.");
  }, []);

  // ---------- pemuatan data ----------
  const loadMeds = useCallback(async () => {
    const id = deviceRef.current;
    if (!id) return;
    try {
      const r = await api<{ meds: Med[]; tz: string }>(id, "/api/meds");
      setMeds(r.meds);
      setTz(r.tz);
      try {
        window.ObatNative?.sync();
      } catch {
        /* abaikan */
      }
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  const readNative = useCallback(() => {
    try {
      if (window.ObatNative) setNative(JSON.parse(window.ObatNative.status()) as NativeStatus);
    } catch {
      /* abaikan */
    }
  }, []);

  const loadPending = useCallback(async () => {
    const id = deviceRef.current;
    if (!id) return;
    try {
      const r = await api<{ pending: Pending[]; recent: Recent[]; tz: string }>(id, "/api/pending");
      setPending(r.pending);
      setRecent(r.recent);
      setTz(r.tz);
    } catch (e) {
      // gagal sesaat (mis. sinyal hilang) tidak perlu mengganggu layar
      if (e instanceof ApiError && e.status !== 0) fail(e);
    }
  }, [fail]);

  // ---------- inisialisasi ----------
  useEffect(() => {
    const id = loadDeviceId();
    deviceRef.current = id;
    setDeviceId(id);
    try {
      window.ObatNative?.setDeviceId(id);
    } catch {
      /* abaikan */
    }
    readNative();
    setStandalone(window.matchMedia("(display-mode: standalone)").matches);
    setPerm("Notification" in window ? Notification.permission : "unsupported");

    const onBip = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallEvent);
    };
    const onInstalled = () => {
      setInstallEvt(null);
      setStandalone(true);
      setNotice("Aplikasi Obat sudah terpasang di layar utama.");
    };
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);

    (async () => {
      try {
        const clientTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
        const cfg = (await fetch("/api/config", { cache: "no-store" }).then((r) => r.json())) as Config;
        setConfig(cfg);
        await api(id, "/api/device", { method: "POST", body: { deviceId: id, tz: clientTz } });

        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
          await navigator.serviceWorker.ready;
          if ("PushManager" in window) {
            const sub = await reg.pushManager.getSubscription();
            setSubscribed(Boolean(sub));
            if (sub && Notification.permission === "granted") {
              // pastikan langganan ini terhubung dengan kode perangkat saat ini
              await api(id, "/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } }).catch(() => {});
            }
          }
        }
        await Promise.all([loadMeds(), loadPending()]);
      } catch (e) {
        fail(e);
      } finally {
        setBooted(true);
      }
    })();

    const onMessage = (ev: MessageEvent) => {
      const t = (ev.data as { type?: string } | null)?.type;
      if (t === "dose-due" || t === "refresh") void loadPending();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);

    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadPending();
        readNative();
      }
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void loadPending();
        readNative();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBip);
      window.removeEventListener("appinstalled", onInstalled);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(poll);
    };
  }, [fail, loadMeds, loadPending, readNative]);

  // ---------- alarm ----------
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!alarmOn) {
      audio.pause();
      audio.currentTime = 0;
      stopSpeech();
      setBlocked(false);
      return;
    }

    // Di dalam aplikasi Android, suara & ucapan dipegang oleh alarm sistem.
    if (window.ObatNative) return;

    audio.loop = true;
    audio.volume = 1;
    audio
      .play()
      .then(() => setBlocked(false))
      .catch(() => setBlocked(true));

    speak();
    const sp = window.setInterval(speak, 7000);
    const vib = window.setInterval(() => navigator.vibrate?.([500, 200, 500, 200, 900]), 2600);
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => {
        lock = l;
      })
      .catch(() => {});
    const prevTitle = document.title;
    document.title = "⏰ Saatnya minum obat";

    return () => {
      window.clearInterval(sp);
      window.clearInterval(vib);
      lock?.release().catch(() => {});
      document.title = prevTitle;
      audio.pause();
      audio.currentTime = 0;
      stopSpeech();
    };
  }, [alarmOn]);

  const forcePlay = () => {
    const a = audioRef.current;
    if (a && alarmOnRef.current && a.paused) {
      a.play().then(() => setBlocked(false)).catch(() => {});
    }
  };

  const testRing = () => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = 0;
    a.volume = 1;
    a.play().catch(() => setError("Browser menolak memutar suara. Ketuk layar lalu coba lagi."));
    speak();
    window.setTimeout(() => {
      if (!alarmOnRef.current) {
        a.pause();
        a.currentTime = 0;
        stopSpeech();
      }
    }, 3600);
  };

  // ---------- aksi ----------
  const act = async (id: string, action: "taken" | "snooze") => {
    if (!deviceId) return;
    const item = pending.find((x) => x.id === id);
    setPending((p) => p.filter((x) => x.id !== id));
    try {
      window.ObatNative?.stopAlarm(action);
      if (action === "taken" && item) window.ObatNative?.doseTaken(item.name, item.dose_time);
    } catch {
      /* abaikan */
    }
    try {
      await api(deviceId, `/api/events/${id}/${action}`, { method: "POST" });
    } catch (e) {
      fail(e);
    }
    void loadPending();
  };

  const snoozeAll = async () => {
    if (!deviceId) return;
    const ids = pending.map((p) => p.id);
    setPending([]);
    try {
      window.ObatNative?.stopAlarm("snooze");
    } catch {
      /* abaikan */
    }
    await Promise.all(ids.map((id) => api(deviceId, `/api/events/${id}/snooze`, { method: "POST" }).catch(fail)));
    void loadPending();
  };

  const enableAlarm = async () => {
    if (!deviceId || !config) return;
    setError(null);
    setBusy("enable");
    try {
      // buka kunci audio selagi ada sentuhan pengguna
      const a = audioRef.current;
      if (a) {
        a.volume = 1;
        a.play()
          .then(() => window.setTimeout(() => !alarmOnRef.current && (a.pause(), (a.currentTime = 0)), 900))
          .catch(() => {});
      }
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        setPerm("unsupported");
        throw new Error("Browser ini tidak mendukung notifikasi push. Gunakan Chrome di Android.");
      }
      if (!config.vapidPublicKey) throw new Error("Server belum diatur (kunci VAPID kosong). Lihat panduan README.");

      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") {
        throw new Error("Izin notifikasi ditolak. Buka Pengaturan situs/aplikasi di HP dan izinkan Notifikasi untuk Obat.");
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
        });
      }
      await api(deviceId, "/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
      setSubscribed(true);
      setNotice("Alarm aktif di HP ini.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const sendTestPush = async () => {
    if (!deviceId) return;
    setBusy("push");
    setError(null);
    try {
      await api(deviceId, "/api/push/test", { method: "POST" });
      setNotice("Notifikasi uji dikirim. Lihat bilah notifikasi HP Anda.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    if (!installEvt) return;
    await installEvt.prompt();
    const r = await installEvt.userChoice;
    if (r.outcome === "accepted") setInstallEvt(null);
  };

  const addMed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId) return;
    setError(null);
    const clean = Array.from(new Set(times.filter(Boolean))).sort();
    if (!name.trim()) return setError("Isi nama obat.");
    if (clean.length === 0) return setError("Isi minimal satu jam minum.");
    setBusy("add");
    try {
      await api(deviceId, "/api/meds", { method: "POST", body: { name, doseNote, times: clean } });
      setName("");
      setDoseNote("");
      setTimes(["08:00"]);
      setNotice("Obat ditambahkan.");
      await Promise.all([loadMeds(), loadPending()]);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const toggleMed = async (m: Med) => {
    if (!deviceId) return;
    try {
      await api(deviceId, `/api/meds/${m.id}`, { method: "PATCH", body: { active: !m.active } });
      await loadMeds();
    } catch (e) {
      fail(e);
    }
  };

  const removeMed = async (m: Med) => {
    if (!deviceId) return;
    if (!window.confirm(`Hapus obat "${m.name}" beserta jadwalnya?`)) return;
    try {
      await api(deviceId, `/api/meds/${m.id}`, { method: "DELETE" });
      await Promise.all([loadMeds(), loadPending()]);
    } catch (e) {
      fail(e);
    }
  };

  const useOtherCode = async () => {
    const code = codeInput.trim().toLowerCase();
    if (!isDeviceId(code)) return setError("Format kode tidak valid.");
    setBusy("code");
    setError(null);
    try {
      await api(code, "/api/meds"); // 401 bila kode tidak ada
      saveDeviceId(code);
      window.location.reload();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? "Kode tidak ditemukan." : e instanceof Error ? e.message : "Gagal.");
    } finally {
      setBusy(null);
    }
  };

  const copyCode = async () => {
    if (!deviceId) return;
    try {
      await navigator.clipboard.writeText(deviceId);
      setNotice("Kode disalin.");
    } catch {
      setError("Tidak bisa menyalin. Tekan lama pada kode lalu salin manual.");
    }
  };

  // ---------- turunan ----------
  const next = useMemo(() => {
    const now = nowHHMM(tz);
    const all: { time: string; name: string; dose: string }[] = [];
    for (const m of meds) {
      if (!m.active) continue;
      for (const t of m.times) all.push({ time: t, name: m.name, dose: m.dose_note });
    }
    all.sort((a, b) => a.time.localeCompare(b.time));
    const upcoming = all.find((x) => x.time > now);
    if (upcoming) return { ...upcoming, tomorrow: false };
    return all[0] ? { ...all[0], tomorrow: true } : null;
    // pending ikut dependensi agar nilai "sekarang" ikut segar saat polling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meds, tz, pending, recent]);

  const alarmReady = perm === "granted" && subscribed;
  const allSetUp = alarmReady && standalone;

  if (!booted) {
    return (
      <main className="wrap">
        <audio ref={audioRef} src="/alarm.wav" loop preload="auto" />
        <p className="muted center pad">Memuat…</p>
      </main>
    );
  }

  return (
    <main className="wrap">
      <audio ref={audioRef} src="/alarm.wav" loop preload="auto" />

      <header className="top">
        <div className="logo" aria-hidden>
          💊
        </div>
        <div>
          <h1>Obat</h1>
          <p className="muted">Alarm pengingat minum obat</p>
        </div>
      </header>

      {error && (
        <div className="toast err" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)} aria-label="Tutup">
            ✕
          </button>
        </div>
      )}
      {notice && !error && (
        <div className="toast ok" role="status">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Tutup">
            ✕
          </button>
        </div>
      )}

      {config && !config.dbReady && (
        <div className="banner err">Database belum tersambung. Isi DATABASE_URL di Vercel lalu deploy ulang.</div>
      )}
      {config && config.dbReady && !config.pushReady && (
        <div className="banner warn">
          Kunci notifikasi (VAPID) belum diisi di Vercel. Alarm hanya akan berbunyi saat aplikasi ini sedang terbuka.
        </div>
      )}

      {/* ---------- Alarm Android (hanya di dalam aplikasi) ---------- */}
      {native && (
        <section className="card">
          <h2>Alarm Android</h2>
          <ul className="native-list">
            <li className={native.alarms > 0 ? "ok" : "bad"}>
              Jadwal alarm terpasang: <b>{native.alarms}</b>
            </li>
            <li className={native.notif ? "ok" : "bad"}>Notifikasi: {native.notif ? "diizinkan" : "belum diizinkan"}</li>
            <li className={native.fullScreen ? "ok" : "bad"}>
              Layar alarm saat terkunci: {native.fullScreen ? "aktif" : "belum aktif"}
            </li>
            <li className={native.battery ? "ok" : "bad"}>
              Baterai tanpa batas: {native.battery ? "aktif" : "belum aktif"}
            </li>
          </ul>
          <div className="row">
            <button className="btn" onClick={() => window.ObatNative?.testAlarm()}>
              🔊 Tes alarm
            </button>
            <button className="btn" onClick={() => window.ObatNative?.openSetup()}>
              ⚙ Periksa izin
            </button>
          </div>
          <p className="muted small">
            Alarm dipasang di sistem HP, jadi tetap berbunyi keras walau layar terkunci atau aplikasi ditutup. HP yang mati total
            tidak bisa membunyikan alarm.
          </p>
        </section>
      )}

      {/* ---------- Persiapan ---------- */}
      {!native && (
      <details className="card" open={!allSetUp}>
        <summary>
          <span>{allSetUp ? "✅ Persiapan selesai" : "Persiapan (3 langkah)"}</span>
        </summary>

        <ol className="steps">
          <li className={standalone ? "done" : ""}>
            <div className="step-head">
              <b>1. Pasang di layar utama</b>
              {standalone && <span className="tick">Terpasang</span>}
            </div>
            {!standalone && installEvt && (
              <button className="btn primary" onClick={install}>
                Pasang aplikasi Obat
              </button>
            )}
            {!standalone && !installEvt && (
              <p className="muted small">
                Di Chrome Android: ketuk menu <b>⋮</b> (kanan atas) lalu pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke
                layar utama</b>.
              </p>
            )}
          </li>

          <li className={alarmReady ? "done" : ""}>
            <div className="step-head">
              <b>2. Aktifkan alarm</b>
              {alarmReady && <span className="tick">Aktif</span>}
            </div>
            {!alarmReady && (
              <>
                <p className="muted small">Ketuk lalu pilih <b>Izinkan</b> saat HP menanyakan notifikasi.</p>
                <button className="btn primary" onClick={enableAlarm} disabled={busy === "enable"}>
                  {busy === "enable" ? "Memproses…" : "🔔 Aktifkan alarm"}
                </button>
              </>
            )}
            {perm === "denied" && (
              <p className="small warn-text">
                Notifikasi diblokir. Buka Pengaturan HP → Aplikasi → Obat/Chrome → Notifikasi → izinkan, lalu muat ulang.
              </p>
            )}
          </li>

          <li>
            <div className="step-head">
              <b>3. Coba alarm</b>
            </div>
            <div className="row">
              <button className="btn" onClick={testRing}>
                🔊 Tes suara
              </button>
              <button className="btn" onClick={sendTestPush} disabled={!alarmReady || busy === "push"}>
                📲 Tes notifikasi
              </button>
            </div>
            <p className="muted small">
              Naikkan <b>volume media</b> HP ke maksimal. Suara alarm mengikuti volume media, dan tidak bunyi bila HP dalam
              mode senyap/Jangan Ganggu.
            </p>
          </li>
        </ol>
      </details>
      )}

      {/* ---------- Berikutnya ---------- */}
      {next && (
        <section className="next card">
          <div className="muted small">{next.tomorrow ? "Berikutnya (besok)" : "Berikutnya hari ini"}</div>
          <div className="next-main">
            <span className="next-time">{next.time}</span>
            <span className="next-name">
              {next.name}
              {next.dose ? <small> — {next.dose}</small> : null}
            </span>
          </div>
        </section>
      )}

      {/* ---------- Daftar obat ---------- */}
      <section className="card">
        <h2>Obat saya</h2>
        {meds.length === 0 && <p className="muted">Belum ada obat. Tambahkan di bawah.</p>}
        <ul className="meds">
          {meds.map((m) => (
            <li key={m.id} className={m.active ? "" : "off"}>
              <div className="med-top">
                <div>
                  <div className="med-name">{m.name}</div>
                  {m.dose_note && <div className="muted small">{m.dose_note}</div>}
                </div>
                <label className="switch" title={m.active ? "Aktif" : "Nonaktif"}>
                  <input type="checkbox" checked={m.active} onChange={() => toggleMed(m)} aria-label={`Aktifkan ${m.name}`} />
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
              <button className="link danger" onClick={() => removeMed(m)}>
                Hapus
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- Tambah obat ---------- */}
      <form className="card" onSubmit={addMed}>
        <h2>Tambah obat</h2>
        <label className="field">
          <span>Nama obat</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="mis. Amlodipin" required />
        </label>
        <label className="field">
          <span>Catatan dosis (boleh kosong)</span>
          <input
            value={doseNote}
            onChange={(e) => setDoseNote(e.target.value)}
            maxLength={120}
            placeholder="mis. 1 tablet sesudah makan"
          />
        </label>
        <div className="field">
          <span>Jam minum (setiap hari)</span>
          {times.map((t, i) => (
            <div className="time-row" key={i}>
              <input
                type="time"
                value={t}
                onChange={(e) => setTimes((arr) => arr.map((x, j) => (j === i ? e.target.value : x)))}
                required
                aria-label={`Jam ke-${i + 1}`}
              />
              {times.length > 1 && (
                <button type="button" className="btn small-btn" onClick={() => setTimes((arr) => arr.filter((_, j) => j !== i))}>
                  Hapus
                </button>
              )}
            </div>
          ))}
          {times.length < 12 && (
            <button type="button" className="btn small-btn" onClick={() => setTimes((arr) => [...arr, "12:00"])}>
              + Tambah jam
            </button>
          )}
        </div>
        <button className="btn primary wide" type="submit" disabled={busy === "add"}>
          {busy === "add" ? "Menyimpan…" : "Simpan obat"}
        </button>
        <p className="muted small">Zona waktu: {tz}</p>
      </form>

      {/* ---------- Riwayat ---------- */}
      <section className="card">
        <h2>24 jam terakhir</h2>
        {recent.length === 0 && <p className="muted">Belum ada catatan.</p>}
        <ul className="history">
          {recent.map((r) => {
            const snoozed = r.status === "pending" && r.snooze_until && new Date(r.snooze_until) > new Date();
            const label =
              r.status === "taken"
                ? `Sudah minum${r.taken_at ? " • " + formatClock(r.taken_at, tz) : ""}`
                : r.status === "missed"
                  ? "Terlewat"
                  : snoozed
                    ? `Ditunda sampai ${formatClock(r.snooze_until as string, tz)}`
                    : "Menunggu";
            return (
              <li key={r.id}>
                <span className="h-time">{r.dose_time}</span>
                <span className="h-name">{r.name}</span>
                <span className={`pill ${r.status}${snoozed ? " snoozed" : ""}`}>{label}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ---------- Kode sinkron ---------- */}
      <details className="card">
        <summary>
          <span>Pakai di HP lain (keluarga/pendamping)</span>
        </summary>
        <p className="muted small">
          Data Anda diikat ke kode rahasia di bawah (tanpa kata sandi). Masukkan kode yang sama di HP lain agar jadwal sama dan
          alarm berbunyi di kedua HP. <b>Jangan bagikan ke orang yang tidak dipercaya.</b>
        </p>
        <code className="code">{deviceId}</code>
        <div className="row">
          <button className="btn" onClick={copyCode}>
            Salin kode
          </button>
        </div>
        <label className="field">
          <span>Masukkan kode dari HP lain</span>
          <input value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
        </label>
        <button className="btn" onClick={useOtherCode} disabled={busy === "code" || !codeInput.trim()}>
          Pakai kode ini
        </button>
      </details>

      <footer className="foot muted small">
        Aplikasi ini hanya mengingatkan jadwal yang Anda atur sendiri. Ia bukan nasihat medis; ikuti petunjuk dokter atau apoteker.
      </footer>

      {/* ---------- Layar alarm ---------- */}
      {alarmOn && (
        <div className="alarm" role="alertdialog" aria-live="assertive" aria-label="Saatnya minum obat" onPointerDown={forcePlay}>
          <div className="alarm-inner">
            <div className="alarm-icon" aria-hidden>
              💊
            </div>
            <h2 className="alarm-title">Saatnya minum obat</h2>

            <ul className="alarm-list">
              {pending.map((p) => (
                <li key={p.id}>
                  <div className="alarm-name">{p.name}</div>
                  <div className="alarm-sub">
                    {p.dose_note ? `${p.dose_note} • ` : ""}jam {p.dose_time}
                  </div>
                  <button className="btn ok huge" onClick={() => act(p.id, "taken")}>
                    ✔ Sudah minum
                  </button>
                </li>
              ))}
            </ul>

            <button className="btn ghost-light" onClick={snoozeAll}>
              Tunda 10 menit
            </button>

            {blocked && (
              <button className="btn light" onClick={forcePlay}>
                🔊 Ketuk untuk membunyikan alarm
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
