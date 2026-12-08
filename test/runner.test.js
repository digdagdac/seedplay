// Loader (ESM / CJS / UMD) in-process and in worker_threads; timeout + terminate(); episode guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/core/project.js';
import { runBatch, runPool } from '../src/core/runner.js';
import { counterProject, rm } from './helpers.js';

for (const format of ['esm', 'cjs', 'umd']) {
  test(`${format} adapter loads in-process and in worker_threads with identical traces`, async () => {
    const dir = counterProject({ format });
    try {
      const project = loadProject(dir);
      const a = await runBatch(project, { workers: 0, seeds: { count: 6 } });
      const b = await runBatch(project, { workers: 2, seeds: { count: 6 } });
      assert.equal(a.records.length, 6);
      assert.ok(a.records.every(r => r.ok), a.records.map(r => r.error).join());
      assert.deepEqual(a.records.map(r => r.traceHash), b.records.map(r => r.traceHash));
    } finally { rm(dir); }
  });
}

test('an adapter stuck in an infinite loop is stopped by worker.terminate() and the batch still finishes', async () => {
  const dir = counterProject({ format: 'cjs', defect: 'infinite' });
  try {
    const project = loadProject(dir);
    const jobs = [0, 1, 2].map(i => ({ id: i, policy: 'random', seed: `s${i}`, params: { turns: 3 }, trace: false }));
    const records = new Array(jobs.length);
    const t0 = Date.now();
    await runPool({ project, jobs, records, workers: 2, timeoutMs: 1500 });
    assert.ok(Date.now() - t0 < 20000, 'pool must not hang');
    assert.equal(records.length, 3);
    for (const r of records) {
      assert.equal(r.ok, false);
      assert.match(r.error, /timeout: episode exceeded 1500 ms; worker terminated/);
    }
  } finally { rm(dir); }
});

test('episode guards: decision loops and action caps become per-episode errors', async () => {
  const loop = counterProject({ defect: 'loop' });
  const many = counterProject({ defect: 'too-many' });
  try {
    const r1 = await runBatch(loadProject(loop), { workers: 0, seeds: { count: 2 } });
    assert.ok(r1.records.every(r => !r.ok && /maxDecisionsPerTurn/.test(r.error)), r1.records[0].error);
    const r2 = await runBatch(loadProject(many), { workers: 0, seeds: { count: 2 } });
    assert.ok(r2.records.every(r => !r.ok && /exceeds maxActions 8/.test(r.error)), r2.records[0].error);
  } finally { rm(loop); rm(many); }
});

test('params are validated against the game paramsSchema', async () => {
  const dir = counterProject();
  try {
    const project = loadProject(dir);
    await assert.rejects(runBatch(project, { workers: 0, params: { turns: 0 } }), /invalid params: \$\.turns: must be >= 1/);
    await assert.rejects(runBatch(project, { workers: 0, params: { bogus: 1 } }), /bogus: is not allowed/);
    const ok = await runBatch(project, { workers: 0, params: { turns: 2 }, seeds: { count: 1 } });
    assert.equal(ok.records[0].turns, 2);
  } finally { rm(dir); }
});
