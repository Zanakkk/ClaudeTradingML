import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import webpush from "web-push";
import crypto from "node:crypto";
import { scanOrb, runValidation } from "./orb.js";
import { candles, search, quotes } from "./yahoo.js";
import { getAuth } from "firebase-admin/auth";
import { journalOp } from "./journal.js";
import { DEFAULTS } from "./config.js";
import { logOrb, gradeOpen, loadRows } from "./siglog.js";
import { buildReport } from "./lib/report.js";

initializeApp();
const REGION = "us-central1";
const db = () => getFirestore();

// Pengaturan = default + override dari Firestore (config/settings), 1 read.
async function getSettings() {
  const snap = await db().doc("config/settings").get();
  return { ...DEFAULTS, ...(snap.exists ? snap.data() : {}) };
}

// Kunci VAPID dibuat otomatis sekali, disimpan di Firestore (tidak bisa dibaca klien).
async function initPush(settings) {
  const ref = db().doc("config/vapid");
  let v = (await ref.get()).data();
  if (!v) {
    v = webpush.generateVAPIDKeys();
    await ref.set(v);
  }
  webpush.setVapidDetails(settings.contactUrl, v.publicKey, v.privateKey);
  return v;
}

// Hasil uji terakhir. Dihitung sekali sehari oleh `check`; dihitung langsung hanya bila belum pernah ada.
const VAL = () => db().doc("orb/validation");
const lastValidation = async () => { const v = (await VAL().get()).data(); return v?.v === 1 ? v : null; };

const json = (res, code, body, cache) => {
  if (cache) res.set("Cache-Control", cache);
  res.status(code).json(body);
};

const SYMBOL_RE = /^[A-Za-z0-9.^=\-]{1,15}$/;
const INTERVALS = ["1m", "5m", "15m", "1h", "1d", "1wk"];
const RANGES = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "max"];
const parseSymbols = (q, max) =>
  String(q || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => SYMBOL_RE.test(x)).slice(0, max);

