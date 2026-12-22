# Obat — alarm pengingat minum obat

Aplikasi web (PWA) yang bisa dipasang di Android lewat Chrome. Saat jam minum tiba:

- HP menerima **notifikasi "Saatnya minum obat"** (push, tetap muncul walau aplikasi tertutup),
- membuka notifikasi menampilkan **layar alarm merah** dengan **sirene keras berulang**, getar, dan suara ucapan "Saatnya minum obat" sampai Anda menekan **Sudah minum** atau **Tunda 10 menit**.

Teknologi: Next.js · Neon (Postgres) · Vercel · GitHub · Web Push.

## Cara kerja singkat

1. Jadwal obat disimpan di Neon.
2. Sebuah pemicu menembak `/api/cron` tiap menit. Server membuat "dosis" yang jatuh tempo dan mengirim push (diulang tiap ±1 menit, maksimal 12 kali, sampai dikonfirmasi).
3. Bila aplikasi sedang terbuka, layar alarm + sirene langsung aktif (aplikasi memeriksa tiap 15 detik, tanpa cron pun jalan).

## Langkah pemasangan (±20 menit)

### 1. Taruh kode di GitHub
Buat repositori baru (boleh Private), lalu upload isi folder ini (jangan sertakan `node_modules`). Atau lewat terminal:

```bash
git init && git add . && git commit -m "Obat" 
git branch -M main
git remote add origin https://github.com/USERNAME/obat.git
git push -u origin main
```

### 2. Buat database di Neon
1. Daftar di <https://neon.tech>, buat project (pilih region Singapore bila ada).
2. Di dashboard klik **Connect**, aktifkan **Pooled connection**, salin *connection string*
   (`postgresql://…?sslmode=require`). Ini nilai `DATABASE_URL`.
3. Tabel dibuat **otomatis** saat aplikasi pertama dipakai. Tidak perlu menjalankan SQL.

### 3. Buat kunci
Di komputer (butuh Node.js):

```bash
npm install
npm run keys
```

Hasilnya 4 nilai: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
Ganti email pada `VAPID_SUBJECT` dengan email Anda.

### 4. Deploy ke Vercel
1. Di <https://vercel.com> pilih **Add New → Project**, impor repositori GitHub tadi.
2. Pada **Environment Variables** isi 5 nilai: `DATABASE_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
3. Klik **Deploy**. Catat alamatnya, mis. `https://obat-anda.vercel.app`.

> Jangan menambahkan `crons` di `vercel.json`: paket Hobby Vercel hanya mengizinkan cron **sekali sehari**, dan deploy akan gagal bila lebih sering.

### 5. Pasang pemicu per menit (wajib agar alarm bunyi saat aplikasi tertutup)

**A. cron-job.org (disarankan, gratis, bisa tiap menit)**
1. Daftar di <https://cron-job.org>, **Create cronjob**.
2. URL: `https://obat-anda.vercel.app/api/cron`
3. Jadwal: **setiap 1 menit**.
4. Tab **Advanced → Headers**: tambah `Authorization` = `Bearer ISI_CRON_SECRET_ANDA`.
5. Simpan, aktifkan.

**B. GitHub Actions (cadangan, tiap ±5 menit)**
Di GitHub: **Settings → Secrets and variables → Actions → New repository secret**, buat:
- `APP_URL` = `https://obat-anda.vercel.app`
- `CRON_SECRET` = nilai yang sama dengan di Vercel

Workflow ada di `.github/workflows/cron.yml`. GitHub kadang terlambat beberapa menit, jadi jangan jadikan satu-satunya pemicu.

### 6. Pasang di Android
1. Buka alamat Vercel di **Chrome** di HP.
2. Ketuk **⋮ → Instal aplikasi** (atau **Tambahkan ke layar utama**). Ikon kapsul bernama **Obat** muncul di layar utama.
3. Buka aplikasi Obat → **Aktifkan alarm** → **Izinkan** notifikasi.
4. Tambahkan obat dan jam minum.
5. Tekan **Tes suara** dan **Tes notifikasi** untuk memastikan.

## Agar alarm benar-benar keras dan tidak terlewat

- Naikkan **volume media** HP ke maksimal (suara alarm memakai volume media).
- Jangan aktifkan mode **Senyap / Jangan Ganggu** (atau kecualikan Obat/Chrome).
- Pengaturan HP → Aplikasi → Chrome/Obat → **Baterai: Tidak dibatasi**. Matikan penghemat baterai agresif (Xiaomi, Oppo, Vivo, Samsung, dst.).
- Izinkan notifikasi dengan prioritas tinggi untuk Obat.
- Jangan "force stop" aplikasi.

## Batasan yang perlu diketahui

- **Sirene keras + ucapan** hanya bisa diputar oleh halaman web saat layar alarm **terbuka**. Saat aplikasi tertutup, yang muncul adalah **notifikasi push** (bunyi/getar notifikasi bawaan HP, diulang tiap ±1 menit, terlihat "Saatnya minum obat"). Ketuk notifikasinya untuk membuka layar alarm yang berbunyi keras. Web tidak bisa menyalakan sirene sendiri dari latar belakang, ini batasan Android/Chrome, bukan bug.
- Suara notifikasi push mengikuti pengaturan kanal notifikasi HP. Atur kanal "Obat" ke **Penting/Bunyi** dan pilih nada yang keras.
- Notifikasi butuh internet pada HP dan server.
- Satu kode rahasia perangkat mengikat data (tanpa login). Siapa pun yang tahu kodenya bisa melihat jadwal; simpan baik-baik.
- Aplikasi ini pengingat saja, bukan nasihat medis.

## Pemecahan masalah

| Gejala | Penyebab / solusi |
| --- | --- |
| "Database belum tersambung" | `DATABASE_URL` kosong atau salah di Vercel; isi lalu **Redeploy**. |
| "Kunci notifikasi belum diisi" | Isi `VAPID_*` di Vercel lalu **Redeploy**. |
| Tombol Instal tidak ada | Pakai Chrome, buka lewat `https://`, lalu menu ⋮ → Instal aplikasi. |
| Tes notifikasi gagal 409 | Tekan **Aktifkan alarm** dulu dan izinkan notifikasi. |
| Notifikasi tidak datang saat aplikasi tertutup | Pemicu cron belum jalan: buka `https://alamat/api/cron` dengan header Authorization; cek log cron-job.org. Cek juga pembatasan baterai. |
| `/api/cron` menjawab 401 | `CRON_SECRET` di pemicu berbeda dengan di Vercel. |

## Pengembangan lokal

```bash
cp .env.example .env.local   # isi nilainya
npm install
npm run dev                  # http://localhost:3000
npm run test:sql             # uji logika alarm dengan Postgres sungguhan (PGlite)
```

Service worker dan push hanya jalan di `https://` atau `localhost`.
