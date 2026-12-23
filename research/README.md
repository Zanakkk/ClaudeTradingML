# Riset

Tempat menguji strategi sebelum masuk aplikasi. Terpisah dari aplikasi: tidak ikut ter-deploy.

```bash
bash research/pasang.sh                                          # butuh git dan uv, sekitar 1,3 GB
uv run --project research python research/uji_bulanan.py         # SMA200 & momentum vs beli lalu tahan
```

| Alat | Di mana | Untuk apa |
|---|---|---|
| Awesome Quant | `vendor/awesome-quant/README.md` | Daftar pustaka. Yang dipasang: bt, quantstats, lightgbm |
| Machine Learning for Trading (MIT) | `vendor/machine-learning-for-trading` | Buku dalam bentuk kode. Yang dipasang: ml4t-diagnostic, ml4t-backtest |
| Fincept Terminal (AGPL-3.0) | `vendor/FinceptTerminal` (kode sumber) | Aplikasi desktop, dipasang sendiri di komputer |

`vendor/` tidak ikut disimpan di Git. Jangan menyalin kode Fincept ke aplikasi: lisensi AGPL mewajibkan kode turunannya dibuka.

**Mulai baca buku dari:** `01_process_is_edge`, `16_strategy_simulation` (backtest & overfit), `18_transaction_costs` (fee).
Untuk menjalankan semua notebook-nya, ikuti `docs/installation.md` di folder itu (sekitar 16 GB, Python 3.14).

**Fincept:** unduh pemasang dari <https://github.com/Fincept-Corporation/FinceptTerminal/releases/tag/v4.5.3> (Windows x64, macOS Apple Silicon, Linux). Jangan masukkan kunci broker.
