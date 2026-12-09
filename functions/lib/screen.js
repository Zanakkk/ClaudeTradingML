import { isIdx, feeSettings } from "./market.js";
import { compute, entryAt, trendUpAt } from "./rules.js";
import { sma } from "./indicators.js";

const last = (a) => a[a.length - 1];
const fmtN = (v) => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(4));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const feeSide = (usd, s) => Math.max(s.minFeeUsd, (usd * s.feePctPerSide) / 100) + s.fixedFeeUsd;

// Sinyal masuk: aturan tunggal di lib/rules.js (SMA + Bollinger + RSI, ditambah Bandwidth, Stoch RSI, DMI) pada timeframe 1 jam.
function entrySignals(h) {
  const x = compute(h);
  const sig = new Array(h.close.length).fill(false);
  for (let i = 60; i < h.close.length; i++) sig[i] = entryAt(x, i);
  return { sig, a: x.u, x };
}

function backtest(h, ind, s, rtFeePct, holds) {
  const trades = [];
  const n = h.close.length;
  for (let i = 60; i < n - 1; i++) {
    if (!ind.sig[i]) continue;
    const entry = h.close[i];
    const A = ind.a[i];
    const sl = entry - s.slAtr * A;
    const tp = entry + s.tpAtr * A;
    let exit = null, j = i + 1;
    for (; j <= Math.min(i + 12, n - 1); j++) {
      if (h.low[j] <= sl) { exit = sl; break; }        // pesimis: SL dicek lebih dulu
      if (h.high[j] >= tp) { exit = tp; break; }
    }
    if (exit == null) { j = Math.min(i + 12, n - 1); exit = h.close[j]; }
    trades.push(((exit - entry) / entry) * 100 - rtFeePct);
    holds.push(j - i);
    i = j; // tidak boleh tumpang tindih
  }
  return trades;
}

// Seberapa sering harga menyentuh target (TP) atau batas rugi (SL) dalam H candle 1 jam,
// dihitung dari SEMUA jam di riwayat (bukan hanya saat sinyal), memakai jarak TP/SL saat ini.
function hitStats(h, tpF, slF, H) {
  let tp = 0, sl = 0, tot = 0;
  for (let i = 55; i < h.close.length - H; i++) {
    const e = h.close[i], t = e * (1 + tpF), l = e * (1 - slF);
    let res = 0;
    for (let j = i + 1; j <= i + H; j++) {
      if (h.low[j] <= l) { res = 2; break; }
      if (h.high[j] >= t) { res = 1; break; }
    }
    tot++; if (res === 1) tp++; else if (res === 2) sl++;
  }
  if (!tot) return null;
  return { tp: Math.round((tp / tot) * 100), sl: Math.round((sl / tot) * 100), n: tot };
}

// Monte Carlo (bootstrap): ambil acak K hasil trade dari riwayat saham ini, dijumlahkan, ulangi 1000 kali.
// Hasilnya: berapa % simulasi berakhir untung, dan seberapa buruk skenario 5% terburuk.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function monteCarlo(tr, k = 10, iters = 1000) {
  if (tr.length < 8) return null;
  const rnd = mulberry32(tr.length * 7919 + Math.round(tr.reduce((a, b) => a + b, 0) * 100));
  const ends = [];
  let deep = 0;
  for (let it = 0; it < iters; it++) {
    let cum = 0, low = 0;
    for (let j = 0; j < k; j++) {
      cum += tr[Math.floor(rnd() * tr.length)];
      if (cum < low) low = cum;
    }
    ends.push(cum);
    if (low <= -8) deep++;
  }
  ends.sort((a, b) => a - b);
  return {
    iters, k,
    pProfit: Math.round((ends.filter((x) => x > 0).length / iters) * 100),
    median: ends[Math.floor(iters / 2)],
    p5: ends[Math.floor(iters * 0.05)],
    pDeep: Math.round((deep / iters) * 100), // % simulasi yang sempat rugi >= 8% modal
  };
}

