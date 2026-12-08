// Numeric helpers.
// Never spread input-sized arrays into Math.max/min: argument count is limited (stack overflow
// at ~10^5 values). These loop instead. `floor`/`ceil` behave like an extra Math.max/min argument.
export function maxOf(xs, floor = -Infinity) {
  let m = floor;
  for (const x of xs) if (x > m) m = x;
  return m;
}
export function minOf(xs, ceil = Infinity) {
  let m = ceil;
  for (const x of xs) if (x < m) m = x;
  return m;
}

export const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Linear-interpolated quantile of a numeric array (q in [0,1]). */
export function quantile(xs, q) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const round = (v, d = 4) => (v == null || !Number.isFinite(v) ? v : Math.round(v * 10 ** d) / 10 ** d);

/** Shannon entropy in bits of a count map/array. */
export function entropyBits(counts) {
  const vals = Array.isArray(counts) ? counts : Object.values(counts);
  const n = vals.reduce((a, b) => a + b, 0);
  if (!n) return 0;
  let h = 0;
  for (const c of vals) if (c > 0) { const p = c / n; h -= p * Math.log2(p); }
  return h;
}

export function countBy(xs, key = x => x) {
  const out = {};
  for (const x of xs) { const k = key(x); out[k] = (out[k] || 0) + 1; }
  return out;
}
