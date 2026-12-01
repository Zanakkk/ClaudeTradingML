import { sma, rsi, bollinger, bandwidth, stochRsi, dmi } from "./indicators.js";

/**
 * Aturan sinyal tunggal untuk seluruh aplikasi (Screener, Sinyal, Prediksi). Hanya indikator ini:
 *  Utama   : SMA (20, 50), Bollinger Band (20, 2σ), RSI (14)
 *  Tambahan: Bandwidth Bollinger, Stoch RSI, DMI/ADX
 *
 * Masuk (long) bila SEMUA terpenuhi:
 *  1. Tren naik    : SMA20 > SMA50 dan SMA50 naik (5 candle); DMI: ADX ≥ 18 (tren benar-benar ada)
 *  2. Koreksi      : RSI sempat ≤ 45 dalam 3 candle terakhir dan sudah berbalik naik
 *  3. Pemicu       : Stoch RSI K menyilang naik di atas D dari zona bawah (< 50), dalam 2 candle terakhir
 *  4. Ruang gerak  : Bandwidth Bollinger cukup lebar (supaya target menutup fee) dan harga belum di atas pita atas
 * Satuan jarak SL/TP = 1σ Bollinger = (pita atas − pita bawah) / 4.
 */
export const RULES = { adxMin: 18, rsiPull: 45, bwMin1h: 1.2, bwMin15m: 0.6 };

export function compute(c) {
  const bb = bollinger(c.close);
  const sr = stochRsi(c.close);
  const d = dmi(c.high, c.low, c.close);
  return {
    close: c.close,
    sma20: sma(c.close, 20), sma50: sma(c.close, 50),
    bb, bw: bandwidth(bb),
    rsi: rsi(c.close),
    sk: sr.k, sd: sr.d,
    pdi: d.plus, mdi: d.minus, adx: d.adx,
    u: bb.upper.map((x, i) => (x == null ? null : (x - bb.lower[i]) / 4)),
  };
}

export const trendUpAt = (x, i) =>
  i >= 5 && x.sma50[i] != null && x.sma50[i - 5] != null && x.adx[i] != null &&
  x.sma20[i] > x.sma50[i] && x.sma50[i] > x.sma50[i - 5] && x.adx[i] >= RULES.adxMin;

export const trendDownAt = (x, i) =>
  i >= 5 && x.sma50[i] != null && x.sma50[i - 5] != null && x.adx[i] != null &&
  x.sma20[i] < x.sma50[i] && x.sma50[i] < x.sma50[i - 5] && x.adx[i] >= RULES.adxMin;

// Koreksi selesai + pemicu + ruang gerak (tanpa syarat tren)
export function triggerAt(x, i, bwMin = RULES.bwMin1h) {
  if (i < 60 || x.rsi[i] == null || x.rsi[i - 2] == null || x.bw[i] == null || x.sk[i - 2] == null || x.sd[i - 1] == null || x.u[i] == null) return false;
  const pull = Math.min(x.rsi[i], x.rsi[i - 1], x.rsi[i - 2]) <= RULES.rsiPull && x.rsi[i] > x.rsi[i - 1];
  let cross = false;
  for (let q = i; q >= i - 1; q--) {
    if (x.sk[q] != null && x.sd[q] != null && x.sk[q - 1] != null && x.sd[q - 1] != null &&
      x.sk[q - 1] <= x.sd[q - 1] && x.sk[q] > x.sd[q] && Math.min(x.sk[q - 1], x.sd[q - 1]) < 50) cross = true;
  }
  return pull && cross && x.bw[i] >= bwMin && x.close[i] <= x.bb.upper[i] && x.u[i] > 0;
}

export const entryAt = (x, i, bwMin) => trendUpAt(x, i) && triggerAt(x, i, bwMin);
