import { useEffect, useState, useCallback } from "react";
import { getJSON, errText, pct } from "../lib/api.js";
import { Notice, Spark } from "./ui.jsx";
import { money, moneyS, px } from "../lib/money.js";

const RES = { tp: ["Target kena", "up"], sl: ["Batas rugi kena", "down"], time: ["Waktu habis", ""] };
const when = (t) => new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const tone = (x) => (x == null ? "" : x >= 0 ? "up" : "down");

export default function ReportView({ profile, onOpen }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => { setErr(null); getJSON("/api/report").then(setD).catch(setErr); }, []);
  useEffect(() => { load(); }, [load]);

  if (err && !d) return <Notice title="Rapor belum bisa dimuat" text={errText(err)} action="Coba lagi" onAction={load} />;
  if (!d) return <div className="skeleton tall" />;
  const s = d.stats, g = d.gate, cap = profile?.capital || 100, total = d.curve.at(-1);

  return (
    <div className="stack cols">
      <section className="card hero-s">
        <div className="eyebrow">Rapor sinyal · hasil nyata</div>
        <h2 className={g.pass ? "up" : ""}>{g.pass ? "Lolos syarat top up" : "Belum waktunya top up"}</h2>
        <p className="s-line">Setiap breakout dicatat otomatis, lalu dinilai dengan harga sesudahnya.</p>
        <div className="r-prog"><i style={{ width: `${Math.min(100, (s.n / g.min) * 100)}%` }} /></div>
        <ul className="r-checks">
          {g.checks.map((c) => <li key={c.k} className={c.ok ? "ok" : ""}><span className="r-mark">{c.ok ? "✓" : "✗"}</span><span>{c.label}</span><b>{c.now}</b></li>)}
        </ul>
        <p className="s-note">{d.total === 0 ? "Belum ada sinyal tercatat. Pencatatan berjalan otomatis saat bursa AS buka." : s.n < g.min ? `Sampel masih kecil. Jangan menyimpulkan sebelum ${g.min} sinyal selesai.` : "Ini hasil nyata, bukan backtest. Tetap mulai dengan modal kecil."}</p>
      </section>

      {s.n > 0 && (
        <section className="card">
          <h3>Hasil per saham</h3>
          <div className="r-tbl">
            <div className="r-tr h r4"><span>Saham</span><span>Selesai</span><span>Menang</span><span>Rata² bersih</span></div>
            {[...d.bySymbol, { symbol: "Semua", ...s }].map((x) => (
              <div className="r-tr r4" key={x.symbol}><span>{x.symbol}</span><span>{x.n}</span><span>{x.winRate.toFixed(0)}%</span><span className={tone(x.avg)}>{pct(x.avg)}</span></div>
            ))}
          </div>
          <p className="s-line">{s.byRes.tp} kena target, {s.byRes.sl} kena batas rugi, {s.byRes.time} keluar di batas waktu. Batas bawah win rate (selang 90%): <b>{s.winLow.toFixed(0)}%</b>.</p>
        </section>
      )}

      {d.curve.length > 2 && (
        <section className="card">
          <h3>Kurva hasil bersih</h3>
          <Spark data={d.curve} up={total >= 0} w={300} h={56} />
          <p className="s-note">Total <b className={tone(total)}>{pct(total, 1)}</b>. Kalau tiap sinyal dibeli {money(cap)}: ≈ <b className={tone(total)}>{moneyS((total * cap) / 100)}</b> setelah fee.</p>
        </section>
      )}

      <section className="card">
        <h3>Sedang berjalan · {d.open.length}</h3>
        {!d.open.length && <p className="muted">Tidak ada breakout yang berjalan.</p>}
        {d.open.map((t) => (
          <div className="pos" key={t.id}>
            <div className="pos-h"><button className="linkb" onClick={() => onOpen(t.symbol)}><b>{t.symbol}</b></button><span className="muted">{when(t.createdAt)}</span></div>
            <div className="pos-m"><span>Masuk {px("USD", t.entry)}</span><span className="down">SL {px("USD", t.sl)}</span><span className="up">TP {px("USD", t.tp)}</span></div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>Riwayat · {d.recent.length}</h3>
        {!d.recent.length && <p className="muted">Belum ada sinyal yang selesai.</p>}
        {d.recent.map((t) => (
          <div className="pos" key={t.id}>
            <div className="pos-h"><button className="linkb" onClick={() => onOpen(t.symbol)}><b>{t.symbol}</b></button><span className="muted">{when(t.createdAt)}</span><b className={tone(t.netPct)}>{pct(t.netPct)}</b></div>
            <div className="pos-m"><span className={RES[t.res]?.[1]}>{RES[t.res]?.[0]}</span><span>{px("USD", t.entry)} → {px("USD", t.exit)}</span></div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>Cara menilainya</h3>
        <p className="s-note" style={{ marginTop: 0 }}>Harga masuk = harga saat high range ditembus. Target atau batas rugi yang kena lebih dulu menentukan hasil; bila keduanya kena di candle 5 menit yang sama, dihitung rugi. Bila tidak ada yang kena, keluar di batas waktu. Fee beli + jual sudah dikurangkan. Sinyal dari aturan lama tidak ikut dihitung.</p>
        <div className="row-btn"><button className="btn ghost sm" onClick={load}>Segarkan</button></div>
      </section>
    </div>
  );
}
