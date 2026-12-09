import { useEffect, useState, useCallback, useMemo } from "react";
import { getJSON, errText, fmt, pct } from "../lib/api.js";
import { Icon, Notice } from "./ui.jsx";
import { money, toDisp, fromDisp, px, sym, rate, chipsEnter, chipsProfit, sameAmt, cur as curNow } from "../lib/money.js";

// Saham Indonesia (IDX) populer & likuid — harga dalam rupiah
const IDX = ["BBCA.JK","BBRI.JK","BMRI.JK","BBNI.JK","TLKM.JK","ASII.JK","UNVR.JK","ICBP.JK","INDF.JK","KLBF.JK","ADRO.JK","PTBA.JK","ANTM.JK","MDKA.JK","GOTO.JK","BUKA.JK","ARTO.JK","BRIS.JK","CPIN.JK","SMGR.JK","INCO.JK","MEDC.JK","AKRA.JK","EXCL.JK","ISAT.JK","TOWR.JK","ACES.JK","MAPI.JK","PGAS.JK","ITMG.JK"];

const STATUS = [["all", "Semua"], ["buy", "Siap beli"], ["strong", "Layak (kuat)"]];
const PRICES = [[0, "Semua"], [1, "≤ 1"], [5, "≤ 5"], [10, "≤ 10"], [50, "≤ 50"]]; // dalam USD
const WINS = [[0, "Semua"], [50, "≥ 50%"], [55, "≥ 55%"], [60, "≥ 60%"]];
const SORTS = [["score", "Terbaik"], ["win", "Peluang menang"], ["usd", "Untung tertinggi"]];
const CALL = {
  BELI: { t: "BELI SEKARANG", s: "Semua syarat masuk terpenuhi" },
  LEMAH: { t: "SYARAT LOLOS, TAPI LEMAH", s: "Riwayat saham ini sendiri rugi. Jangan beli." },
  TUNGGU: { t: "TUNGGU", s: "Tren naik, tapi belum ada pemicu masuk" },
  HINDARI: { t: "JANGAN DULU", s: "Tren 1 jam belum naik" },
};
const ST = { ok: "✓", mid: "–", bad: "✗" };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const volFmt = (n) => { if (curNow() === "IDR") { const v = n * rate(); return v >= 1e9 ? `Rp ${(v / 1e9).toFixed(1)} M` : `Rp ${Math.round(v / 1e6)} jt`; } return n >= 1e6 ? `$${(n / 1e6).toFixed(1)}jt` : `$${Math.round(n / 1e3)}rb`; };

const usd2 = (n) => money(n);
const priceUsd = (r) => (r.cur === "IDR" ? r.price / rate() : r.price);
// Rencana beli: ukuran posisi dibatasi oleh modal/jumlah posisi DAN rugi maksimal yang kamu izinkan.
function plan(r, cfg, fee0) {
  const idr = r.cur === "IDR";
  const fee = idr ? { pct: r.feePct ?? 0.2, min: 0, fixed: 0 } : fee0;
  const side = (pos) => Math.max(fee.min, (pos * fee.pct) / 100) + fee.fixed;
  const slF = r.slPct / 100, tpF = r.tpPct / 100;
  const pos = Math.max(1, cfg.enter || 0);
  const f2 = side(pos) * 2;
  const maxLoss = pos * slF + f2;
  return {
    pos, shares: (idr ? pos * rate() : pos) / r.price, sl: r.price * (1 - slF), tp: r.price * (1 + tpF),
    maxLoss, net: pos * tpF - f2, fee: f2, be: (f2 / pos) * 100, over: maxLoss > cfg.risk,
    mcMed: r.mc ? (pos * r.mc.median) / 100 : null, mcBad: r.mc ? (pos * r.mc.p5) / 100 : null,
  };
}

