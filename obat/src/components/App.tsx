"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, isDeviceId, loadDeviceId, saveDeviceId, urlBase64ToUint8Array } from "@/lib/client";
import Meds from "./ui/Meds";
import MedForm, { MedPayload } from "./ui/MedForm";
import Report from "./ui/Report";
import Sheet from "./ui/Sheet";
import Today from "./ui/Today";
import { Dose, Mark, Med, Pending, ReportRow, longDate } from "./ui/types";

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
  const [doses, setDoses] = useState<Dose[]>([]);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [tab, setTab] = useState<"today" | "meds" | "report" | "more">("today");
  const [form, setForm] = useState<{ med: Med | null } | null>(null);
  const [restock, setRestock] = useState<Med | null>(null);
  const [amount, setAmount] = useState("");
  const [bigText, setBigText] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [subscribed, setSubscribed] = useState(false);
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [native, setNative] = useState<NativeStatus | null>(null);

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
      const r = await api<{ doses: Dose[]; pending: Pending[]; tz: string }>(id, "/api/today");
      setDoses(r.doses);
      setPending(r.pending);
      setTz(r.tz);
      const h = await api<{ rows: ReportRow[] }>(id, "/api/report?days=30");
      setRows(h.rows);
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
    try {
      const big = localStorage.getItem("obat.bigText") === "1";
      setBigText(big);
      document.documentElement.classList.toggle("big", big);
    } catch {
      /* abaikan */
    }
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

        // Disiapkan di belakang layar: tidak boleh menahan tampilnya jadwal.
        void (async () => {
          if (!("serviceWorker" in navigator)) return;
          await navigator.serviceWorker.register("/sw.js", { scope: "/" });
          const reg = await navigator.serviceWorker.ready;
          if (!("PushManager" in window)) return;
          const sub = await reg.pushManager.getSubscription();
          setSubscribed(Boolean(sub));
          if (sub && Notification.permission === "granted") {
            // pastikan langganan ini terhubung dengan kode perangkat saat ini
            await api(id, "/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
          }
        })().catch(() => {});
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
      if (action === "taken" && item) window.ObatNative?.doseTaken(item.name, item.dose_time);
      if (action !== "taken" || !window.ObatNative?.share) window.ObatNative?.stopAlarm(action);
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

  const refresh = async () => {
    await loadMeds();
    await loadPending();
  };

  const mark = async (d: Dose, status: Mark) => {
    if (!deviceId) return;
    setBusy(`${d.medication_id}|${d.dose_time}`);
    setError(null);
    try {
      await api(deviceId, "/api/doses", {
        method: "POST",
        body: { medicationId: d.medication_id, date: d.local_date, time: d.dose_time, status },
      });
      if (status !== "undo") {
        try {
          window.ObatNative?.doseTaken(d.name, d.dose_time);
          // APK lama: doseTaken belum menghentikan suara.
          if (!window.ObatNative?.share && pending.some((p) => p.name === d.name && p.dose_time === d.dose_time)) {
            window.ObatNative?.stopAlarm("taken");
          }
        } catch {
          /* abaikan */
        }
      }
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const saveMed = async (p: MedPayload): Promise<string | null> => {
    if (!deviceId) return "Belum siap.";
    const editing = form?.med;
    try {
      await api(deviceId, editing ? `/api/meds/${editing.id}` : "/api/meds", { method: editing ? "PATCH" : "POST", body: p });
    } catch (e) {
      return e instanceof Error ? e.message : "Gagal menyimpan.";
    }
    window.history.back();
    setNotice("Obat disimpan.");
    void refresh();
    return null;
  };

  const toggleMed = async (m: Med) => {
    if (!deviceId) return;
    try {
      await api(deviceId, `/api/meds/${m.id}`, { method: "PATCH", body: { active: !m.active } });
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  const removeMed = async () => {
    if (!deviceId || !form?.med) return;
    try {
      await api(deviceId, `/api/meds/${form.med.id}`, { method: "DELETE" });
      window.history.back();
      setNotice("Obat dihapus.");
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  const addStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const m = restock;
    if (!deviceId || !m) return;
    try {
      await api(deviceId, `/api/meds/${m.id}`, {
        method: "PATCH",
        body: {
          name: m.name,
          doseNote: m.dose_note,
          times: m.times,
          days: m.days,
          startDate: m.start_date,
          endDate: m.end_date,
          stock: Math.min(10000, (m.stock ?? 0) + (Number(amount) || 0)),
          perDose: m.per_dose,
          color: m.color,
        },
      });
      window.history.back();
      setNotice(`Stok ${m.name} ditambah.`);
      await refresh();
    } catch (err) {
      fail(err);
    }
  };

  const share = async (text: string) => {
    try {
      if (window.ObatNative?.share) window.ObatNative.share(text);
      else if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNotice("Laporan disalin.");
      }
    } catch {
      /* dibatalkan pengguna */
    }
  };

  const toggleBigText = () => {
    const next = !bigText;
    setBigText(next);
    document.documentElement.classList.toggle("big", next);
    try {
      localStorage.setItem("obat.bigText", next ? "1" : "0");
    } catch {
      /* abaikan */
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

  const alarmReady = perm === "granted" && subscribed;
  const allSetUp = alarmReady && standalone;

  if (!booted) {
    return (
      <main className="wrap">
        <audio ref={audioRef} src="/alarm.wav" loop preload="auto" />
        <p className="muted center pad">Memuat jadwal…</p>
      </main>
    );
  }

  const today = doses[0]?.local_date ?? meds[0]?.today ?? new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const openAdd = () => setForm({ med: null });
  const openRestock = (m: Med) => {
    setAmount("");
    setRestock(m);
  };

  return (
    <main className="wrap">
      <audio ref={audioRef} src="/alarm.wav" loop preload="auto" />

      <header className="top">
        <h1>Obat</h1>
        <p className="muted">{longDate(today)}</p>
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

      {native && (!native.notif || !native.fullScreen || !native.battery) && (
        <div className="banner err stock">
          <span>Alarm belum siap sepenuhnya.</span>
          <button className="btn small" onClick={() => window.ObatNative?.openSetup()}>
            Beri izin
          </button>
        </div>
      )}
      {!native && !alarmReady && tab === "today" && (
        <div className="banner warn stock">
          <span>Alarm belum aktif di perangkat ini.</span>
          <button className="btn small" onClick={() => setTab("more")}>
            Aktifkan
          </button>
        </div>
      )}

      {tab === "today" && (
        <Today today={today} tz={tz} doses={doses} rows={rows} meds={meds} busy={busy} onMark={mark} onAdd={openAdd} onRestock={openRestock} />
      )}
      {tab === "meds" && (
        <Meds meds={meds} onAdd={openAdd} onEdit={(m) => setForm({ med: m })} onToggle={toggleMed} onRestock={openRestock} />
      )}
      {tab === "report" && <Report today={today} rows={rows} onShare={share} />}

      {tab === "more" && (
        <>
          <h2 className="headline">Lainnya</h2>
          <section className="card">
            <div className="med-top">
              <b>Huruf besar</b>
              <label className="switch">
                <input type="checkbox" checked={bigText} onChange={toggleBigText} aria-label="Huruf besar" />
                <span />
              </label>
            </div>
          </section>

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
          <input type="text" value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
        </label>
        <button className="btn" onClick={useOtherCode} disabled={busy === "code" || !codeInput.trim()}>
          Pakai kode ini
        </button>
      </details>

          <p className="foot muted small">
            Aplikasi ini hanya mengingatkan jadwal yang Anda atur sendiri. Ia bukan nasihat medis; ikuti petunjuk dokter atau
            apoteker. Zona waktu: {tz}
          </p>
        </>
      )}

      <nav className="tabs" aria-label="Menu utama">
        {(
          [
            ["today", "Hari ini", "M5 4h14a1 1 0 0 1 1 1v15H4V5a1 1 0 0 1 1-1zM4 9h16M8 2v4M16 2v4M8.5 14.5l2.5 2.5 4.5-4.5"],
            ["meds", "Obat", "M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.5 8.5l7 7"],
            ["report", "Laporan", "M4 20V10M10 20V4M16 20v-7M22 20H2"],
            ["more", "Lainnya", "M5 12h.01M12 12h.01M19 12h.01"],
          ] as const
        ).map(([id, label, path]) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => {
              setTab(id);
              window.scrollTo(0, 0);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d={path} />
            </svg>
            {label}
          </button>
        ))}
      </nav>

      {form && <MedForm med={form.med} onClose={() => setForm(null)} onSave={saveMed} onDelete={removeMed} />}
      {restock && (
        <Sheet title={`Tambah stok ${restock.name}`} onClose={() => setRestock(null)}>
          <form onSubmit={addStock}>
            <label className="field">
              <span>Jumlah yang ditambahkan (sisa sekarang {restock.stock ?? 0})</span>
              <input type="number" inputMode="numeric" min={1} max={10000} value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </label>
            <button className="btn primary wide">Simpan stok</button>
          </form>
        </Sheet>
      )}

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
