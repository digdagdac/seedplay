// Optional: runs only when SEEDPLAY_VTUBER_ROOT points at a vtuber-management-prototype checkout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadProject } from '../src/core/project.js';
import { doctor } from '../src/doctor.js';
import { runBatch } from '../src/core/runner.js';
import { repoRoot } from './helpers.js';

const root = process.env.SEEDPLAY_VTUBER_ROOT;
const dir = path.join(repoRoot, 'demo', 'vtuber');

test('VTuber probe adapter passes doctor and keeps the shop stage bounded', { skip: !root && 'SEEDPLAY_VTUBER_ROOT not set' }, async () => {
  const project = loadProject(dir);
  const rep = await doctor(project, { seeds: 5, decisions: 2000 });
  assert.ok(rep.ok, JSON.stringify(rep.checks, null, 1));
  assert.ok(rep.stats.maxActionsByStage.schedule <= 41);
  const b = await runBatch(project, { workers: 0, policies: ['random'], seeds: { count: 3 } });
  for (const r of b.records) {
    assert.ok(r.ok, r.error);
    const perTurn = new Map();
    for (const [turn, stage, id] of r.choices) if (stage === 'shop' && id !== 'done') perTurn.set(turn, [...(perTurn.get(turn) || []), id]);
    for (const ids of perTurn.values()) {
      assert.ok(ids.length <= 3, 'at most 3 shop actions per quarter');
      for (const id of ids.filter(i => i.startsWith('hire:'))) assert.ok(!ids.includes(`fire:${id.slice(5)}`), 'no hire+fire of the same staff in one quarter');
    }
  }
});
