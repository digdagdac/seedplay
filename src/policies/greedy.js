// Greedy one-turn lookahead.
// For each candidate action at the current decision: step it, then roll out the rest of the
// current turn with each decision's defaultActionId (or its first action). The rollout stops at the
// first decision whose turn number is greater than the starting turn, i.e. the objective is evaluated
// on the state AFTER the turn has advanced (settlement included), or at a terminal state.
// At most `maxBranch` (default 16) candidates are evaluated per decision. When a decision offers more,
// candidates are picked by deterministic tag priority: an action's rank is the smallest index in
// `tagPriority` of any of its tags ("macro" is an implicit tag of macro actions); untagged or
// unlisted actions rank last; ties keep the adapter's order. The default action is always evaluated.

const FAIL_PENALTY = -1e12;

/** Deterministic candidate selection. Exported for tests. */
export function selectCandidates(decision, { maxBranch = 16, tagPriority = [], variant = 'all' } = {}) {
  let actions = decision.actions;
  if (variant === 'macro' && actions.some(a => a.macro)) actions = actions.filter(a => a.macro);
  const rankOf = a => {
    const tags = a.macro ? ['macro', ...(a.tags || [])] : (a.tags || []);
    let best = tagPriority.length;
    for (const t of tags) {
      const i = tagPriority.indexOf(t);
      if (i !== -1 && i < best) best = i;
    }
    return best;
  };
  const ranked = actions.map((a, i) => ({ a, i, r: rankOf(a) })).sort((x, y) => x.r - y.r || x.i - y.i).map(x => x.a);
  if (ranked.length <= maxBranch) return ranked;
  const picked = ranked.slice(0, maxBranch);
  const def = decision.defaultActionId;
  if (def !== undefined && !picked.some(a => a.id === def)) {
    const d = ranked.find(a => a.id === def);
    if (d) picked[picked.length - 1] = d;
  }
  return picked;
}

export function objectiveValue(objective, obs) {
  let v = 0;
  for (const [k, w] of Object.entries(objective)) v += w * (Number(obs.stats[k]) || 0);
  return v;
}

/**
 * @param {{ adapter: any, spec: any, objective?: Record<string, number>, maxBranch?: number, variant?: 'all'|'macro', name?: string, maxRolloutSteps?: number }} opts
 */
export function createGreedyPolicy(opts) {
  const { adapter, spec } = opts;
  const objective = opts.objective || spec.greedy.objective;
  const maxBranch = Math.min(opts.maxBranch || spec.greedy.maxBranch || 16, 64);
  const tagPriority = spec.greedy.tagPriority || [];
  const variant = opts.variant || 'all';
  const maxRolloutSteps = opts.maxRolloutSteps || spec.maxDecisionsPerTurn * 4;
  const stats = { decisions: 0, branches: 0, maxBranchUsed: 0, rolloutSteps: 0 };

  const evaluateTerminal = (state, outcome) => {
    const obs = adapter.observe(state);
    const base = objectiveValue(objective, obs);
    return outcome && outcome.failed ? FAIL_PENALTY + base : base;
  };

  function rollout(result, turn) {
    if (result.terminal) return evaluateTerminal(result.state, result.outcome);
    let state = result.state;
    for (let i = 0; i < maxRolloutSteps; i++) {
      const d = adapter.decision(state);
      if (!d) return evaluateTerminal(state, adapter.outcome ? adapter.outcome(state) : null);
      if (d.turn > turn) return objectiveValue(objective, adapter.observe(state));
      const id = d.defaultActionId ?? d.actions[0].id;
      const r = adapter.step(state, id);
      stats.rolloutSteps++;
      if (r.terminal) return evaluateTerminal(r.state, r.outcome);
      state = r.state;
    }
    return objectiveValue(objective, adapter.observe(state));
  }

  return {
    name: opts.name || (variant === 'macro' ? 'greedy:macro' : 'greedy'),
    stats,
    choose({ decision, state }) {
      const cands = selectCandidates(decision, { maxBranch, tagPriority, variant });
      stats.decisions++;
      stats.branches += cands.length;
      if (cands.length > stats.maxBranchUsed) stats.maxBranchUsed = cands.length;
      if (cands.length === 1) return cands[0].id;
      let best = cands[0].id, bestV = -Infinity;
      for (const a of cands) {
        const v = rollout(adapter.step(state, a.id), decision.turn);
        if (v > bestV) { bestV = v; best = a.id; }
      }
      return best;
    }
  };
}
