import { FILTERS, opening, passes, firstHit, runDay, netPct, summarize } from "./orb.js";

/**
 * Uji seperti di video: kunci separuh data terakhir, cari setting terbaik di separuh pertama, lalu
 *  1) PBO           : peluang overfit (Bailey, Borwein, López de Prado & Zhu)
 *  2) Reality check : apakah yang terbaik mengalahkan keberuntungan (White)
 *  3) Sharpe        : dibanding Sharpe terbaik yang diharapkan dari N percobaan tanpa keunggulan (Bailey & López de Prado)
 *  4) Data terkunci : hasil & peringkat setting terbaik di data yang belum pernah dilihat
 */
export const LIMITS = { pbo: 10, beats: 95, topPct: 10 };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const GRID = {
  ranges: [60, 120],                          // data 2 tahun Yahoo = candle 1 jam, jadi range terkecil 60 menit
  targets: range(20, (i) => (i + 1) / 2),     // 0,5x – 10x stop
  stops: range(10, (i) => (i + 1) / 5),       // 0,2x – 2x range
  exits: [690, 750, 810, 870, 960],           // 11:30, 12:30, 13:30, 14:30, 16:00
  filters: FILTERS,
};

export function variants(g = GRID) {
  const v = [];
  for (const r of g.ranges) for (const stop of g.stops) for (const target of g.targets)
    for (const exit of g.exits) if (exit > 570 + r) for (const filter of g.filters) v.push({ range: r, stop, target, exit, filter });
  return v;
}

// Matriks hasil: baris = setting, kolom = hari, isi = rata-rata hasil bersih % semua saham hari itu (0 bila tidak trade).
export function matrix(bySymbol, fee, g = GRID) {
  const V = variants(g), id = new Map(V.map((v, i) => [`${v.range}|${v.stop}|${v.target}|${v.exit}|${v.filter}`, i]));
  const days = [...new Set(bySymbol.flatMap((s) => s.map((d) => d.day)))].sort();
  const D = days.length, col = new Map(days.map((d, i) => [d, i]));
  const M = new Float32Array(V.length * D), trades = new Uint32Array(V.length);
  const w = 1 / bySymbol.length;
  for (const ss of bySymbol) for (const s of ss) for (const r of g.ranges) {
    const o = opening(s, r);
    if (!o || o.k < 0) continue;
    const fs = g.filters.filter((f) => passes(f, o, s.up));
    if (!fs.length) continue;
    const bars = s.bars, k = o.k, d = col.get(s.day);
    const outs = g.exits.filter((e) => e > 570 + r && bars[k].m < e).map((e) => {
      let j = k;
      while (j + 1 < bars.length && bars[j + 1].m < e) j++;
      return [e, j];
    });
    for (const stop of g.stops) {
      const sl = o.entry - stop * (o.hi - o.lo);
      for (const target of g.targets) {
        const h = firstHit(bars, k, sl, o.entry + target * (o.entry - sl));
        for (const [e, j] of outs) {
          const net = (((h && h.j <= j ? h.px : bars[j].c) - o.entry) / o.entry) * 100 - fee;
          for (const f of fs) {
            const i = id.get(`${r}|${stop}|${target}|${e}|${f}`);
            M[i * D + d] += net * w; trades[i]++;
          }
        }
      }
    }
  }
  return { V, days, M, D, trades };
}

const sums = (M, D, n, a, b) => {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let t = 0; for (let d = a; d < b; d++) t += M[i * D + d]; out[i] = t; }
  return out;
};
const argmax = (a) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
const betterThan = (a, i) => { let n = 0; for (const x of a) if (x > a[i]) n++; return n; };

function combos(n, k) {
  const out = [];
  (function go(s, c) { if (c.length === k) { out.push(c); return; } for (let i = s; i <= n - (k - c.length); i++) go(i + 1, [...c, i]); })(0, []);
  return out;
}

// Semua cara membagi 16 blok jadi 8 + 8: pilih terbaik di 8, lihat peringkatnya di 8 lainnya.
export function pbo(M, D, n, T, blocks = 16) {
  const B = range(blocks, (b) => sums(M, D, n, Math.floor((b * T) / blocks), Math.floor(((b + 1) * T) / blocks)));
  const tot = sums(M, D, n, 0, T), is = new Float64Array(n);
  const splits = combos(blocks, blocks / 2);
  let bad = 0;
  for (const c of splits) {
    is.fill(0);
    for (const b of c) { const x = B[b]; for (let i = 0; i < n; i++) is[i] += x[i]; }
    const k = argmax(is), oos = tot[k] - is[k];
    let below = 0, same = 0;
    for (let i = 0; i < n; i++) { const x = tot[i] - is[i]; if (x < oos - 1e-9) below++; else if (x <= oos + 1e-9) same++; }
    if ((below + same / 2) / n < 0.5) bad++;
  }
  return { splits: splits.length, bad, pct: (bad / splits.length) * 100 };
}

