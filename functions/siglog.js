import { candles } from "./yahoo.js";
import { sessions, nyTime, runDay, netPct } from "./lib/orb.js";

const COL = "signal_log";
const VOID_MS = 7 * 864e5; // belum selesai setelah 7 hari (data hilang) → dibatalkan, tidak dihitung

// Setiap breakout yang masuk dicatat, tanpa dipilih-pilih. Satu dokumen per saham per hari.
export async function logOrb(db, results, setting, now = Date.now()) {
  let saved = 0;
  for (const r of results) {
    if (!r.today || !r.entryT) continue; // open, atau sudah selesai di antara dua pemindaian
    const id = `orb_${r.symbol.replace(/[^A-Za-z0-9]/g, "")}_${r.day}`;
    try {
      await db.collection(COL).doc(id).create({
        src: "orb", symbol: r.symbol, day: r.day, setting, entry: r.entry, sl: r.sl, tp: r.tp,
        rtFeePct: r.plan.feePct, createdAt: now, status: "open",
      });
      saved++;
    } catch (e) {
      if (e.code !== 6) throw e; // 6 = sudah tercatat
    }
  }
  return saved;
}

// Nilai sinyal terbuka dengan aturan yang sama persis dengan pengujian (runDay).
export async function gradeOpen(db, now = Date.now()) {
  const snap = await db.collection(COL).where("status", "==", "open").limit(200).get();
  const cache = new Map(), ny = nyTime(now / 1000);
  let closed = 0;
  for (const d of snap.docs) {
    const x = d.data();
    if (x.src === "orb") {
      if (!cache.has(x.symbol)) cache.set(x.symbol, await candles(x.symbol, "5m", "1mo").then(sessions).catch(() => []));
      const s = cache.get(x.symbol).find((y) => y.day === x.day);
      const r = s ? runDay(s, x.setting, x.day === ny.day ? ny.m : Infinity) : null;
      if (r?.state === "done") {
        await d.ref.update({ status: "done", res: r.res, entry: r.entry, exit: r.exit, exitT: r.exitT, netPct: +netPct(r, x.rtFeePct).toFixed(3), resolvedAt: now });
        closed++;
        continue;
      }
    }
    if (now - x.createdAt > VOID_MS) await d.ref.update({ status: "void", resolvedAt: now }); // termasuk sinyal aturan lama
  }
  return closed;
}

export async function loadRows(db, limit = 600) {
  const snap = await db.collection(COL).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
