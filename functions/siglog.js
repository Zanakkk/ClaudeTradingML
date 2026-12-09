import { candles } from "./yahoo.js";
import { gradeSignal } from "./lib/grade.js";

const COL = "signal_log";
const COOLDOWN_MS = 3 * 3600e3;   // sinyal BELI: satu simbol tidak dicatat lagi dalam 3 jam
const COOLDOWN_SOFT = 12 * 3600e3; // LEMAH/TUNGGU: 12 jam, supaya tidak menumpuk sampel yang saling mirip
const keyOf = (x) => `${x.src}:${x.call || "BELI"}:${x.symbol}`;
const VOID_MS = 7 * 864e5;        // belum selesai setelah 7 hari (data hilang) → dibatalkan, tidak dihitung

// Ubah hasil Screener (hanya "BELI SEKARANG") dan hasil Sinyal 15 menit (BUY) menjadi catatan seragam.
export function fromScreener(out, now = Date.now()) {
  const items = [];
  for (const r of out.results) {
    if (!r.lastT) continue;
    // BELI & LEMAH: aturan masuk terpenuhi sekarang. TUNGGU: tren naik & saham layak dipantau (KANDIDAT/PANTAU), masuk hipotetis di harga sekarang.
    const watch = r.call === "TUNGGU" && (r.verdict === "KANDIDAT" || r.verdict === "PANTAU");
    if (!(r.call === "BELI" || r.call === "LEMAH" || watch)) continue;
    const e = r.entry || { price: r.price, sl: r.price * (1 - r.slPct / 100), tp: r.price * (1 + r.tpPct / 100) };
    items.push({
      src: "screener", call: r.call, tf: "1h", barSec: 3600, symbol: r.symbol, cur: r.cur, conf: r.conf, strong: !!r.strong, score: r.score,
      barT: r.lastT, entry: e.price, sl: e.sl, tp: e.tp, rtFeePct: r.rtFeePct,
      predWin: r.bt.winShr != null ? +(r.bt.winShr * 100).toFixed(1) : null, predMc: r.mc?.pProfit ?? null,
      predNet: +r.bt.avgNet.toFixed(2), btTrades: r.bt.trades, createdAt: now,
    });
  }
  return items;
}
export function fromSignals(results, now = Date.now()) {
  return results
    .filter((r) => r.action === "BUY" && r.updated)
    .map((r) => ({
      src: "sinyal", call: "BELI", tf: "15m", barSec: 900, symbol: r.symbol, cur: "USD", conf: "–", strong: false, score: null,
      barT: r.updated, entry: r.price, sl: r.sl, tp: r.tp, rtFeePct: (r.fee / r.positionUsd) * 100,
      predWin: null, predMc: null, predNet: +((r.netTp / r.positionUsd) * 100).toFixed(2), btTrades: null, createdAt: now,
    }));
}

// Simpan sinyal baru. Lewati bila simbol sama masih terbuka atau baru dicatat (cooldown).
export async function logSignals(db, items, now = Date.now()) {
  if (!items.length) return 0;
  const stRef = db.doc("state/siglog");
  const last = (await stRef.get()).data()?.last || {};
  const openSnap = await db.collection(COL).where("status", "==", "open").get();
  const open = new Set(openSnap.docs.map((d) => keyOf(d.data())));
  let saved = 0;
  for (const it of items) {
    const key = keyOf(it);
    if (open.has(key) || now - (last[key] || 0) < (it.call === "BELI" ? COOLDOWN_MS : COOLDOWN_SOFT)) continue;
    try {
      await db.collection(COL).doc(`${it.src}_${it.call}_${it.symbol.replace(/[^A-Za-z0-9]/g, "")}_${it.barT}`).create({ ...it, status: "open" });
      last[key] = now; open.add(key); saved++;
    } catch (e) { /* sudah ada (jalan ganda) → abaikan */ }
  }
  for (const k of Object.keys(last)) if (now - last[k] > 2 * 864e5) delete last[k];
  await stRef.set({ last });
  return saved;
}

async function pool(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k]); }
  }));
}

// Nilai semua sinyal yang masih terbuka. tf: batasi ke "1h" / "15m" (opsional).
export async function gradeOpen(db, tf = null, now = Date.now()) {
  let q = db.collection(COL).where("status", "==", "open");
  const snap = await q.limit(120).get();
  const docs = snap.docs.filter((d) => !tf || d.data().tf === tf);
  const groups = new Map();
  for (const d of docs) {
    const s = d.data(), key = `${s.symbol}|${s.tf}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  let closed = 0;
  await pool([...groups.entries()], 6, async ([key, ds]) => {
    const [symbol, itf] = key.split("|");
    let h = null;
    try { h = await candles(symbol, itf, itf === "1h" ? "1mo" : "5d"); } catch { /* coba lagi di putaran berikut */ }
    for (const d of ds) {
      const s = d.data();
      const g = h ? gradeSignal(s, h, now / 1000) : null;
      if (g) {
        await d.ref.update({ status: "done", res: g.res, exit: g.exit, exitT: g.exitT, bars: g.bars, gross: +g.gross.toFixed(3), netPct: +g.netPct.toFixed(3), resolvedAt: now });
        closed++;
      } else if (now - s.createdAt > VOID_MS) {
        await d.ref.update({ status: "void", resolvedAt: now });
      }
    }
  });
  return closed;
}

export async function loadRows(db, limit = 600) {
  const snap = await db.collection(COL).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
