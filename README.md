# ClaudeTradingML

Dashboard sinyal trading saham AS (React + Vite). Satu strategi: Opening Range Breakout (range 30 menit, stop 2× range, target 2,5× stop, keluar 14:30 New York, hanya beli), lengkap dengan uji overfit.

## Jalankan

```bash
npm install
npm run dev
```

## Deploy (Firebase)

```bash
npm i -g firebase-tools && firebase login
# ganti project ID di .firebaserc
(cd functions && npm install)
npm run build
firebase deploy
```

Cloud Functions butuh paket Blaze (ada free tier).

## Arsitektur

- `src/` — UI React (Firebase Hosting)
- `functions/lib/orb.js` — aturan strategi; dipakai sama persis oleh sinyal, uji, dan rapor
- `functions/lib/validate.js` — pencarian setting, data terkunci, PBO, reality check, Sharpe vs keberuntungan
- `functions/orb.js` — ambil data Yahoo, status hari ini, jalankan uji
- `functions/siglog.js` — catat & nilai setiap breakout (Firestore `signal_log`)
- Fungsi terjadwal: `scan` (tiap 5 menit di jam bursa), `check` (uji ulang setelah bursa tutup)

Setting diubah di `functions/config.js` (`orb`) atau Firestore `config/settings`.

## Tes

```bash
npm test
```

## Batasan

- Yahoo: 5 menit hanya 60 hari, 1 jam 2 tahun. Uji 2 tahun memakai range 60/120 menit.
- Simulasi akun prop di video tidak dipakai (tidak berlaku untuk akun saham biasa).

> Alat bantu analisa, bukan saran investasi.
