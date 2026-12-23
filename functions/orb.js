import { candles } from "./yahoo.js";
import { sessions, nyTime, runDay, sizing, roundTripPct } from "./lib/orb.js";
import { validate, fixed } from "./lib/validate.js";

// Status ORB hari ini (atau sesi terakhir) untuk tiap saham. Semua diambil paralel.
export async function scanOrb(symbols, s, now = Date.now() / 1000) {
  const ny = nyTime(now);
  return Promise.all(symbols.map(async (symbol) => {
    try {
      const c = await candles(symbol, "5m", "5d"), ss = sessions(c), d = ss.at(-1);
      if (!d) return { symbol, state: "nodata" };
      const today = d.day === ny.day;
      const r = runDay(d, s.orb, today ? ny.m : Infinity);
      return { symbol, day: d.day, today, price: c.close.at(-1), ...r, ...(r.entry ? { plan: sizing(r, s) } : {}) };
    } catch (e) {
      return { symbol, state: "error" };
    }
  }));
}

// Uji lengkap: 2 tahun candle 1 jam untuk pencarian + 60 hari candle 5 menit untuk setting video persis.
export async function runValidation(s) {
  const fee = roundTripPct(s.capitalUsd, s);
  const get = (itv, rg) => Promise.all(s.symbols.map((x) => candles(x, itv, rg).then(sessions).catch(() => null)));
  const [h1, m5] = await Promise.all([get("1h", "2y"), get("5m", "60d")]);
  // sesi hari ini bisa belum selesai, jadi tidak ikut diuji
  const today = nyTime(Date.now() / 1000).day;
  const past = (a) => a.filter((x) => x?.length).map((x) => x.filter((d) => d.day < today));
  const a = past(h1), b = past(m5);
  if (a.length < s.symbols.length / 2) throw new Error("unavailable");
  const exact = { setting: s.orb, days: Math.max(0, ...b.map((x) => x.length)), ...fixed(b, s.orb, fee), gross: fixed(b, s.orb, 0).avg };
  return { v: 1, generatedAt: Date.now(), ...validate(a, fee, s.orb), exact };
}
