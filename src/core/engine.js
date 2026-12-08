// An engine = one loaded adapter + its normalized spec + policy instances.
// Created once per worker thread (episode pool, play sessions, isolated describe/doctor tasks).
// Only workers: 0 (in-process runs) creates one on the main thread; that mode has no hang protection.
import { loadAdapter } from './loader.js';
import { normalizeSpec, withStageCaps } from '../protocol/checks.js';
import { createPolicy } from '../policies/index.js';

/**
 * @param {{ adapterPath: string, adapterOptions?: any, policyDefs: Record<string, any> }} o
 */
export async function createEngine({ adapterPath, adapterOptions, policyDefs }) {
  const adapter = await loadAdapter(adapterPath, adapterOptions || {});
  const spec = withStageCaps(normalizeSpec(adapter.describe()));
  const cache = new Map();
  return {
    adapter,
    spec,
    policyDefs,
    async policy(name) {
      if (!cache.has(name)) {
        const def = policyDefs[name];
        if (!def) throw new Error(`unknown policy: ${name}`);
        cache.set(name, await createPolicy(def, { adapter, spec }));
      }
      return cache.get(name);
    }
  };
}

/** JSON-safe public view of a spec (drops internal fields). */
export function publicSpec(spec) {
  const { _stageCaps, ...rest } = spec;
  return rest;
}
