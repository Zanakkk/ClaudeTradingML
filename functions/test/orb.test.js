import test from "node:test";
import assert from "node:assert/strict";
import { sessions, runDay, sizing, nyTime } from "../lib/orb.js";
import { variants, matrix, validate, pbo, probit, rng, fixed } from "../lib/validate.js";
import { DEFAULTS } from "../config.js";

const P = DEFAULTS.orb;
const T0 = Date.UTC(2025, 0, 6, 14, 30) / 1000; // Senin 09:30 New York
// bars: [open, high, low, close] per 30 menit
const day = (bars, up = 0) => ({ day: "2025-01-06", up, bars: bars.map(([o, h, l, c], i) => ({ t: T0 + i * 1800, m: 570 + i * 30, o, h, l, c })) });
const R = [100, 101, 99, 100]; // hi 101, lo 99 → beli 101.01, SL 97.01, TP 111.01

test("level sesuai aturan video", () => {
  const r = runDay(day([R]), P, 610);
  assert.equal(r.state, "armed");
  assert.deepEqual([r.entry, r.sl, r.tp].map((x) => +x.toFixed(2)), [101.01, 97.01, 111.01]);
});
test("target, stop, gap, dan waktu habis", () => {
  const E = [100, 102, 100, 102];
  assert.equal(runDay(day([R, E, [102, 112, 101, 111]]), P).res, "tp");
  assert.equal(runDay(day([R, E, [102, 112, 97, 111]]), P).res, "sl"); // dua-duanya kena: dihitung rugi
  assert.equal(runDay(day([R, E, [95, 96, 94, 95]]), P).exit, 95);     // gap turun: harga buka
  const t = runDay(day([R, E, ...Array(12).fill([102, 103, 101, 102.5])]), P);
  assert.equal(t.res, "time"); assert.equal(nyTime(t.exitT).m, 840); // candle terakhir sebelum 14:30
});
test("target di candle masuk tidak dihitung kecuali ditutup di atasnya", () => {
  assert.equal(runDay(day([R, [100, 112, 100, 103], [103, 104, 102, 103]]), P).res, "time");
});
test("filter first menolak bila low ditembus dulu; long tetap masuk", () => {
  const d = day([R, [100, 100, 98, 100], [100, 102, 100, 102]]);
  assert.equal(runDay(d, P).state, "filtered");
  assert.equal(runDay(d, { ...P, filter: "long" }).state, "done");
});
test("status saat sesi berjalan", () => {
  assert.equal(runDay(day([R]), P, 580).state, "range");
  assert.equal(runDay(day([R, [100, 102, 100, 102]]), P, 640).state, "open");
  assert.equal(runDay(day([R]), P, 900).state, "none");
  assert.equal(runDay({ ...day([R]), bars: day([R, R]).bars.slice(1) }, P).state, "nodata");
});
test("zona waktu: musim panas & dingin sama-sama buka di menit 570", () => {
  assert.deepEqual(nyTime(Date.UTC(2025, 6, 7, 13, 30) / 1000), { day: "2025-07-07", m: 570 });
  assert.deepEqual(nyTime(T0), { day: "2025-01-06", m: 570 });
});
test("posisi tidak melebihi modal dan rugi maksimal = risiko + fee", () => {
  const z = sizing({ entry: 100, sl: 96, tp: 110 }, DEFAULTS);
  assert.equal(z.usd, 25); assert.ok(Math.abs(z.netSl + 1 + z.fee) < 1e-9);
});

// Pasar acak 1 jam. drift = dorongan per candle setelah hi ditembus (keunggulan buatan).
function market(seed, days, drift = 0) {
  const r = rng(seed), c = { t: [], open: [], high: [], low: [], close: [] };
  let p = 100;
  const g = () => probit(Math.min(1 - 1e-9, Math.max(1e-9, r())));
  for (let d = 0, k = 0; k < days; d++) {
    const t0 = Date.UTC(2023, 0, 2 + d, 14, 30) / 1000, wd = new Date(t0 * 1000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    k++;
    const start = nyTime(t0).m === 570 ? t0 : t0 - 3600;
    let hi = 0, on = false;
    for (let b = 0; b < 7; b++) {
      const o = p; let h = p, l = p;
      for (let q = 0; q < 12; q++) { p *= 1 + 0.0015 * g() + (on ? drift : 0); h = Math.max(h, p); l = Math.min(l, p); if (b && p > hi) on = true; }
      if (!b) hi = h;
      c.t.push(start + b * 3600); c.open.push(o); c.high.push(h); c.low.push(l); c.close.push(p);
    }
  }
  return sessions(c);
}
const small = { ranges: [60, 120], targets: [1, 2.5, 5], stops: [0.4, 1, 2], exits: [690, 870, 960], filters: ["first", "long", "with", "against"] };

test("matriks cepat sama persis dengan simulasi satu per satu", () => {
  const ss = [market(1, 60), market(2, 60)], m = matrix(ss, 0.64, small);
  m.V.forEach((v, i) => {
    const f = fixed(ss, v, 0.64);
    let sum = 0; for (let d = 0; d < m.D; d++) sum += m.M[i * m.D + d];
    assert.equal(f.n, m.trades[i]); assert.ok(Math.abs(f.sum / 2 - sum) < 1e-3, JSON.stringify(v));
  });
});
test("pasar acak gagal, keunggulan asli lolos", () => {
  const noise = validate([1, 2, 3].map((s) => market(s, 300)), 0, P, small, 200);
  assert.equal(noise.pass, false);
  const edge = validate([1, 2, 3].map((s) => market(s, 300, 0.0006)), 0, P, small, 200);
  assert.ok(edge.best.locked > 0 && edge.reality.beats > 95 && edge.video.locked.sum > 0, JSON.stringify(edge.checks));
});
test("PBO: satu setting dominan → 0%", () => {
  const D = 160, n = 20, M = new Float32Array(n * D), r = rng(3);
  for (let i = 0; i < n; i++) for (let d = 0; d < D; d++) M[i * D + d] = r() - 0.5 + (i === 4 ? 2 : 0);
  const x = pbo(M, D, n, D); assert.equal(x.splits, 12870); assert.equal(x.pct, 0);
});
test("jumlah kombinasi & waktu hitung penuh", () => {
  assert.equal(variants().length, 7200);
  const ss = Array.from({ length: 10 }, (_, i) => market(i + 10, 500)), t = Date.now();
  const v = validate(ss, 0.64, P); assert.ok(v.sharpe.luck > 3 && v.sharpe.luck < 5);
  assert.equal(v.checks[0].ok, false); // semua versi rugi karena fee: uji overfit tidak boleh terlihat lolos
  console.log("uji penuh", Date.now() - t, "ms", JSON.stringify(v.checks.map((c) => [c.k, c.ok, c.now])));
  assert.equal(v.pass, false);
});
