"""Uji dua kandidat bulanan vs beli lalu tahan, dengan fee Gotrade untuk modal kecil.

Aturan ditetapkan SEBELUM melihat hasil dan tidak dicari-cari:
  SMA200   : akhir bulan, pegang ETF bila harga > rata-rata 200 hari, selain itu kas (bunga kas dianggap 0%)
  Momentum : akhir bulan, pegang satu ETF dengan hasil 12 bulan tertinggi; kas bila yang tertinggi pun negatif
Sinyal dari harga tutup akhir bulan, transaksi di harga tutup hari bursa berikutnya. Harga sudah termasuk dividen.
"""
import json, time, urllib.request
import bt, numpy as np, pandas as pd
from ml4t.diagnostic.evaluation.stats import deflated_sharpe_ratio

ETF = ["SPY", "QQQ", "IWM", "EFA", "EEM", "TLT", "GLD"]
START, MODAL = "2006-12-01", 100.0

def harga(s):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{s}?interval=1d&period1=1104537600&period2={int(time.time())}"
    r = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30))["chart"]["result"][0]
    i = pd.to_datetime(r["timestamp"], unit="s", utc=True).tz_convert("America/New_York").tz_localize(None).normalize()
    x = pd.Series(r["indicators"]["adjclose"][0]["adjclose"], i, name=s).dropna()
    return x[~x.index.duplicated()]

def fee(q, p):  # sama dengan functions/config.js: 0,3%/sisi, minimum $0,10, + $0,02
    return max(0.10, 0.003 * abs(q * p)) + 0.02 if q else 0.0

def sinyal(px):
    """nama → bobot target pada tanggal transaksi, hanya saat target berubah"""
    akhir = px.index[~px.index.to_period("M").duplicated(keep="last")][:-1]  # bulan berjalan belum selesai
    sma, mom = px.rolling(200).mean(), px / px.shift(252) - 1
    out = {}
    def simpan(nama, pilih):
        rows, dulu = {}, None
        for d in akhir:
            k = px.index.get_loc(d) + 1
            if px.index[k] < pd.Timestamp(START): continue
            t = pilih(d)
            if t != dulu: rows[px.index[k]] = {c: float(c == t) for c in px}
            dulu = t
        out[nama] = pd.DataFrame(rows).T
    for s in ("SPY", "QQQ"):
        simpan(f"Tahan {s}", lambda d, s=s: s)
        simpan(f"SMA200 {s}", lambda d, s=s: s if px.at[d, s] > sma.at[d, s] else None)
    simpan("Momentum", lambda d: mom.loc[d].idxmax() if mom.loc[d].max() > 0 else None)
    return out

def jalan(px, W):
    tests = [bt.Backtest(bt.Strategy(n, [bt.algos.RunOnDate(*w.index), bt.algos.WeighTarget(w), bt.algos.Rebalance()]),
                         px[px.index >= START], initial_capital=MODAL, commissions=fee, integer_positions=False, progress_bar=False) for n, w in W.items()]
    res = bt.run(*tests)
    return res.prices.iloc[1:], {n: res.backtests[n].strategy.fees.sum() for n in W}

def ukur(v):
    r = v.pct_change().dropna(); th = len(r) / 252
    return dict(cagr=(v.iloc[-1] / v.iloc[0]) ** (1 / th) - 1, turun=(v / v.cummax() - 1).min(), sharpe=r.mean() / r.std() * np.sqrt(252))

if __name__ == "__main__":
    px = pd.concat([harga(s) for s in ETF], axis=1).dropna()
    W = sinyal(px); V, biaya = jalan(px, W)
    tengah = V.index[len(V) // 2]
    print(f"{V.index[0].date()} s/d {V.index[-1].date()}, modal ${MODAL:.0f}, fee termasuk; paruh kedua mulai {tengah.date()}\n")
    print(f"{'':13}{'$100 jadi':>10}{'per tahun':>10}{'turun maks':>11}{'Sharpe':>8}{'transaksi':>10}{'fee $':>8}{'paruh 1':>9}{'paruh 2':>9}")
    for n in V:
        v, u = V[n], ukur(V[n]); a, b = ukur(v[:tengah]), ukur(v[tengah:])
        print(f"{n:13}{MODAL * v.iloc[-1] / v.iloc[0]:10.0f}{u['cagr']:10.1%}{u['turun']:11.1%}{u['sharpe']:8.2f}{len(W[n]):10d}{biaya[n]:8.1f}{a['cagr']:9.1%}{b['cagr']:9.1%}")
    print("\nPeluang benar-benar lebih baik dari menahan (Sharpe selisih harian > 0, ml4t-diagnostic):")
    R = V.pct_change().dropna()
    for n, b in (("SMA200 SPY", "Tahan SPY"), ("SMA200 QQQ", "Tahan QQQ"), ("Momentum", "Tahan SPY")):
        print(f"  {n:11} vs {b}: {deflated_sharpe_ratio((R[n] - R[b]).to_numpy()).probability:.0%}")
    # pemeriksaan silang: mesin bt vs hitungan pandas sederhana, tanpa fee
    P = px[px.index >= START]; D = P.pct_change()
    for n, w in W.items():
        pos = w.reindex(P.index).ffill().fillna(0).shift(1)
        kasar = (1 + (pos * D).sum(axis=1)).prod()
        nilai = V[n].iloc[-1] / V[n].iloc[0]
        assert nilai <= kasar * 1.001 and nilai > kasar * (1 - 0.0045) ** (2 * len(w) + 1), (n, nilai, kasar)
    print("\nPemeriksaan silang mesin backtest: cocok")
