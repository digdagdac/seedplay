// Plays one episode (one seed, one policy) against an adapter, in-process.
import { quickDecisionError, ProtocolError } from '../protocol/checks.js';
import { createTraceHasher } from '../util/hash.js';
import { policyRng } from '../policies/index.js';

const clip = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n - 1) + '…' : s);

/**
 * @param {object} o
 * @param {any} o.adapter
 * @param {any} o.spec normalized spec
 * @param {string} o.seed
 * @param {any} o.params validated params
 * @param {any} [o.scenario]
 * @param {any} o.policy policy instance
 * @param {number} [o.maxSteps]
 * @param {boolean} [o.trace] keep the full per-decision trace
 */
export function runEpisode({ adapter, spec, seed, params, scenario, policy, maxSteps, trace = false }) {
  const t0 = performance.now();
  const rng = policyRng(seed, policy.name);
  const hasher = createTraceHasher();
  const rec = {
    seed, policy: policy.name, ok: true, outcome: null, score: null, steps: 0, decisions: 0, turns: 0,
    turnStats: [], choices: [], events: [], finalStats: null, traceHash: '', maxActions: 0, maxDecisionsInTurn: 0
  };
  const fullTrace = trace ? [] : null;
  const cap = Math.min(maxSteps || spec.maxStepsPerEpisode, spec.maxStepsPerEpisode);
  let state = adapter.reset(String(seed), params, scenario);
  let curTurn = null, inTurn = 0, outcome = null;

  const closeTurn = (turn) => {
    const obs = adapter.observe(state);
    rec.turnStats.push({ turn, stats: obs.stats });
    hasher.add(['obs', turn, obs]);
  };

  if (policy.stats) for (const k of Object.keys(policy.stats)) policy.stats[k] = 0;
  try {
    if (policy.startEpisode) policy.startEpisode({ adapter, spec, seed, rng, state });
    for (;;) {
      const d = adapter.decision(state);
      if (!d) {
        if (curTurn !== null) closeTurn(curTurn);
        outcome = (adapter.outcome && adapter.outcome(state)) || { id: 'end' };
        break;
      }
      const err = quickDecisionError(d, spec);
      if (err) throw new ProtocolError(err);
      if (curTurn === null || d.turn !== curTurn) {
        if (curTurn !== null && d.turn < curTurn) throw new ProtocolError(`turn went backwards: ${curTurn} -> ${d.turn}`);
        if (curTurn !== null) closeTurn(curTurn);
        curTurn = d.turn; inTurn = 0;
      }
      inTurn++;
      if (inTurn > spec.maxDecisionsPerTurn) throw new ProtocolError(`turn ${d.turn}: more than maxDecisionsPerTurn (${spec.maxDecisionsPerTurn}) decisions; possible decision loop at stage ${d.stage}`);
      if (inTurn > rec.maxDecisionsInTurn) rec.maxDecisionsInTurn = inTurn;
      if (d.actions.length > rec.maxActions) rec.maxActions = d.actions.length;
      if (rec.steps >= cap) throw new ProtocolError(`episode exceeded maxSteps (${cap})`);

      const actionId = policy.choose({ decision: d, state, adapter, spec, seed, rng, observe: () => adapter.observe(state) });
      const action = d.actions.find(a => a.id === actionId);
      if (!action) throw new Error(`policy ${policy.name} chose unknown action "${actionId}" at stage ${d.stage}`);
      const r = adapter.step(state, actionId);
      if (!r || typeof r !== 'object' || !('state' in r)) throw new ProtocolError(`step() must return { state, ... } (stage ${d.stage}, action ${actionId})`);
      rec.steps++; rec.decisions++;
      rec.choices.push([d.turn, d.stage, actionId, d.actions.length]);
      hasher.add(['d', d.turn, d.stage, d.actions.map(a => a.id).join(','), actionId]);
      const evs = Array.isArray(r.events) ? r.events : [];
      for (const e of evs) if (e && e.id) rec.events.push([d.turn, String(e.id)]);
      if (fullTrace) fullTrace.push({ turn: d.turn, stage: d.stage, actionId, label: clip(action.label, 80), nActions: d.actions.length, events: evs.map(e => String(e.id)).slice(0, 8) });
      state = r.state;
      if (r.terminal) {
        closeTurn(curTurn);
        outcome = r.outcome || (adapter.outcome && adapter.outcome(state)) || { id: 'end' };
        break;
      }
    }
  } catch (e) {
    rec.ok = false;
    rec.error = `${e.name === 'ProtocolError' ? 'protocol: ' : ''}${e.message}`;
  }

  rec.turns = curTurn ?? 0;
  try {
    rec.finalStats = adapter.observe(state).stats;
  } catch { rec.finalStats = rec.turnStats.at(-1)?.stats ?? null; }
  if (outcome) {
    rec.outcome = { id: String(outcome.id), failed: !!outcome.failed, ...(outcome.cause ? { cause: String(outcome.cause) } : {}), ...(Number.isFinite(outcome.score) ? { score: outcome.score } : {}) };
    hasher.add(['end', rec.outcome]);
  }
  const sk = spec.metrics.score;
  rec.score = sk === 'outcome.score' ? (rec.outcome?.score ?? null) : (rec.finalStats ? rec.finalStats[sk] ?? null : null);
  rec.traceHash = hasher.digest();
  if (policy.stats) rec.policyStats = { ...policy.stats };
  if (fullTrace) rec.trace = fullTrace;
  rec.ms = Math.round(performance.now() - t0);
  return rec;
}
