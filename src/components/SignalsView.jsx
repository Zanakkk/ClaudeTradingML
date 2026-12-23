import { useEffect, useState, useCallback } from "react";
import { getJSON, fmt, pct, usd, errText } from "../lib/api.js";
import { money } from "../lib/money.js";
import { Icon, Notice } from "./ui.jsx";

function b64ToUint8(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
// urutan tampil, label, kelas warna
const ST = {
  open: [0, "Breakout: masuk", "BUY"], armed: [1, "Pasang beli stop", "SKIP_FEE"], range: [2, "Menunggu range", ""],
  done: [3, "Selesai", ""], none: [4, "Tidak ada breakout", ""], filtered: [5, "Batal: tembus bawah dulu", ""],
  nodata: [6, "Data kurang", ""], error: [7, "Tidak ada data", ""],
};
const RES = { tp: "target kena", sl: "batas rugi kena", time: "keluar di batas waktu" };
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")}`;

export default function SignalsView({ onOpen, onTest, onRecord }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState("");
  const [push, setPush] = useState(typeof Notification !== "undefined" && Notification.permission === "granted");

  const load = useCallback(async () => {
    try { setData(await getJSON("/api/signals")); setError(null); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); const id = setInterval(load, 60_000); return () => clearInterval(id); }, [load]);

  async function enablePush() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("Browser ini belum mendukung notifikasi.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Izin notifikasi ditolak. Aktifkan dari pengaturan browser.");
      const { publicKey } = await getJSON("/api/vapid");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
      const r = await fetch("/api/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub) });
      if (!r.ok) throw new Error("Notifikasi belum bisa diaktifkan. Coba lagi.");
      setPush(true); setMsg("Notifikasi aktif. Kamu akan dapat pesan saat ada breakout baru.");
    } catch (e) { setMsg(e.message); }
  }

  if (error && !data) return <Notice title="Sinyal belum bisa dimuat" text={errText(error)} action="Coba lagi" onAction={load} />;
  if (!data) return <div className="skeleton tall" />;

  const rows = data.results.slice().sort((a, b) => ST[a.state][0] - ST[b.state][0]);
  const s = data.settings, o = s.orb;
  const live = rows.filter((r) => r.today && r.state === "open").length;
  const armed = rows.filter((r) => r.today && r.state === "armed").length;
  const done = rows.filter((r) => r.state === "done").length;
  const today = rows.some((r) => r.today);
  const lastDay = rows.find((r) => r.day)?.day;

  return (
    <div className="stack">
      <section className="hero">
        <div>
          <div className="eyebrow">Opening Range Breakout · dipantau tiap 5 menit</div>
          <h1>{live ? `${live} breakout aktif` : armed ? `${armed} saham siap dipasang` : done ? `${done} breakout sudah selesai` : "Belum ada breakout"}</h1>
          <p>{today ? `Tandai high dan low ${o.range} menit pertama. Beli saat high ditembus, keluar paling lambat ${hhmm(o.exit)} waktu New York.` : `Bursa belum buka hari ini. Yang tampil adalah sesi terakhir${lastDay ? ` (${lastDay})` : ""}.`}</p>
        </div>
        <button className="btn" onClick={enablePush} disabled={push}><Icon name="bell" />{push ? "Notifikasi aktif" : "Aktifkan notifikasi"}</button>
      </section>
      {msg && <p className="muted pad">{msg}</p>}
      {!data.pass && (
        <section className="card verdict bad">
          <p className="verdict-t">{data.pass === false ? "Strategi ini belum lolos uji" : "Strategi ini belum diuji"}</p>
          <p className="s-note" style={{ marginTop: 0 }}>Pakai sinyal di bawah untuk simulasi dulu, jangan dengan uang sungguhan.</p>
          <div className="row-btn"><button className="btn ghost sm" onClick={onTest}>Lihat hasil uji</button></div>
        </section>
      )}
      <div className="rules">
        <span>Range {o.range} menit</span><span>Stop {o.stop}× range</span><span>Target {o.target}× stop</span><span>Keluar {hhmm(o.exit)} NY</span><span>Hanya beli</span><span>Modal {money(s.capitalUsd, 0)}</span><span>Risiko {s.riskPct}% / trade</span>
      </div>

      {rows.map((r) => {
        const [, label, cls] = ST[r.state], p = r.plan;
        const plan = p && ["open", "armed", "done"].includes(r.state);
        const net = r.state === "done" ? ((r.exit - r.entry) / r.entry) * 100 - p.feePct : null;
        return (
          <article key={r.symbol} className={`scard ${cls}`} onClick={() => onOpen(r.symbol)}>
            <div className="srow">
              <div className="sname">
                <b className="sym">{r.symbol}</b>
                <span className="muted">{r.hi ? `Range ${fmt(r.lo)} – ${fmt(r.hi)}` : "Range belum terbentuk"}</span>
              </div>
              <span className="mono">{fmt(r.price)}</span>
              <span className={`badge ${cls}`}>{label}</span>
            </div>
            {plan && (
              <>
                <div className="ladder" aria-hidden><i className="lsl" style={{ flex: r.entry - r.sl }} /><b /><i className="ltp" style={{ flex: r.tp - r.entry }} /></div>
                <div className="lvals">
                  <span className="neg">SL {fmt(r.sl)}<small>{usd(p.netSl)}</small></span>
                  <span className="mid">Beli {fmt(r.entry)}<small>posisi {money(p.usd, 0)}</small></span>
                  <span className="up">TP {fmt(r.tp)}<small>{usd(p.netTp)}</small></span>
                </div>
                <div className="feeline">
                  {r.state === "done"
                    ? <>Hasil: {RES[r.res]} di {fmt(r.exit)}, bersih <b>{pct(net)}</b></>
                    : <>Fee beli + jual <b>{usd(p.fee)}</b> ({p.feePct.toFixed(2)}%), target {pct(p.tpPct)}</>}
                </div>
                {r.today && r.state === "open" && (
                  <button className="btn wide rec" onClick={(e) => { e.stopPropagation(); onRecord({ symbol: r.symbol, name: r.symbol, price: r.price, cur: "USD", usd: p.usd, sl: r.sl, tp: r.tp }); }}>Catat masuk {r.symbol}</button>
                )}
              </>
            )}
          </article>
        );
      })}
      <p className="disc">Angka bersih sudah dikurangi fee beli dan jual. Data Yahoo bisa terlambat, jadi harga masuk nyata bisa lebih buruk. Alat bantu analisa, bukan saran investasi. Diperbarui {new Date(data.generatedAt).toLocaleTimeString("id-ID")}.</p>
    </div>
  );
}
