// Greedy: maxBranch=16, deterministic tag priority, end-of-turn rollout evaluated after the turn advances.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectCandidates, createGreedyPolicy } from '../src/policies/greedy.js';
import { normalizeSpec, withStageCaps } from '../src/protocol/checks.js';
import { runEpisode } from '../src/core/episode.js';

const acts = (n, tagFn = () => []) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, label: `a${i}`, tags: tagFn(i) }));

test('selectCandidates caps at maxBranch and orders by tag priority, stable within a rank', () => {
  const d = { stage: 's', turn: 1, actions: acts(40, i => (i % 5 === 0 ? ['safe'] : i % 7 === 0 ? ['risky'] : [])) };
  const c = selectCandidates(d, { maxBranch: 16, tagPriority: ['risky', 'safe'] });
  assert.equal(c.length, 16);
  const risky = d.actions.filter(a => a.tags.includes('risky') && !a.tags.includes('safe')).map(a => a.id);
  assert.deepEqual(c.slice(0, risky.length).map(a => a.id), risky, 'highest-priority tag first, adapter order kept');
  assert.deepEqual(selectCandidates(d, { maxBranch: 16, tagPriority: ['risky', 'safe'] }).map(a => a.id), c.map(a => a.id), 'deterministic');
});

test('selectCandidates: macro is an implicit tag, macro variant filters, default action always evaluated', () => {
  const actions = [...acts(30), { id: 'm1', label: 'm1', macro: true }, { id: 'm2', label: 'm2', macro: true }];
  const d = { stage: 's', turn: 1, actions, defaultActionId: 'a29' };
  const c = selectCandidates(d, { maxBranch: 16, tagPriority: ['macro'] });
  assert.deepEqual(c.slice(0, 2).map(a => a.id), ['m1', 'm2']);
  assert.ok(c.some(a => a.id === 'a29'), 'default included');
  assert.equal(c.length, 16);
  assert.deepEqual(selectCandidates(d, { variant: 'macro' }).map(a => a.id), ['m1', 'm2']);
});

// A game where value only appears when the turn settles: stage "plan" picks good/bad, stage "confirm"
// ends the turn and only then adds the payoff. Evaluating before the advance would see a tie.
const delayed = {
  describe: () => ({ protocol: 'seedplay/v0', id: 'delayed', version: '1', stages: [{ id: 'plan' }, { id: 'confirm' }], stats: [{ id: 'v', primary: true }] }),
  reset: () => ({ turn: 1, v: 0, pick: null }),
  decision: s => (s.turn > 3 ? null : s.pick === null
    ? { stage: 'plan', turn: s.turn, actions: [{ id: 'bad', label: 'bad' }, { id: 'good', label: 'good' }] }
    : { stage: 'confirm', turn: s.turn, actions: [{ id: 'ok', label: 'ok' }], defaultActionId: 'ok' }),
  step: (s, id) => (s.pick === null ? { state: { ...s, pick: id } } : { state: { turn: s.turn + 1, v: s.v + (s.pick === 'good' ? 10 : 1), pick: null } }),
  observe: s => ({ stats: { v: s.v } })
};

test('greedy evaluates the rollout after the turn advances (settlement included)', () => {
  const spec = withStageCaps(normalizeSpec(delayed.describe()));
  const g = createGreedyPolicy({ adapter: delayed, spec });
  const rec = runEpisode({ adapter: delayed, spec, seed: 'x', params: {}, policy: g });
  assert.ok(rec.ok, rec.error);
  assert.deepEqual(rec.choices.filter(c => c[1] === 'plan').map(c => c[2]), ['good', 'good', 'good']);
  assert.equal(rec.finalStats.v, 30);
  assert.ok(rec.policyStats.maxBranchUsed <= 16);
});

test('greedy never evaluates more than maxBranch branches per decision', () => {
  const wide = {
    describe: () => ({ protocol: 'seedplay/v0', id: 'wide', version: '1', stages: [{ id: 'x' }], stats: [{ id: 'v' }] }),
    reset: () => ({ turn: 1, v: 0 }),
    decision: s => (s.turn > 2 ? null : { stage: 'x', turn: s.turn, actions: acts(50) }),
    step: (s, id) => ({ state: { turn: s.turn + 1, v: s.v + Number(id.slice(1)) } }),
    observe: s => ({ stats: { v: s.v } })
  };
  const spec = withStageCaps(normalizeSpec(wide.describe()));
  let calls = 0;
  const counted = { ...wide, step: (s, id) => { calls++; return wide.step(s, id); } };
  const g = createGreedyPolicy({ adapter: counted, spec });
  const rec = runEpisode({ adapter: counted, spec, seed: 'x', params: {}, policy: g });
  assert.ok(rec.ok, rec.error);
  assert.equal(rec.policyStats.maxBranchUsed, 16);
  assert.equal(calls, 2 * 16 + 2, '16 branches per decision + the chosen steps');
  assert.equal(rec.choices[0][2], 'a15', 'best among the first 16 in adapter order');
});
