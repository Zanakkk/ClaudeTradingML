/**
 * Opening Range Breakout (ORB), satu-satunya aturan sinyal di aplikasi ini.
 *   hi, lo = high/low `range` menit pertama sejak 09:30 New York
 *   beli   = hi + 1 tick            (Gotrade long-only, jadi sisi jual di video tidak dipakai)
 *   stop   = beli - stop * (hi - lo)
 *   target = beli + target * (beli - stop)
 *   keluar = jam `exit` (menit sejak 00:00 New York), maksimal satu trade per hari
 * Filter:
 *   first   : hanya bila hi ditembus sebelum lo (sisi beli dari "both sides" di video)
 *   long    : beli saat hi ditembus, walau lo sudah ditembus lebih dulu
 *   with    : first + sesi kemarin ditutup naik
 *   against : first + sesi kemarin ditutup turun
 *   (video tidak menjelaskan arti with/against; ini definisi kita)
 */
export const OPEN = 570, CLOSE = 960, TICK = 0.01;
export const FILTERS = ["first", "long", "with", "against"];

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
// detik epoch → { day: "YYYY-MM-DD", m: menit sejak 00:00 } waktu New York
export function nyTime(sec) {
  const p = {};
  for (const x of fmt.formatToParts(sec * 1000)) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, m: +p.hour * 60 + +p.minute };
}

// Candle mentah → daftar sesi reguler (09:30–16:00 New York).
export function sessions(c) {
  const out = [];
  let cur = null;
  for (let i = 0; i < c.t.length; i++) {
    const { day, m } = nyTime(c.t[i]);
    if (m < OPEN || m >= CLOSE) continue;
    if (!cur || cur.day !== day) { cur = { day, up: 0, bars: [] }; out.push(cur); }
    cur.bars.push({ t: c.t[i], m, o: c.open[i], h: c.high[i], l: c.low[i], c: c.close[i] });
  }
  for (let i = 1; i < out.length; i++) { // arah sesi kemarin
    const b = out[i - 1].bars;
    out[i].up = Math.sign(b.at(-1).c - b[0].o);
  }
  return out;
}

// Range pembukaan + candle pertama yang menembus hi. null bila candle pembukaan tidak ada.
export function opening(s, range) {
  if (!s.bars.length || s.bars[0].m !== OPEN) return null;
  let hi = -Infinity, lo = Infinity, i = 0;
  for (; i < s.bars.length && s.bars[i].m < OPEN + range; i++) {
    hi = Math.max(hi, s.bars[i].h); lo = Math.min(lo, s.bars[i].l);
  }
  if (!(hi > lo)) return null;
  const buy = hi + TICK;
  let k = -1, first = true;
  for (let j = i; j < s.bars.length; j++) {
    const b = s.bars[j];
    if (b.l < lo) first = false; // hi & lo ditembus di candle yang sama: urutan tak diketahui, dianggap bukan "first"
    if (b.h >= buy) { k = j; break; }
  }
  return { hi, lo, buy, k, first, broken: !first, entry: k < 0 ? null : Math.max(buy, s.bars[k].o) };
}

export const passes = (filter, o, up) =>
  filter === "long" ? true : !o.first ? false : filter === "with" ? up > 0 : filter === "against" ? up < 0 : true;

// Hasil dari candle masuk k. Pesimis: stop dicek lebih dulu, gap turun keluar di harga buka.
// Di candle masuk, target hanya dihitung bila candle DITUTUP di atasnya (high bisa saja terjadi sebelum masuk).
export function firstHit(bars, k, sl, tp) {
  for (let j = k; j < bars.length; j++) {
    const b = bars[j];
    if (b.l <= sl) return { j, res: "sl", px: j === k ? sl : Math.min(sl, b.o) };
    if (j === k ? b.c >= tp : b.h >= tp) return { j, res: "tp", px: j === k ? tp : Math.max(tp, b.o) };
  }
  return null;
}

/**
 * Satu hari, satu setting. nowM = menit New York sekarang bila sesi masih berjalan (Infinity untuk hari lampau).
 * state: nodata | range | armed | open | done | filtered | none
 */
export function runDay(s, p, nowM = Infinity) {
  if (nowM < OPEN + p.range) return { state: s.bars.length ? "range" : "nodata" };
  const o = opening(s, p.range);
  if (!o) return { state: "nodata" };
  const levels = (entry) => {
    const sl = entry - p.stop * (o.hi - o.lo);
    return { hi: o.hi, lo: o.lo, entry, sl, tp: entry + p.target * (entry - sl) };
  };
  const k = o.k >= 0 && s.bars[o.k].m < p.exit ? o.k : -1;
  if (k < 0) {
    const dead = !passes(p.filter, o, s.up);
    return { state: dead ? "filtered" : nowM < p.exit ? "armed" : "none", ...levels(o.buy) };
  }
  if (!passes(p.filter, o, s.up)) return { state: "filtered", ...levels(o.buy) };
  const L = { ...levels(o.entry), entryT: s.bars[k].t };
  let end = k;
  while (end + 1 < s.bars.length && s.bars[end + 1].m < p.exit) end++;
  const h = firstHit(s.bars.slice(0, end + 1), k, L.sl, L.tp);
  if (h) return { state: "done", ...L, res: h.res, exit: h.px, exitT: s.bars[h.j].t };
  if (nowM < p.exit) return { state: "open", ...L, last: s.bars[end].c };
  return { state: "done", ...L, res: "time", exit: s.bars[end].c, exitT: s.bars[end].t };
}

const feeSide = (usd, s) => Math.max(s.minFeeUsd, (usd * s.feePctPerSide) / 100) + s.fixedFeeUsd;
export const roundTripPct = (usd, s) => ((2 * feeSide(usd, s)) / usd) * 100;
export const netPct = (r, fee) => ((r.exit - r.entry) / r.entry) * 100 - fee;

// Ukuran posisi: rugi di stop = riskPct% modal, maksimal seluruh modal (tanpa leverage).
export function sizing(r, s) {
  const slPct = ((r.entry - r.sl) / r.entry) * 100, tpPct = ((r.tp - r.entry) / r.entry) * 100;
  const usd = Math.min(s.capitalUsd, (s.capitalUsd * s.riskPct) / slPct);
  const feePct = roundTripPct(usd, s);
  return { usd, fee: (usd * feePct) / 100, feePct, slPct, tpPct, netTp: (usd * (tpPct - feePct)) / 100, netSl: (-usd * (slPct + feePct)) / 100 };
}

export function summarize(nets) {
  const n = nets.length, sum = nets.reduce((a, b) => a + b, 0);
  return { n, winRate: n ? (nets.filter((x) => x > 0).length / n) * 100 : null, avg: n ? sum / n : null, sum };
}
