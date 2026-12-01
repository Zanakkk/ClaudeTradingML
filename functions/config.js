// Pengaturan default. Bisa ditimpa tanpa deploy ulang dengan mengedit dokumen
// Firestore `config/settings` (field yang sama) lewat Firebase Console.
export const DEFAULTS = {
  symbols: ["SPY", "QQQ", "NVDA", "AAPL", "MSFT", "TSLA", "AMD", "AMZN", "META", "GOOGL"],
  capitalUsd: 100,        // modal
  riskPct: 1,             // risiko maksimal per trade (% modal)
  feePctPerSide: 0.3,     // Gotrade reguler 0.3%, Prestige 0.2% (cek di app) — berlaku beli DAN jual
  feePctPrestige: 0.2,    // tarif Prestige
  feePctIdx: 0.2,         // saham Indonesia (IDX): rata-rata fee beli ~0,15% + jual ~0,25% ⇒ ~0,2%/sisi (cek broker-mu)
  idrPerUsd: 16000,       // kurs perkiraan untuk saring likuiditas saham IDX (kurs live dipakai di aplikasi)
  minFeeUsd: 0.1,         // minimum fee per transaksi
  fixedFeeUsd: 0.02,      // biaya tetap kecil per transaksi (JFX, dll)
  slAtr: 1,               // stop loss = 1σ Bollinger (lebar pita / 4)
  tpAtr: 1.5,             // take profit = 1,5σ Bollinger
  minDollarVol: 300000,   // screener: abaikan saham dengan nilai transaksi harian rata-rata < $300 ribu
  maxPriceUsd: 10,        // screener: batas harga
  minRewardToFee: 3,      // sinyal dilewati kalau profit kotor TP < 3x total fee
  contactUrl: "https://claudetradingml.web.app",
};