export function analyze(symbol, h1, d1, s0) {
  const idx = isIdx(symbol);
  const s = feeSettings(symbol, s0);
  const fx = idx ? s0.idrPerUsd || 16000 : 1;
  if (h1.close.length < 150 || d1.close.length < 30) return { symbol, status: "no_data" };

  const n = h1.close.length;
  const price = last(h1.close);
  const ind = entrySignals(h1);
  const atrPct = (last(ind.a) / price) * 100;

  // likuiditas & risiko gap dari data harian
  const dn = d1.close.length;
  const w = Math.min(20, dn);
  let dv = 0, rng = 0;
  for (let i = dn - w; i < dn; i++) {
    dv += d1.close[i] * d1.volume[i];
    rng += ((d1.high[i] - d1.low[i]) / d1.close[i]) * 100;
  }
  const dollarVol = dv / w / fx;
  const dailyRangePct = rng / w;
  let worstDay = 0;
  for (let i = Math.max(1, dn - 60); i < dn; i++) worstDay = Math.min(worstDay, ((d1.close[i] - d1.close[i - 1]) / d1.close[i - 1]) * 100);
  const d20 = sma(d1.close, 20);
  const dailyUp = last(d1.close) > last(d20);
  const hourlyUp = trendUpAt(ind.x, n - 1);
  const chg5d = dn > 5 ? ((d1.close[dn - 1] - d1.close[dn - 6]) / d1.close[dn - 6]) * 100 : null;

  // fee bolak-balik sebagai % dari nilai posisi (modal penuh)
  const pos = s.capitalUsd;
  const rtFeePct = ((feeSide(pos, s) * 2) / pos) * 100;
  const tpPct = s.tpAtr * atrPct;
  const slPct = s.slAtr * atrPct;

  // backtest aturan yang sama pada riwayat saham ini
  const holds = [];
  const tr = backtest(h1, ind, s, rtFeePct, holds);
  const hs = [...holds].sort((a, b) => a - b);
  const holdH = hs.length ? hs[Math.floor(hs.length / 2)] : null; // median lama trade (jam)
  const nT = tr.length;
  const wins = tr.filter((x) => x > 0).length;
  const winRate = nT ? wins / nT : null;
  const winShr = (wins + 4 * 0.4) / (nT + 4); // dikecilkan ke 40% bila sampel sedikit
  const avgNet = nT ? tr.reduce((a, b) => a + b, 0) / nT : 0;
  const gp = tr.filter((x) => x > 0).reduce((a, b) => a + b, 0);
  const gl = -tr.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  const profitFactor = gl > 0 ? gp / gl : nT ? 99 : null;

  const mc = monteCarlo(tr);
  const netTpPct = tpPct - rtFeePct;

  // setup aktif sekarang (3 candle terakhir)
  const setupNow = ind.sig[n - 1] || ind.sig[n - 2] || ind.sig[n - 3];
  const A = last(ind.a);

  const liquid = dollarVol >= s.minDollarVol;
  const feeOk = tpPct >= rtFeePct * 1.5;

  let score =
    100 *
    (0.4 * winShr +
      0.3 * clamp((avgNet + 1) / 3, 0, 1) +
      0.15 * ((hourlyUp ? 0.6 : 0) + (dailyUp ? 0.4 : 0)) +
      0.15 * clamp(Math.log10(Math.max(dollarVol, 1) / s.minDollarVol) / 1.5, 0, 1));
  if (setupNow && hourlyUp) score += 8;
  if (worstDay < -20) score -= 10;
  if (!feeOk) score -= 12;
  if (!liquid) score -= 25;
  if (nT < 6) score = Math.min(score, 55);
  score = clamp(score, 0, 100);

  let verdict = "HINDARI";
  if (liquid && feeOk && nT >= 8 && avgNet > 0 && score >= 62) verdict = "KANDIDAT";
  else if (liquid && avgNet > 0 && score >= 48) verdict = "PANTAU";

  // standar "kuat" untuk dianggap layak trade (semua harus lolos)
  const checks = [
    { k: "win", label: "Win rate ≥ 55%", ok: winShr >= 0.55 },
    { k: "avg", label: "Rata² bersih ≥ +0,5%/trade", ok: avgNet >= 0.5 },
    { k: "n", label: "Minimal 12 trade historis", ok: nT >= 12 },
    { k: "mc", label: "Simulasi 1.000×: untung ≥ 70%", ok: !!mc && mc.pProfit >= 70 },
    { k: "tp", label: "Target ≥ 3× fee", ok: tpPct >= rtFeePct * 3 },
    { k: "liq", label: "Volume ≥ $1jt/hari", ok: dollarVol >= 1e6 },
    { k: "gap", label: "Tidak pernah anjlok > 20%/hari", ok: worstDay >= -20 },
  ];
  const strong = checks.every((c) => c.ok);

  // Pembacaan tiap indikator saat ini (untuk ditampilkan apa adanya di kartu)
  const X = ind.x, k = n - 1;
  const pb = (X.close[k] - X.bb.lower[k]) / (X.bb.upper[k] - X.bb.lower[k]);
  const up50 = X.sma50[k] > X.sma50[k - 5];
  const rows = [
    { k: "sma", name: "SMA 20 / 50", val: `${fmtN(X.sma20[k])} / ${fmtN(X.sma50[k])}`,
      st: X.sma20[k] > X.sma50[k] && up50 ? "ok" : X.sma20[k] < X.sma50[k] && !up50 ? "bad" : "mid",
      tx: X.sma20[k] > X.sma50[k] && up50 ? "tren naik" : X.sma20[k] < X.sma50[k] && !up50 ? "tren turun" : "belum jelas" },
    { k: "rsi", name: "RSI 14", val: X.rsi[k].toFixed(0),
      st: X.rsi[k] <= 45 && hourlyUp ? "ok" : X.rsi[k] > 70 ? "bad" : "mid",
      tx: X.rsi[k] < 30 ? "jenuh jual" : X.rsi[k] <= 45 ? "koreksi, area beli" : X.rsi[k] > 70 ? "jenuh beli, rawan turun" : "netral" },
    { k: "bb", name: "Bollinger Band", val: `${Math.round(clamp(pb, -0.5, 1.5) * 100)}%`,
      st: pb < 0.3 ? "ok" : pb > 0.85 ? "bad" : "mid",
      tx: pb < 0.3 ? "dekat pita bawah, relatif murah" : pb > 0.85 ? "dekat pita atas, relatif mahal" : "di tengah pita" },
    { k: "bw", name: "Bandwidth BB", val: `${X.bw[k].toFixed(1)}%`,
      st: X.bw[k] >= 1.2 ? "ok" : "bad", tx: X.bw[k] >= 1.2 ? "ruang gerak cukup" : "terlalu sempit untuk menutup fee" },
    { k: "srsi", name: "Stoch RSI", val: `${(X.sk[k] ?? 0).toFixed(0)} / ${(X.sd[k] ?? 0).toFixed(0)}`,
      st: X.sk[k] > X.sd[k] && X.sk[k] < 50 ? "ok" : X.sk[k] > 80 ? "bad" : "mid",
      tx: X.sk[k] > X.sd[k] && X.sk[k] < 50 ? "baru berbalik naik" : X.sk[k] > 80 ? "jenuh beli" : X.sk[k] < 20 ? "jenuh jual, belum berbalik" : "netral" },
    { k: "dmi", name: "DMI / ADX", val: `ADX ${X.adx[k].toFixed(0)}`,
      st: X.adx[k] >= 18 && X.pdi[k] > X.mdi[k] ? "ok" : X.adx[k] >= 25 && X.mdi[k] > X.pdi[k] ? "bad" : "mid",
      tx: X.adx[k] < 18 ? "tren lemah / mendatar" : X.pdi[k] > X.mdi[k] ? "pembeli lebih kuat" : "penjual lebih kuat" },
  ];
  // Kesimpulan: siap beli (semua aturan masuk terpenuhi sekarang), tunggu (tren naik, belum ada pemicu), hindari
  // LEMAH = semua aturan masuk terpenuhi, tetapi riwayat saham ini sendiri rugi (rata² bersih ≤ 0 dari ≥ 8 trade)
  const call = setupNow && hourlyUp ? (nT >= 8 && avgNet <= 0 ? "LEMAH" : "BELI") : hourlyUp ? "TUNGGU" : "HINDARI";
  const conf = nT < 8 ? "Belum cukup data" : strong ? "Tinggi" : verdict === "KANDIDAT" ? "Sedang" : "Rendah";

  const reasons = [];
  if (hourlyUp) reasons.push("tren 1 jam naik (SMA + ADX)"); else reasons.push("tren 1 jam belum naik");
  if (setupNow) reasons.push("sinyal masuk baru muncul");
  if (!feeOk) reasons.push("target profit tipis dibanding fee");
  if (!liquid) reasons.push("volume transaksi kecil");
  if (nT < 8) reasons.push(`sampel backtest hanya ${nT} trade`);
  if (worstDay < -20) reasons.push(`pernah anjlok ${worstDay.toFixed(0)}% dalam sehari`);
  if (avgNet <= 0 && nT >= 8) reasons.push("rata-rata hasil bersih negatif");

  return {
    symbol, status: "ok", lastT: h1.t[n - 1], cur: idx ? "IDR" : "USD", feePct: s.feePctPerSide, price, chg5d, atrPct, dailyRangePct, dollarVol, worstDay,
    hourlyUp, dailyUp, setupNow,
    rtFeePct, tpPct, slPct,
    bt: { trades: nT, winRate, winShr, avgNet, profitFactor },
    hit: { h1: hitStats(h1, tpPct / 100, slPct / 100, 1), d1: hitStats(h1, tpPct / 100, slPct / 100, 7) },
    entry: setupNow && hourlyUp ? { price, sl: price - s.slAtr * A, tp: price + s.tpAtr * A } : null,
    mc, netTpPct, holdH, checks, strong, ind: rows, call, conf,
    score: Math.round(score), verdict, reasons,
  };
}
