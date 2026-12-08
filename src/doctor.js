// `seedplay doctor`: protocol conformance, action caps, immutability, termination, determinism.
import { publicSpec } from './core/engine.js';
import { projectParams } from './core/project.js';
import { runPool, expandSeeds } from './core/runner.js';
import { loadSpecIsolated, runIsolated, IsolationTimeout } from './core/isolated.js';
import { resolveParams } from './protocol/checks.js';

/**
 * @param {any} project loaded project
 * @param {{ seeds?: number, decisions?: number, immutabilitySteps?: number, params?: any, workers?: number, timeoutMs?: number }} [opts]
 */
export async function doctor(project, opts = {}) {
  const checks = [];
  const add = (id, ok, detail) => { checks.push({ id, ok, detail }); return ok; };
  const timeoutMs = opts.timeoutMs || project.limits.episodeTimeoutMs;
  // Adapter code never runs on this thread: load/describe and strict play run in an isolated worker
  // (terminated after `timeoutMs` without progress), determinism runs on the episode worker pool.
  let spec;
  try {
    spec = await loadSpecIsolated(project, { timeoutMs });
    add('load', true, `adapter loaded; game ${spec.id}@${spec.version}, maxActions ${spec.maxActions}`);
  } catch (e) {
    add('load', false, e.message);
    return { ok: false, checks, stats: {} };
  }
  let params;
  try {
    params = resolveParams(spec, projectParams(project, opts.params));
    add('params', true, 'default params satisfy paramsSchema');
  } catch (e) {
    add('params', false, e.message);
    return { ok: false, checks, stats: {} };
  }

  // 1. Strict random play: schema, caps, immutability, termination.
  let R, hung = null;
  try {
    R = await runIsolated(project, { op: 'doctor-play', params, decisions: opts.decisions ?? 10000, immutabilitySteps: opts.immutabilitySteps ?? 2000 }, { timeoutMs, what: 'strict play' });
  } catch (e) {
    if (!(e instanceof IsolationTimeout)) {
      add('protocol', false, `strict play failed: ${e.message}`);
      return { ok: false, game: spec.id, checks, stats: {} };
    }
    R = e.last || { proto: [], mutations: [], loops: [], maxByStage: {}, decisions: 0, episodes: 0, immChecked: 0, maxInTurn: 0, maxTurnSeen: 0, seed: null };
    hung = `${R.seed ? `seed ${R.seed}: ` : ''}episode made no progress for ${timeoutMs} ms (infinite loop in reset/decision/step/observe?); worker terminated`;
  }
  const { proto, mutations, loops, maxByStage, decisions, episodes, immChecked, maxInTurn, maxTurnSeen } = R;
  if (hung) loops.unshift(hung);
  add('protocol', proto.length === 0, proto.length ? proto : `${decisions} decisions in ${episodes} random episodes conform to Sim Protocol v0`);
  const capOk = Object.values(maxByStage).every(n => n <= spec.maxActions);
  add('action-cap', capOk, `max actions per stage: ${JSON.stringify(maxByStage)} (cap ${spec.maxActions})`);
  add('immutability', mutations.length === 0, mutations.length ? mutations : `${immChecked} steps: decision()/step() never mutated the input state`);
  add('termination', loops.length === 0, loops.length ? loops : `all ${episodes} episodes terminated; max decisions in one turn ${maxInTurn} (limit ${spec.maxDecisionsPerTurn})`);
  if (spec.maxTurns) add('max-turns', maxTurnSeen <= spec.maxTurns, `highest turn ${maxTurnSeen} (spec.maxTurns ${spec.maxTurns})`);

  // 2. Determinism: same seeds twice — one fresh worker in forward order, then fresh worker(s) in reverse order.
  const n = opts.seeds ?? 20;
  if (hung) {
    add('determinism', false, 'skipped: strict play hung (fix termination first)');
  } else {
    const { list } = expandSeeds({ prefix: 'det-', from: 1, count: n });
    const job = (seed, i) => ({ id: i, policy: 'random', seed, params, scenario: undefined, trace: false });
    const first = new Array(n), second = new Array(n);
    try {
      await runPool({ project, jobs: list.map(job), records: first, workers: 1, timeoutMs });
      await runPool({ project, jobs: [...list].reverse().map(job), records: second, workers: Math.max(1, Math.min(opts.workers ?? 2, n)), timeoutMs });
      const bySeed = new Map(second.map(r => [r.seed, r]));
      const mismatches = first.filter(r => !r.ok || !bySeed.get(r.seed)?.ok || bySeed.get(r.seed).traceHash !== r.traceHash).map(r => r.seed);
      const errs = [...first, ...second].filter(r => !r.ok).map(r => `${r.seed}: ${r.error}`);
      add('determinism', mismatches.length === 0, mismatches.length ? [`trace mismatch on ${mismatches.length}/${n} seeds: ${mismatches.slice(0, 10).join(', ')}`, ...errs.slice(0, 5)] : `${n} seeds × 2 runs (fresh worker forward, fresh worker(s) in reverse order): 0 trace mismatches`);
    } catch (e) {
      add('determinism', false, `could not run worker pass: ${e.message}`);
    }
  }

  return {
    ok: checks.every(c => c.ok),
    game: publicSpec(spec).id,
    checks,
    stats: { decisions, episodes, maxActionsByStage: maxByStage, maxDecisionsInTurn: maxInTurn, determinismSeeds: n }
  };
}

export function formatDoctor(rep) {
  const lines = [];
  for (const c of rep.checks) {
    lines.push(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id}`);
    for (const d of Array.isArray(c.detail) ? c.detail : [c.detail]) lines.push(`      ${d}`);
  }
  lines.push(rep.ok ? 'doctor: all checks passed' : 'doctor: FAILED');
  return lines.join('\n');
}
