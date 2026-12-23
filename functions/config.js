// Pengaturan default. Bisa ditimpa tanpa deploy ulang dengan mengedit dokumen
// Firestore `config/settings` (field yang sama) lewat Firebase Console.
export const DEFAULTS = {
  symbols: ["SPY", "QQQ", "NVDA", "AAPL", "MSFT", "TSLA", "AMD", "AMZN", "META", "GOOGL"],
  capitalUsd: 100,        // modal
  riskPct: 1,             // risiko maksimal per trade (% modal)
  feePctPerSide: 0.3,     // Gotrade reguler 0.3%, Prestige 0.2% (cek di app) — berlaku beli DAN jual
  feePctPrestige: 0.2,    // tarif Prestige
  feePctIdx: 0.2,         // jurnal saham Indonesia: rata-rata fee per sisi
  minFeeUsd: 0.1,         // minimum fee per transaksi
  fixedFeeUsd: 0.02,      // biaya tetap kecil per transaksi (JFX, dll)
  // Opening Range Breakout, setting dari video: range 30 menit, stop 2x range, target 2,5x stop, keluar 14:30 New York.
  orb: { range: 30, stop: 2, target: 2.5, exit: 870, filter: "first" },
  contactUrl: "https://claudetradingml.web.app",
};
