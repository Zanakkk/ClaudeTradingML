// Penilaian satu sinyal terhadap candle SESUDAH sinyal dibuat. Murni (tanpa jaringan), supaya bisa diuji.
// Aturan sama persis dengan backtest: SL dicek lebih dulu bila TP & SL tersentuh di candle yang sama;
// maksimal MAX_BARS candle; bila habis waktu keluar di harga tutup candle terakhir. Fee dikurangkan.

export const MAX_BARS = 12;

/**
 * sig : { barT (detik, awal candle tempat sinyal muncul), entry, sl, tp, rtFeePct, barSec }
 * h   : candle { t[], open[], high[], low[], close[] } (t dalam detik)
 * now : detik sekarang (untuk tahu candle terakhir sudah selesai atau belum)
 * return null bila masih berjalan, atau { res: "tp"|"sl"|"time", exit, exitT, bars, gross, netPct }
 */
export function gradeSignal(sig, h, now = Date.now() / 1000) {
  const idx = [];
  for (let i = 0; i < h.t.length; i++) if (h.t[i] > sig.barT) idx.push(i);
  let bars = 0;
  for (const i of idx.slice(0, MAX_BARS)) {
    bars++;
    const lo = h.low[i], hi = h.high[i], op = h.open[i];
    let exit = null, res = null;
    if (lo <= sig.sl) { res = "sl"; exit = Math.min(sig.sl, op); }          // gap turun: keluar di harga buka (lebih buruk)
    else if (hi >= sig.tp) { res = "tp"; exit = Math.max(sig.tp, Math.min(op, hi)); } // gap naik: harga buka bila di atas TP
    if (res) return done(sig, res, exit, h.t[i], bars);
  }
  // habis waktu: harus tepat MAX_BARS candle dan candle ke-12 sudah selesai
  if (idx.length >= MAX_BARS) {
    const i = idx[MAX_BARS - 1];
    if (h.t[i] + (sig.barSec || 3600) <= now) return done(sig, "time", h.close[i], h.t[i], MAX_BARS);
  }
  return null;
}

function done(sig, res, exit, exitT, bars) {
  const gross = ((exit - sig.entry) / sig.entry) * 100;
  return { res, exit, exitT, bars, gross, netPct: gross - (sig.rtFeePct || 0) };
}

// Batas bawah selang kepercayaan Wilson 90% untuk win rate (supaya sampel kecil tidak menipu).
export function wilsonLow(w, n, z = 1.645) {
  if (!n) return null;
  const p = w / n, d = 1 + (z * z) / n;
  return ((p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d) * 100;
}
