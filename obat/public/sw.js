/* Service worker aplikasi "Obat": menerima push, menampilkan alarm, menangani tombol notifikasi. */
const CACHE = "obat-shell-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([OFFLINE_URL, "/icons/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Syarat instalasi PWA + halaman cadangan saat tidak ada internet.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "💊 Saatnya minum obat";
  const options = {
    body: data.body || "Saatnya minum obat",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: data.tag || "dose",
    renotify: true, // getar/bunyi lagi setiap pengingat ulang
    requireInteraction: true, // tetap tampil sampai disentuh
    silent: false,
    vibrate: [600, 250, 600, 250, 600, 250, 900],
    timestamp: Date.now(),
    data: { eventId: data.eventId || null, deviceId: data.deviceId || null, url: data.url || "/?alarm=1", test: !!data.test },
    actions: data.test
      ? []
      : [
          { action: "taken", title: "✔ Sudah minum" },
          { action: "snooze", title: "Tunda 10 menit" },
        ],
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // Jika aplikasi sedang terbuka, suruh langsung membunyikan alarm.
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) w.postMessage({ type: "dose-due" });
    })(),
  );
});

async function callEventAction(deviceId, eventId, action) {
  if (!deviceId || !eventId) return false;
  try {
    const res = await fetch(`/api/events/${eventId}/${action}`, {
      method: "POST",
      headers: { "x-device-id": deviceId },
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const d = n.data || {};
  n.close();

  event.waitUntil(
    (async () => {
      if (event.action === "taken" || event.action === "snooze") {
        const ok = await callEventAction(d.deviceId, d.eventId, event.action);
        const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const w of wins) w.postMessage({ type: "refresh" });
        if (ok) return;
        // Gagal (mis. offline): buka aplikasi agar bisa dikonfirmasi manual.
      }
      const target = d.url || "/?alarm=1";
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if ("focus" in w) {
          w.postMessage({ type: "dose-due" });
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
