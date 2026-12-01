import { compute, trendUpAt, triggerAt, RULES } from "./rules.js";

const feeSide = (usd, s) => Math.max(s.minFeeUsd, (usd * s.feePctPerSide) / 100) + s.fixedFeeUsd;

/**
 * Sinyal multi-timeframe + hitungan fee. Hanya indikator: SMA, Bollinger, RSI, Bandwidth, Stoch RSI, DMI.
 *  - 1 jam  : tren (harga > SMA50 naik, DMI +DI > −DI, ADX ≥ 18)
 *  - 15 men : timing (RSI koreksi lalu berbalik, Stoch RSI menyilang naik, Bandwidth cukup lebar)
 *  - Exit   : SL/TP berbasis 1σ Bollinger; sinyal dilewati kalau fee memakan terlalu banyak profit
 * Gotrade = long-only, jadi hanya BUY atau WAIT.
 */
export function computeSignal(h1, m15, s) {
  if (h1.close.length < 90 || m15.close.length < 90) return { action: "NO_DATA" };
  const a = compute(h1), b = compute(m15);
  const ia = h1.close.length - 1, ib = m15.close.length - 1;
  const trendUp = trendUpAt(a, ia);
  const price = m15.close[ib];
  const sigma = b.u[ib];
  const base = { price, trend: trendUp ? "UP" : "DOWN/SIDEWAYS", stochK: b.sk[ib], rsi: b.rsi[ib], adx: a.adx[ia], sigma };

  if (!(trendUp && triggerAt(b, ib, RULES.bwMin15m) && sigma > 0)) return { action: "WAIT", ...base };

  const slDist = sigma * s.slAtr;
  const tpDist = sigma * s.tpAtr;
  // ukuran posisi: risiko s.riskPct% modal di jarak SL, maksimal seluruh modal
  const positionUsd = Math.min(s.capitalUsd, (s.capitalUsd * s.riskPct) / 100 / (slDist / price));
  const fee = feeSide(positionUsd, s) * 2; // beli + jual
  const grossTp = (positionUsd * tpDist) / price;
  const netTp = grossTp - fee;
  const netSl = -((positionUsd * slDist) / price) - fee;
  const result = { ...base, sl: price - slDist, tp: price + tpDist, positionUsd, fee, netTp, netSl };
  if (grossTp < fee * s.minRewardToFee) return { action: "SKIP_FEE", ...result };
  return { action: "BUY", ...result };
}
