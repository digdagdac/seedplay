import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/core/project.js';
import { doctor } from '../src/doctor.js';
import { counterProject, rm, toyDir } from './helpers.js';

const byId = rep => Object.fromEntries(rep.checks.map(c => [c.id, c]));

test('doctor passes on the toy game (10,000 decisions, determinism across threads)', async () => {
  const rep = await doctor(loadProject(toyDir), { seeds: 20, decisions: 10000 });
  assert.ok(rep.ok, JSON.stringify(rep.checks, null, 1));
  assert.ok(rep.stats.decisions >= 10000);
  assert.ok(Object.values(rep.stats.maxActionsByStage).every(n => n <= 64));
});

const cases = [
  ['nondet', 'determinism'],
  ['mutate', 'immutability'],
  ['loop', 'termination'],
  ['too-many', 'action-cap']
];
for (const [defect, check] of cases) {
  test(`doctor fails "${check}" for a ${defect} adapter`, async () => {
    const dir = counterProject({ defect, turns: 6 });
    try {
      const rep = await doctor(loadProject(dir), { seeds: 10, decisions: 300 });
      assert.equal(rep.ok, false);
      assert.equal(byId(rep)[check].ok, false, JSON.stringify(rep.checks, null, 1));
    } finally { rm(dir); }
  });
}
