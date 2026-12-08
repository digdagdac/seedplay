// doctor's strict random play (protocol, action caps, immutability, termination). Runs inside an
// isolated worker (src/core/isolated-worker.js); `beat` is called at the start of every episode with
// the partial result so far, which the parent keeps if the episode then hangs.
import { strictDecisionErrors, stepResultErrors, observationErrors, outcomeErrors } from './protocol/checks.js';
import { createRandomPolicy, policyRng } from './policies/index.js';
import { fingerprint } from './util/hash.js';

export function strictPlay({ adapter, spec, params, decisions: targetDecisions = 10000, immutabilitySteps = 2000, beat = () => {} }) {
  const R = { proto: [], mutations: [], loops: [], maxByStage: {}, decisions: 0, episodes: 0, immChecked: 0, maxInTurn: 0, maxTurnSeen: 0, seed: null };
  const policy = createRandomPolicy('doctor-random');
  const note = (list, msg) => { if (list.length < 10 && !list.includes(msg)) list.push(msg); };

  while (R.decisions < targetDecisions && R.episodes < 100000) {
    const seed = `doctor-${R.episodes + 1}`;
    R.episodes++;
    R.seed = seed;
    beat(R);
    const rng = policyRng(seed, policy.name);
    let state = adapter.reset(seed, params, undefined);
    let turn = null, inTurn = 0, steps = 0;
    for (;;) {
      const checkImm = R.immChecked < immutabilitySteps;
      let before;
      if (checkImm) { try { before = fingerprint(state); } catch (e) { note(R.proto, `state is not JSON-serializable: ${e.message}`); } }
      const d = adapter.decision(state);
      if (checkImm && before && fingerprint(state) !== before) note(R.mutations, `decision() mutated its input state (stage ${d?.stage})`);
      if (!d) {
        if (adapter.outcome) { const o = adapter.outcome(state); if (o) for (const e of outcomeErrors(o)) note(R.proto, `outcome ${e}`); }
        break;
      }
      R.decisions++;
      for (const e of strictDecisionErrors(d, spec)) note(R.proto, e);
      if (!Array.isArray(d.actions)) break;
      R.maxByStage[d.stage] = Math.max(R.maxByStage[d.stage] || 0, d.actions.length);
      if (turn === null || d.turn !== turn) {
        if (turn !== null && d.turn < turn) note(R.proto, `turn went backwards ${turn} -> ${d.turn}`);
        for (const e of observationErrors(adapter.observe(state))) note(R.proto, `observe ${e}`);
        turn = d.turn; inTurn = 0;
      }
      if (d.turn > R.maxTurnSeen) R.maxTurnSeen = d.turn;
      inTurn++;
      if (inTurn > R.maxInTurn) R.maxInTurn = inTurn;
      if (inTurn > spec.maxDecisionsPerTurn) { note(R.loops, `seed ${seed}: turn ${d.turn} exceeded ${spec.maxDecisionsPerTurn} decisions (stage ${d.stage}) — decision loop?`); break; }
      if (++steps > spec.maxStepsPerEpisode) { note(R.loops, `seed ${seed}: exceeded maxStepsPerEpisode ${spec.maxStepsPerEpisode}`); break; }
      const id = policy.choose({ decision: d, rng });
      let r;
      try { r = adapter.step(state, id); } catch (e) { note(R.proto, `step(${d.stage}, ${id}) threw: ${e.message}`); break; }
      if (checkImm && before) { R.immChecked++; if (fingerprint(state) !== before) note(R.mutations, `step() mutated its input state (stage ${d.stage}, action ${id})`); }
      const { state: _s, ...shape } = r || {};
      for (const e of stepResultErrors({ state: null, ...shape })) note(R.proto, `step result ${e}`);
      if (!r || r.terminal) { if (r?.outcome) for (const e of outcomeErrors(r.outcome)) note(R.proto, `outcome ${e}`); break; }
      state = r.state;
    }
  }
  return R;
}
