// Small deterministic helpers: string hashing, stable JSON, state fingerprints.
import { createHash } from 'node:crypto';

/** 32-bit FNV-1a hash of a string. */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** JSON.stringify with sorted object keys, so equal values give equal strings. */
export function stableStringify(value) {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

/** sha1 hex of stable JSON. Throws on cyclic values. */
export function fingerprint(value) {
  return createHash('sha1').update(stableStringify(value)).digest('hex');
}

/** Incremental hash used for episode traces. */
export function createTraceHasher() {
  const h = createHash('sha1');
  return {
    add(part) { h.update(typeof part === 'string' ? part : stableStringify(part)); h.update('\n'); },
    digest() { return h.digest('hex'); }
  };
}
