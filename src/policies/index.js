// Policy factory. A policy chooses one action id per decision.
// Interface: { name, choose(ctx) -> actionId, startEpisode?(ctx), stats? }
// ctx = { decision, state, adapter, spec, seed, rng, params, observe() }
import { createGreedyPolicy } from './greedy.js';
import { loadModule } from '../core/loader.js';
import { createRng } from '../util/rng.js';

export function createRandomPolicy(name = 'random') {
  return {
    name,
    choose({ decision, rng }) { return decision.actions[rng.int(decision.actions.length)].id; }
  };
}

/**
 * Scripted policy module. Exports one of:
 *   - `choose(ctx)` (named or default function)
 *   - `createPolicy(params) -> { choose(ctx), startEpisode?(ctx) }`
 * `ctx.params` holds the persona params from config.
 */
export async function createScriptedPolicy(def) {
  const mod = await loadModule(def.modulePath);
  const m = mod && mod.default && !mod.choose && !mod.createPolicy ? mod.default : mod;
  let impl;
  if (m && typeof m.createPolicy === 'function') impl = m.createPolicy(def.params || {});
  else if (m && typeof m.choose === 'function') impl = m;
  else if (typeof m === 'function') impl = { choose: m };
  if (!impl || typeof impl.choose !== 'function') throw new Error(`policy ${def.name}: module must export choose(ctx) or createPolicy(params)`);
  return {
    name: def.name,
    choose: ctx => impl.choose({ ...ctx, params: def.params || {} }),
    startEpisode: impl.startEpisode ? ctx => impl.startEpisode({ ...ctx, params: def.params || {} }) : undefined
  };
}

export async function createPolicy(def, { adapter, spec }) {
  if (def.type === 'random') return createRandomPolicy(def.name);
  if (def.type === 'greedy') return createGreedyPolicy({ adapter, spec, name: def.name, objective: def.objective, maxBranch: def.maxBranch, variant: def.variant });
  if (def.type === 'scripted') return createScriptedPolicy(def);
  throw new Error(`unknown policy type: ${def.type}`);
}

/** Per-episode RNG for a policy: depends on seed and policy name only. */
export const policyRng = (seed, policyName) => createRng(`${seed}\u0000policy\u0000${policyName}`);
