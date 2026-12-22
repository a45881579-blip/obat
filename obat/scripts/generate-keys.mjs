// Membuat kunci VAPID dan CRON_SECRET. Jalankan: npm run keys
import webpush from "web-push";
import { randomBytes } from "node:crypto";

const k = webpush.generateVAPIDKeys();
console.log("Salin 4 baris ini ke Vercel > Settings > Environment Variables:\n");
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${k.privateKey}`);
console.log(`VAPID_SUBJECT=mailto:email-anda@example.com`);
console.log(`CRON_SECRET=${randomBytes(24).toString("hex")}`);
console.log("\nJANGAN bagikan VAPID_PRIVATE_KEY dan CRON_SECRET, dan jangan commit ke GitHub.");
