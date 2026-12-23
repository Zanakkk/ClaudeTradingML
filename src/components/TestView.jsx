import { useEffect, useState, useCallback } from "react";
import { getJSON, errText, pct } from "../lib/api.js";
import { Notice } from "./ui.jsx";
import { hhmm } from "./SignalsView.jsx";

const FILTER = { first: "high ditembus lebih dulu", long: "beli walau low tembus dulu", with: "searah sesi kemarin", against: "melawan sesi kemarin" };
const nf = (n) => n.toLocaleString("id-ID");
const tone = (x) => (x == null ? "" : x >= 0 ? "up" : "down");
const describe = (p) => `Range ${p.range} menit · stop ${p.stop}× · target ${p.target}× · keluar ${hhmm(p.exit)} NY · ${FILTER[p.filter]}`;

function Curve({ data, split }) {
  const W = 320, H = 130, lo = Math.min(0, ...data), hi = Math.max(0, ...data);
  const x = (i) => (i / (data.length - 1)) * W, y = (v) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (H - 12);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="fan" role="img" aria-label="Hasil kumulatif setting terbaik, sebelum dan sesudah data dibuka">
      <rect x={x(split)} y="0" width={W - x(split)} height={H} fill="rgba(242,184,75,.10)" />
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#2A4A58" strokeDasharray="3 4" />
      <line x1={x(split)} x2={x(split)} y1="0" y2={H} stroke="#F2B84B" />
      <polyline points={data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="#E9F1EE" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

const Stats = ({ s }) => (
  <div className="stats">
    <div><small>Trade</small><b className="mono">{nf(s.n)}</b></div>
    <div><small>Menang</small><b className="mono">{s.winRate == null ? "–" : `${s.winRate.toFixed(0)}%`}</b></div>
    <div><small>Rata² bersih</small><b className={`mono ${tone(s.avg)}`}>{pct(s.avg)}</b></div>
  </div>
);

export default function TestView() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => { setErr(null); getJSON("/api/validation").then(setD).catch(setErr); }, []);
  useEffect(() => { load(); }, [load]);

  if (err) return <Notice title="Hasil uji belum bisa dimuat" text={errText(err)} action="Coba lagi" onAction={load} />;
  if (!d) return <div className="skeleton tall" />;
  if (d.error) return <Notice title="Data riwayat belum cukup" text="Butuh minimal 200 hari bursa untuk menjalankan uji ini." />;
  const b = d.best, ok = d.checks.filter((c) => c.ok).length;

  return (
    <div className="stack cols">
      <section className="card hero-s">
        <div className="eyebrow">Uji strategi · {nf(d.tested)} versi</div>
        <h2 className={d.pass ? "up" : "down"}>{d.pass ? "Lolos semua uji" : `Gagal ${d.checks.length - ok} dari ${d.checks.length} uji`}</h2>
        <p className="s-line">{d.pass ? "Tetap mulai kecil dan cocokkan dengan Rapor." : "Jangan pakai uang sungguhan dulu."}</p>
        <ul className="r-checks">
          {d.checks.map((c) => <li key={c.k} className={c.ok ? "ok" : ""}><span className="r-mark">{c.ok ? "✓" : "✗"}</span><span>{c.label}</span><b>{c.now}</b></li>)}
        </ul>
      </section>

      <section className="card">
        <h3>Setting dari video, candle 5 menit</h3>
        <p className="s-line">{describe(d.exact.setting)}</p>
        <Stats s={d.exact} />
        <p className="s-note">{d.exact.days} hari bursa terakhir di {d.symbols} saham. Sebelum fee, rata-ratanya {pct(d.exact.gross)} per trade; fee beli + jual {d.feePct.toFixed(2)}%.</p>
      </section>

      <section className="card">
        <h3>Setting video selama 2 tahun</h3>
        <Stats s={d.video.all} />
        <p className="s-note">Yahoo hanya memberi candle 1 jam untuk 2 tahun, jadi range-nya {d.video.setting.range} menit, bukan {d.exact.setting.range}. Aturan lainnya sama.</p>
      </section>

      <section className="card">
        <h3>Terbaik dari {nf(d.tested)} versi</h3>
        <p className="s-line">{describe(b)}</p>
        <Curve data={d.curve} split={d.splitAt} />
        <p className="s-line">Saat dicari: <b className={tone(b.train)}>{pct(b.train, 1)}</b>. Di data terkunci: <b className={tone(b.locked)}>{pct(b.locked, 1)}</b>, dan {nf(b.beatenBy)} versi lain lebih baik.</p>
        <p className="s-note">Bagian kuning = data yang dikunci sejak {d.split}. Persen = jumlah hasil bersih harian, rata-rata {d.symbols} saham. Pencarian memakai {d.from} sampai sebelum tanggal itu.</p>
      </section>

      <section className="card">
        <h3>Arti tiap uji</h3>
        <p className="s-note"><b>Overfit.</b> Data pencarian dipotong 16 blok. Pilih yang terbaik di 8 blok, nilai di 8 lainnya, ulangi {nf(d.pbo.splits)} cara. Angkanya = seberapa sering juara jatuh ke separuh terbawah.</p>
        <p className="s-note"><b>Keberuntungan.</b> Keunggulan tiap versi dibuang, lalu hari-harinya diacak {nf(d.reality.iters)} kali. Juara dari keberuntungan saja biasanya mendapat {pct(d.reality.typical, 1)}.</p>
        <p className="s-note"><b>Sharpe.</b> Makin banyak versi dicoba, makin tinggi Sharpe yang muncul karena kebetulan. Setelah {nf(d.sharpe.tries)} percobaan batasnya {d.sharpe.luck.toFixed(1)}.</p>
        <p className="s-note">Uji diulang otomatis setiap bursa tutup. Terakhir {new Date(d.generatedAt).toLocaleString("id-ID")}.</p>
      </section>
    </div>
  );
}
