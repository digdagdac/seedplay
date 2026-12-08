// Seeded PRNG (mulberry32) keyed by a string. Used by policies and sweeps, never by games.
import { fnv1a } from './hash.js';

export function createRng(key) {
  let a = fnv1a(String(key)) || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(n) { return Math.floor(next() * n); },
    pick(list) { return list[Math.floor(next() * list.length)]; }
  };
}
