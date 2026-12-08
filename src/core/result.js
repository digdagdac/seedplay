// Result JSON: the stable on-disk format shared by `run`, `sweep`, `compare` and MCP.
import { summarize } from '../metrics/summary.js';
import { publicSpec } from './engine.js';

export const RESULT_FORMAT = 1;
export const SEEDPLAY_VERSION = '0.1.0-dev';

/** Build the result JSON from a batch. `extra` may add metrics (milestone 2). */
export function buildResult(batch, { label, extra } = {}) {
  const spec = publicSpec(batch.spec);
  return {
    seedplay: { version: SEEDPLAY_VERSION, format: RESULT_FORMAT, kind: 'run' },
    label: label || null,
    createdAt: new Date().toISOString(),
    game: { id: spec.id, name: spec.name || spec.id, version: spec.version, protocol: spec.protocol },
    params: batch.params,
    scenario: batch.scenario ?? null,
    policies: batch.policies,
    seeds: batch.seeds,
    timing: batch.timing,
    summary: summarize(batch.records, batch.policies),
    ...(extra || {}),
    episodes: batch.records.map(r => ({
      seed: r.seed, policy: r.policy, ok: r.ok, ...(r.ok ? {} : { error: r.error }),
      outcome: r.outcome, score: r.score, turns: r.turns, steps: r.steps, traceHash: r.traceHash
    }))
  };
}

export function isResult(x) {
  return !!(x && x.seedplay && x.seedplay.format === RESULT_FORMAT && x.game && Array.isArray(x.policies));
}