export function rng(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Buang keunggulan tiap setting (kurangi rata-ratanya), acak ulang harinya, catat yang terbaik karena beruntung.
export function realityCheck(M, D, n, T, iters = 1000, seed = 7) {
  const tot = sums(M, D, n, 0, T), best = Math.max(...tot), rnd = rng(seed), luck = [];
  const cnt = new Float64Array(T);
  for (let it = 0; it < iters; it++) {
    cnt.fill(-1); // jumlah kemunculan − 1, jadi Σ cnt·r = Σ(r* − rata-rata)
    for (let d = 0; d < T; d++) cnt[Math.floor(rnd() * T)]++;
    let mx = -Infinity;
    for (let i = 0; i < n; i++) { let t = 0; const o = i * D; for (let d = 0; d < T; d++) t += cnt[d] * M[o + d]; if (t > mx) mx = t; }
    luck.push(mx);
  }
  luck.sort((a, b) => a - b);
  return { iters, beats: (luck.filter((x) => x < best).length / iters) * 100, typical: luck[iters >> 1] };
}

// Kuantil normal baku (Acklam)
export function probit(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p > 0.97575) return -probit(1 - p);
  if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Sharpe setting terbaik vs yang terbaik karena beruntung dari n percobaan. Sebaran Sharpe tanpa keunggulan = sqrt(252/T);
// sebaran antar-setting tidak dipakai karena di data kita isinya terutama perbedaan fee, bukan keberuntungan.
export function luckSharpe(M, D, n, T, best) {
  let s = 0, q = 0; const o = best * D;
  for (let d = 0; d < T; d++) { const x = M[o + d]; s += x; q += x * x; }
  const m = s / T, sd = Math.sqrt(Math.max(0, q / T - m * m)), g = 0.5772156649;
  return {
    mine: sd > 1e-9 ? (m / sd) * Math.sqrt(252) : 0,
    luck: Math.sqrt(252 / T) * ((1 - g) * probit(1 - 1 / n) + g * probit(1 - 1 / (n * Math.E))), tries: n,
  };
}

// Hasil satu setting tetap di daftar sesi (untuk setting video, tanpa pencarian)
export const fixed = (bySymbol, p, fee, from = "", to = "9999") =>
  summarize(bySymbol.flatMap((ss) => ss.filter((s) => s.day >= from && s.day < to).map((s) => runDay(s, p)).filter((r) => r.state === "done").map((r) => netPct(r, fee))));

export function validate(bySymbol, fee, live, g = GRID, iters = 1000) {
  const { V, days, M, D, trades } = matrix(bySymbol, fee, g);
  if (D < 200) return { error: "not_enough_data" };
  const n = V.length, T = D >> 1, split = days[T];
  const train = sums(M, D, n, 0, T), lock = sums(M, D, n, T, D), k = argmax(train);
  const P = pbo(M, D, n, T), R = realityCheck(M, D, n, T, iters), S = luckSharpe(M, D, n, T, k);
  const beatenBy = betterThan(lock, k);
  const video = { ...live, range: g.ranges[0] };
  const vid = { setting: video, all: fixed(bySymbol, video, fee), locked: fixed(bySymbol, video, fee, split) };
  const checks = [
    { k: "pbo", label: `Peluang overfit di bawah ${LIMITS.pbo}%`, ok: train[k] > 0 && P.pct < LIMITS.pbo, now: train[k] > 0 ? `${P.pct.toFixed(0)}%` : "semua versi rugi" },
    { k: "rc", label: `Mengalahkan ${LIMITS.beats}% simulasi keberuntungan`, ok: train[k] > 0 && R.beats >= LIMITS.beats, now: `${R.beats.toFixed(0)}%` },
    { k: "sr", label: "Sharpe di atas hasil keberuntungan", ok: S.mine > S.luck, now: `${S.mine.toFixed(1)} vs ${S.luck.toFixed(1)}` },
    { k: "lock", label: `Untung di data terkunci dan masuk ${LIMITS.topPct}% teratas`, ok: lock[k] > 0 && beatenBy < (n * LIMITS.topPct) / 100, now: `${lock[k] >= 0 ? "+" : ""}${lock[k].toFixed(1)}%` },
    { k: "video", label: "Setting video untung setelah fee", ok: vid.all.sum > 0 && vid.locked.sum > 0, now: vid.all.avg == null ? "–" : `${vid.all.avg >= 0 ? "+" : ""}${vid.all.avg.toFixed(2)}%/trade` },
  ];
  const curve = []; let c = 0;
  for (let d = 0; d < D; d++) { c += M[k * D + d]; if (d % 5 === 4 || d === D - 1) curve.push(+c.toFixed(2)); }
  return {
    tested: n, symbols: bySymbol.length, days: D, from: days[0], split, to: days[D - 1], feePct: fee,
    best: { ...V[k], trades: trades[k], train: train[k], locked: lock[k], beatenBy },
    pbo: P, reality: R, sharpe: S, video: vid, checks, pass: checks.every((x) => x.ok), curve, splitAt: Math.floor(T / 5),
  };
}