function Card({ r, rank, onOpen, onRecord, cfg, fee }) {
  const pl = fee ? plan(r, cfg, fee) : null;
  const wr = r.bt.trades ? Math.round(r.bt.winShr * 100) : null;
  const call = CALL[r.call] || CALL.HINDARI;
  const ev = pl && r.bt.trades >= 8 ? (pl.pos * r.bt.avgNet) / 100 : null;
  return (
    <div className={`qcard ${r.call}`}>
      <div className="q-head" role="button" tabIndex={0} onClick={() => onOpen(r.symbol)} onKeyDown={(e) => e.key === "Enter" && onOpen(r.symbol)}>
        <span className="s-rank">{rank}</span>
        <div className="s-name"><b>{r.symbol}</b><small>{r.name}</small></div>
        <div className="s-price"><small>Harga sekarang</small><b>{px(r.cur, r.price)}</b><small className={r.chg5d >= 0 ? "up" : "down"}>{pct(r.chg5d, 1)} · 5 hari</small></div>
      </div>

      <div className={`q-call ${r.call}`}><b>{call.t}</b><span>{call.s}</span></div>

      <div className="q-stats">
        <div><small>Peluang menang</small><b>{wr == null ? "–" : `${wr}%`}</b><em>dari {r.bt.trades} trade lalu</em></div>
        <div><small>Keyakinan</small><b>{r.conf}</b><em>{r.strong ? "lolos standar kuat" : `${r.checks.filter((c) => c.ok).length}/${r.checks.length} syarat`}</em></div>
        <div><small>Rata² per trade</small><b className={ev == null ? "" : ev >= 0 ? "up" : "down"}>{ev == null ? "–" : `${ev >= 0 ? "+" : "−"}${money(ev)}`}</b><em>bersih, setelah fee</em></div>
      </div>

      {pl && (
        <>
          <div className="q-cap">{r.call === "BELI" ? "Rencana trade" : "Kalau nanti masuk di harga ini"} · modal {money(pl.pos)}{r.cur === "IDR" ? ` (${Math.floor(pl.shares / 100)} lot)` : ` (${pl.shares.toFixed(2)} lembar)`}</div>
          <div className="q-plan">
            <div><small>BELI di</small><b>{px(r.cur, r.price)}</b><em>harga sekarang</em></div>
            <div className="up"><small>JUAL UNTUNG di</small><b>{px(r.cur, pl.tp)}</b><em>+{money(pl.net)} bersih</em></div>
            <div className="down"><small>JUAL RUGI di</small><b>{px(r.cur, pl.sl)}</b><em>−{money(pl.maxLoss)}</em></div>
          </div>
          {r.holdH ? <p className="q-note">Biasanya tercapai dalam ±{r.holdH} jam. Untung/rugi sudah termasuk fee beli dan jual.</p> : null}
        </>
      )}

      <div className="q-mc">
        <b>Monte Carlo 1.000×</b>
        {r.mc ? (
          <p>Dari 1.000 simulasi 10 trade berikutnya, <b className={r.mc.pProfit >= 70 ? "up" : "down"}>{r.mc.pProfit}%</b> berakhir untung.
            {pl && pl.mcMed != null ? <> Hasil tengah <b className={pl.mcMed >= 0 ? "up" : "down"}>{pl.mcMed >= 0 ? "+" : "−"}{money(pl.mcMed)}</b>, skenario buruk (5% terburuk) <b className="down">{pl.mcBad >= 0 ? "+" : "−"}{money(pl.mcBad)}</b>.</> : null}</p>
        ) : (
          <p className="q-note" style={{ margin: 0 }}>Belum bisa dihitung: riwayat baru {r.bt.trades} trade (minimal 8).</p>
        )}
      </div>

      {r.worstDay < -15 && pl && <p className="s-warn">Pernah anjlok {Math.abs(r.worstDay).toFixed(0)}% dalam sehari: harga bisa melompat melewati batas rugi, jadi ruginya bisa lebih besar dari {money(pl.maxLoss)}.</p>}
      {pl && pl.over && <p className="s-warn">Rugi di batas ({money(pl.maxLoss)}) melebihi batas rugimu ({money(cfg.risk)}). Kecilkan nominal atau lewati.</p>}
      {pl && pl.net <= 0 && <p className="s-warn">Setelah fee, target tidak menyisakan untung. Lewati.</p>}

      <details className="q-det">
        <summary>Pembacaan indikator ({r.ind.filter((i) => i.st === "ok").length}/{r.ind.length} mendukung)</summary>
        <table className="q-ind">
          <tbody>
            {r.ind.map((i) => (
              <tr key={i.k} className={i.st}>
                <td>{i.name}</td><td className="mono">{i.val}</td><td>{i.tx}</td><td className="mk">{ST[i.st]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="s-grid">
          <div><small>Target / fee</small><b>{fmt(r.tpPct, 1)}% / {fmt(r.rtFeePct, 1)}%</b></div>
          <div><small>Gerak 1σ Bollinger</small><b>{fmt(r.atrPct, 1)}%</b></div>
          <div><small>Volume/hari</small><b>{volFmt(r.dollarVol)}</b></div>
          <div><small>Faktor untung</small><b>{r.bt.profitFactor == null ? "–" : fmt(Math.min(r.bt.profitFactor, 9.9), 2)}</b></div>
        </div>
        {r.hit?.h1 && <p className="q-note">Dari riwayat: dalam 1 jam harga menyentuh target {r.hit.h1.tp}% dan batas rugi {r.hit.h1.sl}%; dalam 1 hari {r.hit.d1.tp}% vs {r.hit.d1.sl}%.</p>}
        {!r.strong && <p className="q-note">Belum lolos standar kuat, kurang: {r.checks.filter((c) => !c.ok).map((c) => c.label).join("; ")}.</p>}
      </details>

      {pl && onRecord && (
        <button className="btn wide rec" onClick={() => onRecord({ symbol: r.symbol, name: r.name, price: r.entry?.price ?? r.price, cur: r.cur || "USD", feePct: r.cur === "IDR" ? r.feePct : fee?.pct, usd: cfg.enter, sl: r.entry?.sl ?? pl.sl, tp: r.entry?.tp ?? pl.tp, pred: { win: Math.round(r.bt.winShr * 100), mc: r.mc?.pProfit ?? null, score: r.score, strong: !!r.strong } })}>Sudah beli? Catat masuk {money(cfg.enter, 0)}</button>
      )}
    </div>
  );
}

export default function ScreenerView({ onOpen, onRecord, profile, feePct }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("score");
  const [maxPrice, setMaxPrice] = useState(0);
  const [minWin, setMinWin] = useState(0);
  const [cfg, setCfg] = useState(() => ({ enter: profile?.capital || 100, risk: profile?.risk || 5, ...load("calc", {}) }));
  const [minUsd, setMinUsd] = useState(0);
  const [custom, setCustom] = useState(() => load("screenList", null));
  const [edit, setEdit] = useState(false);
  const setC = (k, v) => setCfg((c) => { const n = { ...c, [k]: v }; localStorage.setItem("calc", JSON.stringify(n)); return n; });
  const [draft, setDraft] = useState("");

  const run = useCallback(async (force) => {
    setBusy(true);
    try {
      const url = custom?.length ? `/api/screener?symbols=${custom.join(",")}` : `/api/screener${force ? "?refresh=1" : ""}`;
      setData(await getJSON(url)); setError(null);
    } catch (e) { setError(e); }
    setBusy(false);
  }, [custom]);
  useEffect(() => { setData(null); run(false); }, [run]);

  const fee = useMemo(() => (data?.fee ? { ...data.fee, pct: feePct ?? data.fee.pct } : null), [data, feePct]);
  const list = useMemo(() => {
    if (!data) return [];
    const usdOf = (x) => (fee ? plan(x, cfg, fee)?.net ?? -1 : -1);
    let r = data.results;
    if (maxPrice) r = r.filter((x) => priceUsd(x) <= maxPrice);
    if (minUsd) r = r.filter((x) => usdOf(x) >= minUsd);
    if (minWin) r = r.filter((x) => x.bt.trades >= 1 && x.bt.winShr * 100 >= minWin);
    if (filter === "buy") r = r.filter((x) => x.call === "BELI");
    else if (filter === "strong") r = r.filter((x) => x.strong);
    const key = { score: (x) => x.score, win: (x) => x.bt.winShr, usd: usdOf }[sort];
    return [...r].sort((a, b) => key(b) - key(a));
  }, [data, fee, filter, sort, maxPrice, minWin, minUsd, cfg]);

  const saveList = () => {
    const syms = [...new Set(draft.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))].slice(0, 120);
    localStorage.setItem("screenList", JSON.stringify(syms.length ? syms : null));
    setCustom(syms.length ? syms : null); setEdit(false);
  };

  if (error && !data) return <Notice title="Screener belum bisa dimuat" text={errText(error, "daftar saham")} action="Coba lagi" onAction={() => run(false)} />;
  if (!data) return <div className="stack"><div className="skeleton tall" /><p className="disc">Menganalisis puluhan saham… biasanya 10–20 detik.</p></div>;

  const buyNow = data.results.filter((x) => x.call === "BELI").sort((a, b) => b.bt.winShr - a.bt.winShr);
  const strongN = data.results.filter((x) => x.strong).length;
  const age = Math.max(0, Math.round((Date.now() - data.generatedAt) / 60000));

  return (
    <div className="stack">
      <section className="card hero-s">
        <div className="eyebrow">Ringkasan · timeframe 1 jam</div>
        {buyNow.length ? (
          <>
            <h2>{buyNow.length} saham siap dibeli sekarang</h2>
            <div className="toprow">
              {buyNow.slice(0, 3).map((t) => <button key={t.symbol} onClick={() => onOpen(t.symbol)}><b>{t.symbol}</b><span>{Math.round(t.bt.winShr * 100)}% menang</span></button>)}
            </div>
          </>
        ) : (
          <>
            <h2>Belum ada sinyal beli sekarang</h2>
            <p className="disc" style={{ margin: 0 }}>Tidak ada saham yang memenuhi semua syarat masuk saat ini. Menunggu lebih baik daripada memaksa masuk.</p>
          </>
        )}
        <div className="s-meta">
          <span>{data.results.length} saham dianalisis · {strongN} lolos standar kuat · {age} mnt lalu{data.custom ? " · daftar saya" : ""}</span>
          <button className="btn ghost sm" onClick={() => run(true)} disabled={busy}><Icon name="refresh" />{busy ? "Memuat" : "Segarkan"}</button>
        </div>
      </section>

      <section className="card">
        <label className="enter">
          <span>Mau masuk berapa ({sym()}) per saham?</span>
          <input type="number" inputMode="decimal" min="1" value={cfg.enter ? toDisp(cfg.enter) : ""} onChange={(e) => setC("enter", fromDisp(+e.target.value))} />
        </label>
        <div className="chips" style={{ margin: "8px 0 10px" }}>
          {chipsEnter().map((c) => <button key={c.label} className={`chip ${sameAmt(cfg.enter, c.usd) ? "active" : ""}`} onClick={() => setC("enter", c.usd)}>{c.label}</button>)}
        </div>
        <label className="enter small">
          <span>Batas rugi yang masih kamu terima per trade ({sym()})</span>
          <input type="number" inputMode="decimal" min="0" value={cfg.risk ? toDisp(cfg.risk) : ""} onChange={(e) => setC("risk", fromDisp(+e.target.value))} />
        </label>
        <p className="disc" style={{ margin: "8px 0 0" }}>Semua kartu di bawah dihitung ulang dengan nominal ini: untung, rugi, fee, dan hasil Monte Carlo dalam {curNow() === "IDR" ? "rupiah" : "dolar"}. Filter “Untung target” juga memakainya.</p>
      </section>

      <section className="card filt">
        <h3>Saring &amp; urutkan</h3>
        <div className="chips"><span className="chip-label">Status</span>
          {STATUS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
        <div className="chips"><span className="chip-label">Harga saham</span>
          {PRICES.map(([k, l]) => <button key={k} className={`chip ${maxPrice === k ? "active" : ""}`} onClick={() => setMaxPrice(k)}>{k ? `≤ ${money(k, 0)}` : l}</button>)}
        </div>
        <div className="chips"><span className="chip-label">Untung bersih ({sym()})</span>
          {chipsProfit().map(([k, l]) => <button key={l} className={`chip ${Math.abs(minUsd - k) < 1e-9 ? "active" : ""}`} onClick={() => setMinUsd(k)}>{l}</button>)}
        </div>
        <div className="chips"><span className="chip-label">Peluang menang</span>
          {WINS.map(([k, l]) => <button key={k} className={`chip ${minWin === k ? "active" : ""}`} onClick={() => setMinWin(k)}>{l}</button>)}
        </div>
        <div className="seg">
          {SORTS.map(([k, l]) => <button key={k} className={sort === k ? "active" : ""} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <p className="q-note" style={{ margin: "8px 0 0" }}>Untung bersih = untung kalau kena target, sudah dikurangi fee beli dan jual. Dihitung dari nominal yang kamu isi di atas.</p>
      </section>

      {list.length ? <div className="cards">{list.map((r, i) => <Card key={r.symbol} r={r} rank={i + 1} onOpen={onOpen} onRecord={onRecord} cfg={cfg} fee={fee} />)}</div> : (
        <div className="empty"><b>Tidak ada saham untuk filter ini</b><p>Longgarkan filter (harga, untung, atau peluang menang).</p></div>
      )}

      {data.skipped?.length > 0 && <p className="disc">Tidak ada data: {data.skipped.join(", ")}.</p>}

      <section className="card">
        <h3>Aturan sinyal masuk (hanya indikator ini)</h3>
        <ul className="std">
          <li><b>Tren naik:</b> SMA 20 di atas SMA 50, SMA 50 naik, dan ADX (DMI) ≥ 18</li>
          <li><b>Koreksi:</b> RSI 14 sempat ≤ 45 lalu berbalik naik</li>
          <li><b>Pemicu:</b> Stoch RSI K menyilang naik di atas D dari zona bawah</li>
          <li><b>Ruang gerak:</b> Bandwidth Bollinger cukup lebar dan harga belum di atas pita atas</li>
          <li><b>Target &amp; batas rugi:</b> 1,5σ dan 1σ Bollinger (σ = lebar pita ÷ 4), maksimal ditahan 12 jam</li>
        </ul>
      </section>

      <section className="card">
        <h3>Standar “kuat” untuk trade</h3>
        <ul className="std">
          {(data.results[0]?.checks || []).map((c) => <li key={c.k}>{c.label}</li>)}
        </ul>
        <p className="disc" style={{ margin: "8px 0 0" }}>Semua harus lolos. Ini patokan kehati-hatian dari saya, bukan rumus pasti: lolos berarti riwayatnya bagus, bukan berarti pasti untung. Simulasi mengacak hasil trade historis saham itu sendiri, jadi kalau sampelnya sedikit hasilnya ikut rapuh.</p>
      </section>

      <section className="card">
        <h3>Daftar saya</h3>
        {edit ? (
          <>
            <textarea className="ta" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Contoh: SNAP, PLUG, NIO, SOFI (kosongkan untuk kembali ke daftar Gotrade)" />
            <div className="row-btn"><button className="btn" onClick={saveList}>Simpan &amp; analisis</button><button className="btn ghost" onClick={() => setEdit(false)}>Batal</button></div>
          </>
        ) : (
          <div className="row-btn">
            <button className="btn ghost" onClick={() => { setDraft((custom || []).join(", ")); setEdit(true); }}>{custom ? `Ubah daftar (${custom.length} ticker)` : "Pakai daftar sendiri"}</button>
            <button className="btn ghost" onClick={() => { localStorage.setItem("screenList", JSON.stringify(IDX)); setCustom(IDX); }}>Saham Indonesia</button>
            {custom && <button className="btn ghost" onClick={() => { localStorage.removeItem("screenList"); setCustom(null); }}>Kembali ke Gotrade</button>}
          </div>
        )}
      </section>

      <p className="disc">
        “Peluang menang historis” = persentase trade yang untung bersih (setelah fee) saat aturan 1 jam yang sama (tren SMA 20/50 + ADX, koreksi RSI, pemicu Stoch RSI, ruang gerak dari Bandwidth Bollinger; target dan batas rugi dari lebar pita Bollinger) diuji pada ±2 tahun riwayat saham itu, dikoreksi ke bawah bila sampelnya sedikit. Ini bukan jaminan: masa lalu tidak menjamin masa depan, hasil terbaik dari puluhan saham cenderung terlihat lebih bagus dari kenyataan, dan saham murah bisa gap turun, sulit dijual, atau reverse split. Gunakan SL, jangan pakai seluruh modal pada satu saham. Bukan nasihat keuangan.
      </p>
    </div>
  );
}
