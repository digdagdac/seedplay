// Six metrics, reports, compare and sweep.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/core/project.js';
import { runBatch } from '../src/core/runner.js';
import { buildResult } from '../src/core/result.js';
import { computeMetrics } from '../src/metrics/index.js';
import { renderResultHtml } from '../src/report/html.js';
import { resultMarkdown } from '../src/report/markdown.js';
import { compareResults, renderCompareHtml, compareMarkdown } from '../src/report/compare.js';
import { gridPoints, samplePoints, sweep } from '../src/sweep.js';
import { normalizeSpec } from '../src/protocol/checks.js';
import { summarize } from '../src/metrics/summary.js';
import { maxOf, minOf } from '../src/metrics/stats.js';
import { lineChart, barChart } from '../src/report/svg.js';
import { toyDir } from './helpers.js';

const project = loadProject(toyDir);
async function result(opts) {
  const batch = await runBatch(project, { workers: 0, seeds: { count: 40 }, ...opts });
  return buildResult(batch, { extra: { metrics: computeMetrics(batch.records, batch.spec, batch.policies) } });
}

test('metric validity: a planted dominant strategy is ranked first and flagged', async () => {
  const rigged = await result({ policies: ['steady', 'skewer-spam', 'random'], params: { exploit: true } });
  assert.equal(rigged.metrics.dominance.top, 'skewer-spam');
  assert.equal(rigged.metrics.dominance.dominant, true);
  const fair = await result({ policies: ['steady', 'skewer-spam', 'random'] });
  assert.equal(fair.metrics.dominance.top, 'steady');
});

test('all six metric families are present and bounded', async () => {
  const r = await result({ policies: ['random', 'steady', 'skewer-spam'] });
  const m = r.metrics;
  for (const k of ['progress', 'endings', 'failure', 'diversity', 'dominance', 'pacing']) assert.ok(m[k], k);
  for (const p of r.policies) {
    for (const st of Object.values(m.diversity[p].stages)) {
      assert.ok(st.entropyNorm >= 0 && st.entropyNorm <= 1, `entropy ${st.entropyNorm}`);
    }
    for (const row of m.pacing[p].changeRateByTurn) assert.ok(row.value >= 0 && row.value <= 1);
    assert.equal(m.progress[p].rep[0].turn, 1);
    assert.ok(m.progress[p].rep.every(x => x.p10 <= x.p50 && x.p50 <= x.p90));
  }
  // skewer-spam always picks the same dish: menu entropy 0, repeat rate 1.
  assert.equal(m.diversity['skewer-spam'].stages.menu.entropyNorm, 0);
  assert.equal(m.diversity['skewer-spam'].stages.menu.repeatRate, 1);
  // steady rotates dishes: every turn's menu differs from the previous one.
  assert.equal(m.pacing.steady.stageChangeRate.menu, 1);
  assert.ok(m.failure.random.rate > 0);
  assert.deepEqual(m.endingsMeta.unreached.filter(id => !['legend', 'famous'].includes(id)), m.endingsMeta.unreached);
});

test('pacing: decision change, stagnant turns and new events on synthetic records', () => {
  const spec = normalizeSpec({ protocol: 'seedplay/v0', id: 'x', version: '1', stages: [{ id: 'plan', perTurn: true }], stats: [{ id: 'v', primary: true }], metrics: { window: 2, stagnantDelta: 0.05 } });
  const rec = {
    seed: 's', policy: 'p', ok: true, score: 3, outcome: { id: 'end' }, turns: 4,
    choices: [[1, 'plan', 'a', 2], [2, 'plan', 'a', 2], [3, 'plan', 'b', 2], [4, 'plan', 'b', 2]],
    turnStats: [{ turn: 1, stats: { v: 100 } }, { turn: 2, stats: { v: 101 } }, { turn: 3, stats: { v: 200 } }, { turn: 4, stats: { v: 200 } }],
    events: [[1, 'e1'], [1, 'e1'], [3, 'e2'], [4, 'e1']]
  };
  const m = computeMetrics([rec], spec, ['p']);
  assert.deepEqual(m.pacing.p.changeRateByTurn.map(r => r.value), [0, 1, 0]);
  assert.deepEqual(m.pacing.p.stagnantByTurn.map(r => r.value), [1, 0, 1]);
  assert.deepEqual(m.pacing.p.newEventsByTurn.map(r => r.value), [1, 0, 1, 0]);
  assert.equal(m.pacing.p.newEventGap.mean, 2);
  assert.deepEqual(m.diversity.p.windowedEntropy.plan.map(r => r.value), [0, 1, 0]);
  assert.equal(m.diversity.p.stages.plan.repeatRate, 0.6667); // a,a,b,b: 2 repeats in 3 pairs
});

