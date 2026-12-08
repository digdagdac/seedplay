// Per-policy summary used by `run` output and the result JSON.
import { mean, quantile, round, countBy, maxOf } from './stats.js';

export function summarize(records, policies) {
  const out = {};
  for (const p of policies) {
    const rs = records.filter(r => r.policy === p);
    const ok = rs.filter(r => r.ok);
    const scores = ok.map(r => r.score).filter(Number.isFinite);
    const failed = ok.filter(r => r.outcome?.failed);
    const greedy = ok.filter(r => r.policyStats && r.policyStats.decisions);
    out[p] = {
      episodes: rs.length,
      ok: ok.length,
      errors: rs.length - ok.length,
      errorSamples: [...new Set(rs.filter(r => !r.ok).map(r => r.error))].slice(0, 5),
      endings: countBy(ok, r => r.outcome?.id ?? '(none)'),
      failureRate: ok.length ? round(failed.length / ok.length) : null,
      failures: countBy(failed, r => r.outcome.cause || r.outcome.id),
      score: { mean: round(mean(scores)), p10: round(quantile(scores, 0.1)), p50: round(quantile(scores, 0.5)), p90: round(quantile(scores, 0.9)) },
      turns: round(mean(ok.map(r => r.turns)), 2),
      steps: round(mean(ok.map(r => r.steps)), 2),
      maxActionsSeen: maxOf(rs.map(r => r.maxActions || 0), 0),
      maxDecisionsInTurn: maxOf(rs.map(r => r.maxDecisionsInTurn || 0), 0),
      ...(greedy.length ? { greedy: {
        maxBranchUsed: maxOf(greedy.map(r => r.policyStats.maxBranchUsed)),
        avgBranch: round(greedy.reduce((a, r) => a + r.policyStats.branches, 0) / greedy.reduce((a, r) => a + r.policyStats.decisions, 0), 2),
        rolloutStepsPerEpisode: round(mean(greedy.map(r => r.policyStats.rolloutSteps)), 1)
      } } : {}),
      msPerEpisode: round(mean(rs.map(r => r.ms || 0)), 2)
    };
  }
  return out;
}
