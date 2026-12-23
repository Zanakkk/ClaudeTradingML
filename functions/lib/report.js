import { wilsonLow } from "./grade.js";
import { summarize } from "./orb.js";

export const MIN_TRADES = 30; // syarat top up

export function buildReport(rows, validation, now = Date.now()) {
  const orb = rows.filter((x) => x.src === "orb").sort((a, b) => a.createdAt - b.createdAt);
  const done = orb.filter((x) => x.status === "done").sort((a, b) => a.exitT - b.exitT);
  const st = summarize(done.map((x) => x.netPct));
  const wins = done.filter((x) => x.netPct > 0).length;
  const count = (r) => done.filter((x) => x.res === r).length;
  const checks = [
    { k: "n", label: `Minimal ${MIN_TRADES} sinyal selesai`, ok: st.n >= MIN_TRADES, now: `${st.n}/${MIN_TRADES}` },
    { k: "sum", label: "Total untung bersih positif (setelah fee)", ok: st.n > 0 && st.sum > 0, now: st.n ? `${st.sum >= 0 ? "+" : ""}${st.sum.toFixed(1)}%` : "–" },
    { k: "val", label: "Lolos semua uji di tab Uji", ok: !!validation?.pass, now: validation?.checks ? `${validation.checks.filter((c) => c.ok).length}/${validation.checks.length}` : "–" },
  ];
  const pick = ({ id, symbol, entry, sl, tp, createdAt, status, res = null, exit = null, netPct = null }) => ({ id, symbol, entry, sl, tp, createdAt, status, res, exit, netPct });
  let cum = 0;
  return {
    generatedAt: now, total: orb.length,
    stats: { ...st, wins, winLow: wilsonLow(wins, st.n), byRes: { tp: count("tp"), sl: count("sl"), time: count("time") } },
    gate: { checks, pass: checks.every((c) => c.ok), min: MIN_TRADES },
    bySymbol: [...new Set(done.map((x) => x.symbol))].sort().map((symbol) => ({ symbol, ...summarize(done.filter((x) => x.symbol === symbol).map((x) => x.netPct)) })),
    curve: [0, ...done.map((x) => +(cum += x.netPct).toFixed(2))],
    open: orb.filter((x) => x.status === "open").reverse().map(pick),
    recent: [...done].reverse().slice(0, 60).map(pick),
  };
}
