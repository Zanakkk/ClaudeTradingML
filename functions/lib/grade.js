// Batas bawah selang kepercayaan Wilson 90% untuk win rate (supaya sampel kecil tidak menipu).
export function wilsonLow(w, n, z = 1.645) {
  if (!n) return null;
  const p = w / n, d = 1 + (z * z) / n;
  return ((p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d) * 100;
}