test('HTML report is a single file with no external requests; markdown summary renders', async () => {
  const r = await result({ policies: ['random', 'steady'] });
  const html = renderResultHtml(r);
  assert.match(html, /^<!doctype html>/);
  assert.doesNotMatch(html, /(src|href)=["']?(https?:)?\/\//i);
  assert.doesNotMatch(html, /@import|url\(/i);
  assert.match(html, /<svg viewBox/);
  assert.match(html, /prefers-color-scheme:dark/);
  assert.match(resultMarkdown(r), /\| steady \|/);
});

test('compare warns when seed ranges or policies differ and reports deltas', async () => {
  const a = await result({ policies: ['steady', 'random'] });
  const b = await result({ policies: ['steady'], params: { dishFatigue: 0.3 }, seeds: { count: 30 } });
  const c = compareResults(a, b);
  assert.ok(c.warnings.some(w => /seed ranges differ/.test(w)));
  assert.ok(c.warnings.some(w => /policy sets differ/.test(w)));
  assert.deepEqual(c.policies, ['steady']);
  assert.deepEqual(c.paramDiff.dishFatigue, { before: 0.15, after: 0.3 });
  assert.ok('delta' in c.rows.steady.scoreMean);
  assert.match(renderCompareHtml(c), /Deltas/);
  assert.match(compareMarkdown(c), /seed ranges differ/);
  const same = compareResults(a, a);
  assert.equal(same.warnings.length, 0);
  assert.equal(same.rows.steady.scoreMean.delta, 0);
});

test('sweep: grid is a cartesian product, samples are seeded, points run on the same seeds', async () => {
  assert.equal(gridPoints({ a: [1, 2, 3], b: ['x', 'y'] }).length, 6);
  assert.deepEqual(samplePoints({ k: { min: 0, max: 1 } }, 3, 's'), samplePoints({ k: { min: 0, max: 1 } }, 3, 's'));
  assert.ok(samplePoints({ k: { min: 2, max: 5, int: true } }, 10).every(p => Number.isInteger(p.k) && p.k >= 2 && p.k <= 5));
  const sw = await sweep(project, { grid: { dishFatigue: [0, 0.3] }, policies: ['steady'], seeds: { count: 10 }, workers: 0 });
  assert.equal(sw.rows.length, 2);
  assert.equal(sw.rows[1].params.dishFatigue, 0.3);
  await assert.rejects(sweep(project, { grid: { turns: Array.from({ length: 300 }, (_, i) => i + 4) }, seeds: { count: 1 } }), /limit is 256/);
});

test('R3: metrics, summary and charts handle input larger than the JS argument limit', async () => {
  const base = await runBatch(project, { workers: 0, seeds: { count: 2 }, policies: ['random', 'greedy'] });
  const stage = base.spec.stages[0].id, stat = base.spec.stats[0].id;
  // Repro from the final review: 5000 seeds x 30 turns = 150,000 decisions in one stage.
  const mk = (policy, i) => ({
    policy, seed: 's' + i, ok: true, outcome: { id: base.spec.endings[0].id }, score: i % 7, turns: 30, steps: 30,
    maxActions: 3, maxDecisionsInTurn: 1,
    turnStats: Array.from({ length: 30 }, (_, t) => ({ turn: t + 1, stats: { [stat]: t + (i % 5) } })),
    choices: Array.from({ length: 30 }, (_, t) => [t + 1, stage, 'x' + (t % 3), 4]), events: []
  });
  const records = [...Array.from({ length: 5000 }, (_, i) => mk('random', i)), ...Array.from({ length: 5000 }, (_, i) => mk('greedy', i))];
  const m = computeMetrics(records, base.spec, ['random', 'greedy']);
  assert.equal(m.diversity.random.stages[stage].decisions, 150000);
  assert.equal(m.dominance.seedsCompared, 5000);
  const res = buildResult({ ...base, records }, { extra: { metrics: m } });
  assert.ok(renderResultHtml(res).length > 1000);
  assert.ok(resultMarkdown(res).length > 100);
  // summarize: 200,000 records of one policy (Math.max(0, ...rs) overflowed here).
  const many = Array.from({ length: 200000 }, (_, i) => ({ policy: 'random', ok: true, score: 1, turns: 1, steps: 1, maxActions: i % 50, maxDecisionsInTurn: 2, policyStats: { decisions: 1, branches: 1, maxBranchUsed: i % 9, rolloutSteps: 1 }, outcome: { id: 'e' } }));
  const s = summarize(many, ['random']);
  assert.equal(s.random.maxActionsSeen, 49);
  assert.equal(s.random.greedy.maxBranchUsed, 8);
  const xs = Array.from({ length: 200000 }, (_, i) => ({ x: i, y: i % 13 }));
  assert.match(lineChart({ title: 't', series: [{ name: 'a', slot: 1, points: xs }] }), /<svg/);
  assert.match(barChart({ title: 'b', rows: Array.from({ length: 3 }, (_, i) => ({ name: 'r' + i, slot: 1, value: i })) }), /<svg/);
  assert.equal(maxOf([]), -Infinity);
  assert.equal(maxOf([], 0), 0);
  assert.equal(minOf([3, 1, 2]), 1);
});
