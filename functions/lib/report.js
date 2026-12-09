import { wilsonLow } from "./grade.js";

const CONF = ["Tinggi", "Sedang", "Rendah", "Belum cukup data"];
export const GATE = { minTrades: 30, maxWinGap: 10 }; // syarat top up

// Statistik sekumpulan sinyal yang sudah selesai.
export function stats(rows) {
  const r = rows.filter((x) => x.status === "done");
  const n = r.length;
  const wins = r.filter((x) => x.netPct > 0).length;
  const sum = r.reduce((a, x) => a + x.netPct, 0);
  const wp = r.filter((x) => x.predWin != null);
  const mc = r.filter((x) => x.predMc != null);
  return {
    n, wins, losses: n - wins,
    winRate: n ? (wins / n) * 100 : null,
    winLow: wilsonLow(wins, n),
    avgNet: n ? sum / n : null,
    sumNet: sum,
    predWin: wp.length ? wp.reduce((a, x) => a + x.predWin, 0) / wp.length : null,
    predMc: mc.length ? mc.reduce((a, x) => a + x.predMc, 0) / mc.length : null,
    byRes: { tp: r.filter((x) => x.res === "tp").length, sl: r.filter((x) => x.res === "sl").length, time: r.filter((x) => x.res === "time").length },
    avgBars: n ? r.reduce((a, x) => a + x.bars, 0) / n : null,
    best: n ? Math.max(...r.map((x) => x.netPct)) : null,
    worst: n ? Math.min(...r.map((x) => x.netPct)) : null,
  };
}

// Syarat sebelum top up: dihitung hanya dari sinyal Screener dengan keyakinan Tinggi.
export function gate(st) {
  const checks = [
    { k: "n", label: `Minimal ${GATE.minTrades} sinyal selesai`, ok: st.n >= GATE.minTrades, now: `${st.n}/${GATE.minTrades}` },
    { k: "sum", label: "Total untung bersih positif (setelah fee)", ok: st.n > 0 && st.sumNet > 0, now: st.n ? `${st.sumNet >= 0 ? "+" : ""}${st.sumNet.toFixed(1)}%` : "–" },
    { k: "win", label: `Win rate nyata tidak lebih dari ${GATE.maxWinGap} poin di bawah prediksi`, ok: st.n > 0 && st.predWin != null && st.winRate >= st.predWin - GATE.maxWinGap, now: st.n && st.predWin != null ? `${st.winRate.toFixed(0)}% vs ${st.predWin.toFixed(0)}%` : "–" },
  ];
  return { checks, pass: checks.every((c) => c.ok) };
}

export function buildReport(rows, now = Date.now()) {
  const sorted = [...rows].sort((a, b) => a.createdAt - b.createdAt);
  const out = { generatedAt: now, total: rows.length, groups: {} };
  const callOf = (x) => x.call || "BELI";
  const scr = sorted.filter((x) => x.src === "screener" && callOf(x) === "BELI");
  const g = { all: stats(scr) };
  for (const c of CONF) g[c] = stats(scr.filter((x) => x.conf === c));
  out.groups.screener = g;
  out.groups.sinyal = { all: stats(sorted.filter((x) => x.src === "sinyal")) };
  // pembanding: sinyal yang TIDAK memenuhi syarat BELI penuh (tidak ikut syarat top up)
  out.groups.lemah = { all: stats(sorted.filter((x) => x.src === "screener" && callOf(x) === "LEMAH")) };
  out.groups.pantau = { all: stats(sorted.filter((x) => x.src === "screener" && callOf(x) === "TUNGGU")) };
  const hi = scr.filter((x) => x.conf === "Tinggi" && x.status === "done");
  out.gate = gate(out.groups.screener.Tinggi);
  // kurva kumulatif % bersih (urut waktu selesai)
  const byDone = (rs) => [...rs].sort((a, b) => a.resolvedAt - b.resolvedAt);
  const curve = (rs) => byDone(rs).reduce((a, x) => [...a, +((a.at(-1) ?? 0) + x.netPct).toFixed(2)], [0]);
  out.curve = { Tinggi: curve(hi), all: curve(scr.filter((x) => x.status === "done")) };
  const pick = (x) => ({
    id: x.id, symbol: x.symbol, src: x.src, call: callOf(x), conf: x.conf, cur: x.cur, entry: x.entry, sl: x.sl, tp: x.tp,
    createdAt: x.createdAt, status: x.status, res: x.res ?? null, exit: x.exit ?? null, bars: x.bars ?? null,
    netPct: x.netPct ?? null, predWin: x.predWin ?? null, resolvedAt: x.resolvedAt ?? null, maxBars: 12, barSec: x.barSec,
  });
  out.open = sorted.filter((x) => x.status === "open").reverse().map(pick);
  out.recent = sorted.filter((x) => x.status === "done").reverse().slice(0, 60).map(pick);
  return out;
}
