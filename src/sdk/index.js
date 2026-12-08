// Adapter authoring helpers (`seedplay/sdk`). Adapters do not need to import anything from
// SeedPlay; these helpers only make common patterns shorter and safer.
export { PROTOCOL, ProtocolError, normalizeSpec, strictDecisionErrors, MAX_ACTIONS_LIMIT, LABEL_MAX } from '../protocol/checks.js';
export { validate, applyDefaults } from '../protocol/validate.js';

/** Identity helper that documents intent and checks the method set early. */
export function defineAdapter(adapter) {
  for (const m of ['describe', 'reset', 'decision', 'step', 'observe']) {
    if (typeof adapter[m] !== 'function') throw new TypeError(`defineAdapter: missing ${m}()`);
  }
  return adapter;
}

/**
 * All multisets of size `k` over `items`, as count objects. e.g. slots(['a','b'], 2) →
 * [{a:2,b:0},{a:1,b:1},{a:0,b:2}]. 4 items × 4 slots = 35 combinations.
 */
export function multisets(items, k) {
  const out = [];
  const rec = (i, left, acc) => {
    if (i === items.length - 1) { out.push({ ...acc, [items[i]]: left }); return; }
    for (let n = left; n >= 0; n--) rec(i + 1, left - n, { ...acc, [items[i]]: n });
  };
  if (items.length) rec(0, k, {});
  return out;
}

/** Truncate a label to the protocol limit (80 chars). */
export const label = (s, max = 80) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

/** Deep-freeze a value (useful in adapter tests to catch accidental mutation). */
export function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}
