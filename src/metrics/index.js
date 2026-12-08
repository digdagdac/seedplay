// The six v0.1 metrics (docs/design.md §5), computed from in-memory episode records.
//  1 progress   — per-turn p10/p50/p90 of every stat
//  2 endings    — ending shares per policy, unreached endings
//  3 failure    — failure rate, causes, turn of failure
//  4 diversity  — per-stage choice entropy and same-choice repeat rate; windowed entropy by turn
//  5 dominance  — score gap between policies/personas, per-seed win share
//  6 pacing     — decision change rate and stagnant-turn ratio by turn, new-event intervals
import { mean, quantile, round, entropyBits, countBy, maxOf, minOf } from './stats.js';

export const METRICS_VERSION = 1;

/** First choice of each stage per turn: Map(turn → Map(stage → actionId)). */
function choicesByTurn(rec) {
  const m = new Map();
  for (const [turn, stage, id] of rec.choices) {
    if (!m.has(turn)) m.set(turn, new Map());
    const t = m.get(turn);
    if (!t.has(stage)) t.set(stage, id);
  }
  return m;
}

function perTurn(lists, fn) {
  // lists: Map(turn → number[]) → [{turn, value, n}]
  return [...lists.entries()].sort((a, b) => a[0] - b[0]).map(([turn, xs]) => ({ turn, value: round(fn(xs)), n: xs.length }));
}
const pushTo = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
const halves = series => {
  if (!series.length) return { early: null, late: null };
  const turns = series.map(s => s.turn), mid = (minOf(turns) + maxOf(turns)) / 2;
  const avg = xs => round(mean(xs.map(s => s.value).filter(v => v != null)));
  return { early: avg(series.filter(s => s.turn <= mid)), late: avg(series.filter(s => s.turn > mid)) };
};

