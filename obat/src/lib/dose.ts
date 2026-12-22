import { q } from "./db";
import { GENERATE_EVENTS, MARK_MISSED, CLAIM_NOTIFY } from "./sql";
import { sendToDevice } from "./push";

/** Jumlah pengingat push per dosis, dan jeda antar pengingat. */
export const MAX_NOTIFY = 12;
export const NOTIFY_GAP_SECONDS = 55;
export const SNOOZE_MINUTES = 10;

export async function generateEvents(deviceId: string | null): Promise<void> {
  await q(GENERATE_EVENTS, [deviceId]);
}

type Claimed = {
  id: number | string;
  device_id: string;
  dose_time: string;
  notify_count: number;
  name: string;
  dose_note: string;
};

/** Dipanggil tiap menit oleh cron: buat dosis, tandai terlewat, kirim push. */
export async function runTick(): Promise<{ claimed: number; sent: number; failed: number }> {
  await generateEvents(null);
  await q(MARK_MISSED);
  const claimed = await q<Claimed>(CLAIM_NOTIFY, [MAX_NOTIFY, NOTIFY_GAP_SECONDS]);

  let sent = 0;
  let failed = 0;
  await Promise.all(
    claimed.map(async (e) => {
      const detail = e.dose_note ? `${e.name} — ${e.dose_note}` : e.name;
      try {
        const r = await sendToDevice(e.device_id, {
          title: "💊 Saatnya minum obat",
          body: `${detail} • jam ${e.dose_time}`,
          tag: `dose-${e.id}`,
          eventId: Number(e.id),
          deviceId: e.device_id,
          url: "/?alarm=1",
        });
        sent += r.sent;
        failed += r.failed;
      } catch (err) {
        failed++;
        console.error("gagal mengirim", (err as Error).message);
      }
    }),
  );
  return { claimed: claimed.length, sent, failed };
}
