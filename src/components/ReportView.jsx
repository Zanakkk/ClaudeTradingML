import { useEffect, useState, useCallback } from "react";
import { getJSON, errText, pct } from "../lib/api.js";
import { Notice, Spark } from "./ui.jsx";
import { money, moneyS, px } from "../lib/money.js";

const RES = { tp: ["Target kena", "up"], sl: ["Batas rugi kena", "down"], time: ["Waktu habis", ""] };
const CONF_ROWS = [["Tinggi", "Keyakinan Tinggi"], ["Sedang", "Keyakinan Sedang"], ["Rendah", "Keyakinan Rendah"], ["Belum cukup data", "Belum cukup data"]];
const when = (t) => new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const n0 = (x) => (x == null ? "–" : `${Math.round(x)}%`);
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m} menit lalu` : m < 1440 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };

export default function ReportView({ profile, onOpen }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => { setErr(null); getJSON("/api/report").then(setD).catch(setErr); }, []);
  useEffect(() => { load(); }, [load]);

  if (err && !d) return <Notice title="Rapor belum bisa dimuat" text={errText(err)} action="Coba lagi" onAction={load} />;
  if (!d) return <div className="skeleton tall" />;

  const sc = d.groups.screener, hi = sc.Tinggi, g = d.gate;
  const cap = profile?.capital || 100;
  const curve = d.curve.Tinggi.length > 2 ? d.curve.Tinggi : d.curve.all;
  const curveTotal = curve.at(-1) ?? 0;
  const none = d.total === 0;

  return (
    <div className="stack cols">
      <section className="card hero-s">
        <div className="eyebrow">Rapor sinyal · hasil nyata</div>
        <h2 className={g.pass ? "up" : ""}>{g.pass ? "Lolos syarat top up" : "Belum waktunya top up"}</h2>
        <p className="s-line">Dihitung dari sinyal <b>BELI SEKARANG</b> dengan keyakinan <b>Tinggi</b> yang dicatat otomatis, lalu dinilai dengan harga sesudahnya.</p>
        <div className="r-prog"><i style={{ width: `${Math.min(100, (hi.n / 30) * 100)}%` }} /></div>
        <ul className="r-checks">
          {g.checks.map((c) => (
            <li key={c.k} className={c.ok ? "ok" : ""}>
              <span className="r-mark">{c.ok ? "✓" : "✗"}</span>
              <span>{c.label}</span>
              <b>{c.now}</b>
            </li>
          ))}
        </ul>
        <p className="s-note">{none ? "Belum ada sinyal tercatat. Sistem mencatat otomatis saat jam bursa AS; hasil pertama muncul setelah sinyal pertama selesai (maks. 12 jam)." : hi.n < 30 ? "Sampel masih kecil. Jangan menyimpulkan sebelum 30 sinyal selesai." : "Ini hasil nyata, bukan backtest. Tetap mulai dengan modal kecil."}</p>
      </section>

      <section className="card">
        <h3>Menang atau kalah?</h3>
        <div className="r-tbl">
          <div className="r-tr h"><span>Kelompok</span><span>Selesai</span><span>Menang</span><span>Prediksi</span><span>Rata² bersih</span></div>
          {CONF_ROWS.map(([k, label]) => {
            const s = sc[k];
            return (
              <div className="r-tr" key={k}>
                <span>{label}</span>
                <span>{s.n}</span>
                <span className={s.n ? (s.winRate >= (s.predWin ?? 50) ? "up" : "down") : ""}>{s.n ? `${s.wins}/${s.n} · ${n0(s.winRate)}` : "–"}</span>
                <span>{n0(s.predWin)}</span>
                <span className={s.avgNet == null ? "" : s.avgNet >= 0 ? "up" : "down"}>{s.avgNet == null ? "–" : pct(s.avgNet, 2)}</span>
              </div>
            );
          })}
          {[["lemah", "Aturan lolos, saham rugi (LEMAH)"], ["pantau", "Dipantau (TUNGGU)"]].map(([k, label]) => { const s = d.groups[k].all; return (
            <div className={`r-tr${k === "lemah" ? " sep" : ""}`} key={k}>
              <span>{label}</span><span>{s.n}</span>
              <span>{s.n ? `${s.wins}/${s.n} · ${n0(s.winRate)}` : "–"}</span><span>{n0(s.predWin)}</span>
              <span className={s.avgNet == null ? "" : s.avgNet >= 0 ? "up" : "down"}>{s.avgNet == null ? "–" : pct(s.avgNet, 2)}</span>
            </div>); })}
          <div className="r-tr">
            <span>Tab Sinyal (15 mnt)</span>
            <span>{d.groups.sinyal.all.n}</span>
            <span>{d.groups.sinyal.all.n ? `${d.groups.sinyal.all.wins}/${d.groups.sinyal.all.n} · ${n0(d.groups.sinyal.all.winRate)}` : "–"}</span>
            <span>–</span>
            <span className={d.groups.sinyal.all.avgNet >= 0 ? "up" : "down"}>{d.groups.sinyal.all.n ? pct(d.groups.sinyal.all.avgNet, 2) : "–"}</span>
          </div>
        </div>
        <p className="s-note">Empat baris pertama = sinyal BELI SEKARANG (dasar syarat top up). Baris LEMAH dan Dipantau hanya pembanding: ikut dicatat supaya terbukti apakah filter “jangan beli” memang benar.</p>
        <p className="s-note">“Menang” = hasil bersih setelah fee positif. “Prediksi” = rata-rata peluang menang yang ditampilkan Screener saat sinyal muncul. Kalau Keyakinan Tinggi tidak lebih baik dari Sedang dan Rendah, filter keyakinannya belum berguna.</p>
        {hi.n >= 5 && <p className="s-line">Keyakinan Tinggi: batas bawah win rate (selang 90%) <b>{n0(hi.winLow)}</b>. Tembus {hi.byRes.tp} target, {hi.byRes.sl} batas rugi, {hi.byRes.time} waktu habis.</p>}
      </section>

      {curve.length > 2 && (
        <section className="card">
          <h3>Kurva hasil bersih</h3>
          <p className="s-line">Total <b className={curveTotal >= 0 ? "up" : "down"}>{pct(curveTotal, 1)}</b> dijumlah dari semua sinyal selesai{d.curve.Tinggi.length > 2 ? " (Keyakinan Tinggi)" : ""}.</p>
          <Spark data={curve} up={curveTotal >= 0} w={300} h={56} />
          <p className="s-note">Kalau tiap sinyal kamu beli dengan modal {money(cap)}: ≈ <b className={curveTotal >= 0 ? "up" : "down"}>{moneyS((curveTotal * cap) / 100)}</b> setelah fee.</p>
        </section>
      )}

      <section className="card">
        <h3>Sedang berjalan · {d.open.length}</h3>
        {!d.open.length && <p className="muted">Tidak ada. Sinyal baru dicatat saat Screener menampilkan BELI SEKARANG.</p>}
        {d.open.map((t) => (
          <div className="pos" key={t.id}>
            <div className="pos-h">
              <button className="linkb" onClick={() => onOpen(t.symbol)}><b>{t.symbol}</b></button>
              <span className="muted">{t.src === "sinyal" ? "Sinyal 15 mnt" : t.call === "BELI" ? t.conf : t.call === "LEMAH" ? "LEMAH" : "Dipantau"} · {ago(t.createdAt)}</span>
            </div>
            <div className="pos-m">
              <span>Masuk {px(t.cur, t.entry)}</span>
              <span className="down">SL {px(t.cur, t.sl)}</span>
              <span className="up">TP {px(t.cur, t.tp)}</span>
              <span>batas {t.maxBars} candle</span>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3>Riwayat · {d.recent.length}</h3>
        {!d.recent.length && <p className="muted">Belum ada sinyal yang selesai.</p>}
        {d.recent.map((t) => {
          const [label, cls] = RES[t.res] || ["", ""];
          return (
            <div className="pos" key={t.id}>
              <div className="pos-h">
                <button className="linkb" onClick={() => onOpen(t.symbol)}><b>{t.symbol}</b></button>
                <span className="muted">{when(t.createdAt)} · {t.src === "sinyal" ? "Sinyal 15 mnt" : t.call === "BELI" ? t.conf : t.call === "LEMAH" ? "LEMAH" : "Dipantau"}</span>
                <b className={t.netPct >= 0 ? "up" : "down"}>{pct(t.netPct, 2)}</b>
              </div>
              <div className="pos-m">
                <span className={cls}>{label}</span>
                <span>{px(t.cur, t.entry)} → {px(t.cur, t.exit)}</span>
                <span>{t.bars} candle</span>
              </div>
            </div>
          );
        })}
      </section>

      <section className="card">
        <h3>Cara menilainya</h3>
        <p className="s-note" style={{ marginTop: 0 }}>
          Semua sinyal BELI SEKARANG dicatat otomatis, tanpa dipilih-pilih, satu kali per saham (jeda 3 jam). Saham dengan aturan lolos tapi riwayat sendiri rugi (LEMAH) dan saham tren naik yang layak dipantau (TUNGGU) juga dicatat sebagai pembanding, jeda 12 jam. Harga masuk = harga saat sinyal. Candle sesudahnya diperiksa maksimal 12 candle (Screener 1 jam, Sinyal 15 menit): target atau batas rugi yang kena lebih dulu menentukan hasil. Bila keduanya kena di candle yang sama, dihitung rugi. Bila habis waktu, keluar di harga tutup candle ke-12. Fee beli + jual sudah dikurangkan. Saat harga loncat melewati target atau batas rugi (gap), dipakai harga loncatannya. Hanya saham AS yang dicatat; saham Indonesia belum.
        </p>
        <div className="row-btn"><button className="btn ghost sm" onClick={load}>Segarkan</button></div>
      </section>
    </div>
  );
}