export function computeMetrics(records, spec, policies) {
  const statIds = spec.stats.map(s => s.id);
  const primary = spec.metrics.primary;
  const changeStages = spec.metrics.changeStages.length ? spec.metrics.changeStages : spec.stages.map(s => s.id);
  const W = spec.metrics.window || 4;
  const out = {
    version: METRICS_VERSION,
    config: { primary, score: spec.metrics.score, stagnantDelta: spec.metrics.stagnantDelta, changeStages, window: W },
    progress: {}, endings: {}, failure: {}, diversity: {}, dominance: null, pacing: {}
  };
  const allEndingIds = new Set();

  for (const p of policies) {
    const rs = records.filter(r => r.policy === p && r.ok);

    // 1. progress
    const prog = {};
    for (const k of statIds) {
      const byTurn = new Map();
      for (const r of rs) for (const ts of r.turnStats) if (Number.isFinite(ts.stats[k])) pushTo(byTurn, ts.turn, ts.stats[k]);
      prog[k] = [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([turn, xs]) => ({ turn, p10: round(quantile(xs, 0.1), 2), p50: round(quantile(xs, 0.5), 2), p90: round(quantile(xs, 0.9), 2), n: xs.length }));
    }
    out.progress[p] = prog;

    // 2. endings
    const ends = countBy(rs, r => r.outcome?.id ?? '(none)');
    for (const id of Object.keys(ends)) allEndingIds.add(id);
    out.endings[p] = { n: rs.length, counts: ends, shares: Object.fromEntries(Object.entries(ends).map(([k, v]) => [k, round(v / Math.max(1, rs.length))])) };

    // 3. failure
    const failed = rs.filter(r => r.outcome?.failed);
    out.failure[p] = {
      rate: rs.length ? round(failed.length / rs.length) : null,
      causes: countBy(failed, r => r.outcome.cause || r.outcome.id),
      turnHistogram: countBy(failed, r => r.turns),
      medianTurn: round(quantile(failed.map(r => r.turns), 0.5), 1)
    };

    // 4. diversity
    const stages = {};
    for (const st of spec.stages.map(s => s.id)) {
      const picks = [], offered = [];
      let repeats = 0, pairs = 0;
      for (const r of rs) {
        let prev = null;
        for (const [, stage, id, n] of r.choices) {
          if (stage !== st) continue;
          picks.push(id); offered.push(n);
          if (prev !== null) { pairs++; if (prev === id) repeats++; }
          prev = id;
        }
      }
      if (!picks.length) continue;
      const counts = countBy(picks);
      const h = entropyBits(counts);
      // Stages like "event" offer different action sets each time, so the ceiling is the larger of the
      // widest single decision and the number of distinct ids chosen.
      const maxH = Math.log2(Math.max(maxOf(offered, 2), Object.keys(counts).length));
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, c]) => ({ id, share: round(c / picks.length) }));
      stages[st] = { decisions: picks.length, distinct: Object.keys(counts).length, entropyBits: round(h, 3), entropyNorm: round(h / maxH), repeatRate: pairs ? round(repeats / pairs) : null, avgActions: round(mean(offered), 2), top };
    }
    // windowed within-episode entropy of each change stage, by turn (0 = same choice all window, 1 = all different)
    const windowed = {};
    for (const st of changeStages) {
      const byTurn = new Map();
      for (const r of rs) {
        const ct = choicesByTurn(r);
        const turns = [...ct.keys()].sort((a, b) => a - b);
        for (let i = W - 1; i < turns.length; i++) {
          const win = turns.slice(i - W + 1, i + 1).map(t => ct.get(t).get(st) ?? '(none)');
          pushTo(byTurn, turns[i], entropyBits(countBy(win)) / Math.log2(W));
        }
      }
      windowed[st] = perTurn(byTurn, mean);
    }
    out.diversity[p] = { stages, windowedEntropy: windowed };

    // 6. pacing
    const changeByTurn = new Map(), stagnantByTurn = new Map(), newEventsByTurn = new Map();
    const stageChange = Object.fromEntries(changeStages.map(s => [s, new Map()]));
    const gaps = [];
    for (const r of rs) {
      const ct = choicesByTurn(r);
      const turns = [...ct.keys()].sort((a, b) => a - b);
      for (let i = 1; i < turns.length; i++) {
        const a = ct.get(turns[i - 1]), b = ct.get(turns[i]);
        let any = 0;
        for (const s of changeStages) {
          const changed = (a.get(s) ?? '(none)') !== (b.get(s) ?? '(none)') ? 1 : 0;
          pushTo(stageChange[s], turns[i], changed);
          any = any || changed;
        }
        pushTo(changeByTurn, turns[i], any);
      }
      for (let i = 0; i < r.turnStats.length; i++) {
        const cur = r.turnStats[i].stats[primary];
        const prev = i === 0 ? null : r.turnStats[i - 1].stats[primary];
        if (prev == null || !Number.isFinite(cur)) continue;
        const rel = (cur - prev) / Math.max(1, Math.abs(prev));
        pushTo(stagnantByTurn, r.turnStats[i].turn, rel < spec.metrics.stagnantDelta ? 1 : 0);
      }
      const seen = new Set();
      const newTurns = [];
      const perT = new Map();
      for (const [turn, id] of r.events) {
        if (seen.has(id)) continue;
        seen.add(id);
        perT.set(turn, (perT.get(turn) || 0) + 1);
        if (newTurns.at(-1) !== turn) newTurns.push(turn);
      }
      for (const ts of r.turnStats) pushTo(newEventsByTurn, ts.turn, perT.get(ts.turn) || 0);
      for (let i = 1; i < newTurns.length; i++) gaps.push(newTurns[i] - newTurns[i - 1]);
    }
    const changeRate = perTurn(changeByTurn, mean);
    const stagnant = perTurn(stagnantByTurn, mean);
    const newEvents = perTurn(newEventsByTurn, mean);
    const all = m => mean([...m.values()].flat());
    out.pacing[p] = {
      changeRate: round(all(changeByTurn)),
      changeRateHalves: halves(changeRate),
      changeRateByTurn: changeRate,
      stageChangeRate: Object.fromEntries(changeStages.map(s => [s, round(all(stageChange[s]))])),
      stagnantRatio: round(all(stagnantByTurn)),
      stagnantHalves: halves(stagnant),
      stagnantByTurn: stagnant,
      newEventsByTurn: newEvents,
      newEventHalves: halves(newEvents),
      newEventGap: { mean: round(mean(gaps), 2), p90: round(quantile(gaps, 0.9), 1) },
      distinctEvents: round(mean(rs.map(r => new Set(r.events.map(e => e[1])).size)), 2)
    };
  }

  // 2b. unreached endings
  const declared = spec.endings.map(e => e.id);
  out.endingsMeta = {
    declared,
    unreached: declared.filter(id => !allEndingIds.has(id)),
    labels: Object.fromEntries(spec.endings.map(e => [e.id, e.label || e.id])),
    failureIds: spec.endings.filter(e => e.failure).map(e => e.id)
  };

  // 5. dominance (needs >= 1 policy; win share needs >= 2)
  const scoreOf = new Map();
  for (const r of records) if (r.ok && Number.isFinite(r.score)) scoreOf.set(`${r.policy}\u0000${r.seed}`, r);
  const seeds = [...new Set(records.map(r => r.seed))];
  const common = seeds.filter(s => policies.every(p => scoreOf.has(`${p}\u0000${s}`)));
  const wins = Object.fromEntries(policies.map(p => [p, 0]));
  for (const s of common) {
    const vals = policies.map(p => scoreOf.get(`${p}\u0000${s}`).score);
    const best = maxOf(vals);
    const winners = policies.filter((p, i) => vals[i] === best);
    for (const w of winners) wins[w] += 1 / winners.length;
  }
  const rows = policies.map(p => {
    const xs = records.filter(r => r.policy === p && r.ok && Number.isFinite(r.score)).map(r => r.score);
    return { policy: p, meanScore: round(mean(xs), 3), p50: round(quantile(xs, 0.5), 3), winShare: common.length ? round(wins[p] / common.length) : null, n: xs.length };
  }).sort((a, b) => (b.meanScore ?? -Infinity) - (a.meanScore ?? -Infinity));
  const [first, second] = rows;
  const gap = first && second && first.meanScore != null && second.meanScore != null ? first.meanScore - second.meanScore : null;
  out.dominance = {
    scoreKey: spec.metrics.score,
    ranking: rows,
    seedsCompared: common.length,
    top: first?.policy ?? null,
    gap: round(gap, 3),
    gapRel: gap != null ? round(gap / Math.max(1e-9, Math.abs(second.meanScore) || 1)) : null,
    dominant: !!(policies.length >= 2 && first && first.winShare != null && first.winShare >= 0.6),
    note: 'dominant = one policy has the best score on >= 60% of shared seeds'
  };
  return out;
}

/** Compact headline numbers per policy (for sweeps, MCP and the CLI). */
export function headline(result) {
  const m = result.metrics;
  return Object.fromEntries(result.policies.map(p => {
    const s = result.summary[p];
    const topEnd = Object.entries(s.endings).sort((a, b) => b[1] - a[1])[0];
    return [p, {
      scoreMean: s.score.mean, scoreP50: s.score.p50, failureRate: s.failureRate,
      topEnding: topEnd ? `${topEnd[0]} ${round(topEnd[1] / Math.max(1, s.ok), 3)}` : null,
      changeRate: m?.pacing[p]?.changeRate ?? null,
      changeRateLate: m?.pacing[p]?.changeRateHalves.late ?? null,
      stagnantRatio: m?.pacing[p]?.stagnantRatio ?? null,
      stagnantLate: m?.pacing[p]?.stagnantHalves.late ?? null,
      winShare: m?.dominance.ranking.find(r => r.policy === p)?.winShare ?? null,
      errors: s.errors
    }];
  }));
}