// Satu function untuk semua endpoint /api/*
export const api = onRequest(
  { region: REGION, memory: "512MiB", timeoutSeconds: 60, invoker: "public" },
  async (req, res) => {
    try {
      if (req.path === "/api/vapid") {
        const v = await initPush(await getSettings());
        return json(res, 200, { publicKey: v.publicKey }, "public, max-age=3600");
      }

      if (req.path === "/api/subscribe" && req.method === "POST") {
        const sub = req.body;
        if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json(res, 400, { error: "bad subscription" });
        const id = crypto.createHash("sha256").update(sub.endpoint).digest("hex").slice(0, 40);
        await db().doc(`subs/${id}`).set({ sub: { endpoint: sub.endpoint, keys: sub.keys }, createdAt: Date.now() });
        return json(res, 200, { ok: true });
      }

      if (req.path === "/api/signals") {
        const settings = await getSettings();
        const [results, val] = await Promise.all([scanOrb(settings.symbols, settings), lastValidation()]);
        const { symbols: _s, contactUrl: _c, ...pub } = settings;
        return json(res, 200, { generatedAt: Date.now(), settings: pub, results, pass: val?.pass ?? null }, "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
      }

      if (req.path === "/api/validation") {
        let v = await lastValidation();
        if (!v) { v = await runValidation(await getSettings()); await VAL().set(v); }
        return json(res, 200, v, "public, max-age=300, s-maxage=600");
      }

      if (req.path === "/api/chart") {
        const [symbol] = parseSymbols(req.query.symbol, 1);
        const interval = INTERVALS.includes(req.query.interval) ? req.query.interval : "15m";
        const range = RANGES.includes(req.query.range) ? req.query.range : "1mo";
        if (!symbol) return json(res, 400, { error: "symbol required" });
        const [c, [q]] = await Promise.all([candles(symbol, interval, range), quotes([symbol])]);
        const intraday = !["1d", "1wk"].includes(interval);
        return json(
          res, 200,
          {
            symbol, name: q?.name || c.meta.shortName || "", currency: c.meta.currency,
            price: q?.price ?? c.close[c.close.length - 1], prev: q?.prev ?? null, changePct: q?.changePct ?? null,
            interval, range, t: c.t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
          },
          intraday ? "public, max-age=15, s-maxage=30" : "public, max-age=60, s-maxage=120"
        );
      }

      if (req.path === "/api/search") {
        const q = String(req.query.q || "").trim().slice(0, 40);
        if (!q) return json(res, 200, { results: [] });
        return json(res, 200, { results: await search(q) }, "public, max-age=300, s-maxage=600");
      }

      if (req.path === "/api/quotes") {
        const symbols = parseSymbols(req.query.symbols, 60);
        return json(res, 200, { results: await quotes(symbols) }, "public, max-age=20, s-maxage=45, stale-while-revalidate=90");
      }

      if (req.path === "/api/report") {
        // rapor sinyal: hasil nyata semua sinyal yang dicatat sistem (publik, bukan data pribadi)
        const [rows, val] = await Promise.all([loadRows(db()), lastValidation()]);
        return json(res, 200, buildReport(rows, val), "public, max-age=60");
      }

      if (["/api/journal", "/api/profile", "/api/account"].includes(req.path) && req.method === "POST") {
        // semua endpoint akun butuh ID token Firebase milik pengguna yang sedang masuk
        const m = /^Bearer (.+)$/.exec(req.get("authorization") || "");
        let user = null;
        try { user = m ? await getAuth().verifyIdToken(m[1]) : null; } catch { user = null; }
        if (!user) return json(res, 401, { error: "auth" }, "no-store");
        const uid = user.uid, body = req.body || {};
        const settings = await getSettings();
        const pref = db().doc(`profiles/${uid}`);

        if (req.path === "/api/profile") {
          if (body.op === "set") {
            const p = body.profile || {};
            const clean = {};
            if (typeof p.name === "string") clean.name = p.name.slice(0, 40);
            if (Number(p.capital) > 0 && Number(p.capital) <= 1e7) clean.capital = Number(p.capital);
            if (["regular", "prestige"].includes(p.feeTier)) clean.feeTier = p.feeTier;
            if (Number(p.risk) > 0 && Number(p.risk) <= 1e6) clean.risk = Number(p.risk);
            if (typeof p.onboarded === "boolean") clean.onboarded = p.onboarded;
            if (["USD", "IDR"].includes(p.currency)) clean.currency = p.currency;
            if (p.rateManual === null) clean.rateManual = null;
            else if (Number(p.rateManual) > 1000 && Number(p.rateManual) < 100000) clean.rateManual = Number(p.rateManual);
            clean.updatedAt = Date.now();
            await pref.set(clean, { merge: true });
          }
          const snap = await pref.get();
          return json(res, 200, { profile: snap.exists ? snap.data() : null, email: user.email || null }, "no-store");
        }

        if (req.path === "/api/account") {
          if (body.op === "delete") {
            await Promise.all([pref.delete(), db().doc(`journals/${uid}`).delete()]);
            await getAuth().deleteUser(uid);
            return json(res, 200, { ok: true }, "no-store");
          }
          return json(res, 400, { error: "bad_input" }, "no-store");
        }

        // jurnal trade: tarif fee mengikuti pilihan akun (reguler / Prestige)
        const prof = (await pref.get()).data() || {};
        const fee = { pct: prof.feeTier === "prestige" ? settings.feePctPrestige : settings.feePctPerSide, min: settings.minFeeUsd, fixed: settings.fixedFeeUsd };
        const feeIdx = { pct: settings.feePctIdx, min: 0, fixed: 0 };
        try {
          return json(res, 200, await journalOp(db(), uid, body, fee, feeIdx), "no-store");
        } catch (e) {
          if (e.message === "bad_input" || e.message === "full") return json(res, 400, { error: e.message }, "no-store");
          throw e;
        }
      }

      return json(res, 404, { error: "not_found" });
    } catch (e) {
      console.error(e);
      if (/404|no data|not found/i.test(e.message || "")) return json(res, 404, { error: "not_found" }, "public, max-age=60");
      return json(res, 502, { error: "unavailable" }, "no-store");
    }
  }
);

// Pantau breakout tiap 5 menit di jam bursa AS (Senin–Jumat), kirim push untuk setiap breakout baru.
export const scan = onSchedule(
  { schedule: "*/5 9-15 * * 1-5", timeZone: "America/New_York", region: REGION, memory: "256MiB", timeoutSeconds: 120 },
  async () => {
    const settings = await getSettings();
    const results = await scanOrb(settings.symbols, settings);
    try { await logOrb(db(), results, settings.orb); await gradeOpen(db()); } catch (e) { console.error("siglog", e); }
    const buys = results.filter((r) => r.today && r.state === "open");
    if (!buys.length) return;

    // satu notifikasi per ticker per hari
    const day = buys[0].day;
    const stRef = db().doc("state/notified");
    const st = (await stRef.get()).data() || {};
    const done = st.day === day ? st.symbols || [] : [];
    const fresh = buys.filter((b) => !done.includes(b.symbol));
    if (!fresh.length) return;
    await stRef.set({ day, symbols: [...done, ...fresh.map((f) => f.symbol)] });

    await initPush(settings);
    const [subs, val] = await Promise.all([db().collection("subs").get(), lastValidation()]);
    await Promise.all(
      fresh.flatMap((b) => {
        const payload = JSON.stringify({
          title: `Breakout ${b.symbol} @ ${b.entry.toFixed(2)}`,
          body: `SL ${b.sl.toFixed(2)} · TP ${b.tp.toFixed(2)} · posisi $${b.plan.usd.toFixed(0)}${val?.pass ? "" : " · strategi BELUM lolos uji, simulasi saja"}`,
          tag: b.symbol,
        });
        return subs.docs.map(async (d) => {
          try {
            await webpush.sendNotification(d.data().sub, payload);
          } catch (e) {
            if (e.statusCode === 404 || e.statusCode === 410) await d.ref.delete();
          }
        });
      })
    );
  }
);

// Setelah bursa tutup: nilai sinyal yang tersisa, lalu ulangi seluruh uji dengan data terbaru.
export const check = onSchedule(
  { schedule: "20 17 * * 1-5", timeZone: "America/New_York", region: REGION, memory: "1GiB", timeoutSeconds: 300 },
  async () => {
    try { await gradeOpen(db()); } catch (e) { console.error("siglog", e); }
    await VAL().set(await runValidation(await getSettings()));
  }
);
