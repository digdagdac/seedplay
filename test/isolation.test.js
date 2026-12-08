// R2: adapter code that hangs outside an episode (load/describe, doctor's strict play) must not
// hang the main thread. Repros from the final review, with a hard wall-clock bound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadProject } from '../src/core/project.js';
import { runBatch } from '../src/core/runner.js';
import { doctor } from '../src/doctor.js';
import { sweep } from '../src/sweep.js';
import { createMcpHandler } from '../src/mcp/server.js';
import { loadSpecIsolated, IsolationTimeout } from '../src/core/isolated.js';
import { makeProject, rm, counterAdapter, repoRoot } from './helpers.js';

const bin = path.join(repoRoot, 'bin', 'seedplay.js');
const config = { adapter: 'adapter.cjs', defaults: { policies: ['random'] }, limits: { episodeTimeoutMs: 200 } };
const hangingDescribe = () => makeProject({ 'adapter.cjs': 'module.exports = { describe() { for (;;) {} }, reset() {}, decision() {}, step() {}, observe() {} };', 'seedplay.config.json': config });
const hangingStep = () => makeProject({ 'adapter.cjs': counterAdapter({ format: 'cjs', defect: 'infinite' }), 'seedplay.config.json': config });
const hangingReset = () => makeProject({ 'adapter.cjs': counterAdapter({ format: 'cjs' }).replace("reset: (seed, params) => (", 'reset: (seed, params) => { for (;;) {} }, _r: (seed, params) => ('), 'seedplay.config.json': config });
const cli = (args) => spawnSync(process.execPath, [bin, ...args], { timeout: 15000, encoding: 'utf8' });

test('R2: run with describe() stuck in an infinite loop exits with an error instead of hanging (CLI)', () => {
  const dir = hangingDescribe();
  try {
    const t0 = Date.now();
    const r = cli(['run', '--project', dir, '--seeds', '1', '--workers', '1', '--timeout', '100']);
    assert.equal(r.error, undefined, 'process must not time out');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /describe\(\).*no progress for 100 ms/);
    assert.ok(Date.now() - t0 < 10000);
    const d = cli(['describe', '--project', dir, '--timeout', '100']);
    assert.equal(d.status, 1);
    assert.match(d.stderr, /no progress/);
  } finally { rm(dir); }
});

test('R2: doctor with step() stuck in an infinite loop fails termination instead of hanging (CLI)', () => {
  const dir = hangingStep();
  try {
    const r = cli(['doctor', '--project', dir, '--seeds', '1', '--decisions', '1']);
    assert.equal(r.error, undefined, 'process must not time out');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL {2}termination[\s\S]*seed doctor-1: episode made no progress for 200 ms/);
    assert.match(r.stdout, /FAIL {2}determinism[\s\S]*skipped/);
  } finally { rm(dir); }
});

test('R2: doctor / runBatch / sweep / MCP never run describe() or reset() on the main thread', async () => {
  const d = hangingDescribe(), s = hangingReset();
  try {
    const pd = loadProject(d), ps = loadProject(s);
    await assert.rejects(loadSpecIsolated(pd), e => e instanceof IsolationTimeout);
    await assert.rejects(runBatch(pd, { workers: 1, seeds: { count: 1 } }), /no progress/);
    await assert.rejects(sweep(pd, { grid: { turns: [1, 2] }, seeds: { count: 1 }, workers: 1 }), /no progress/);
    await assert.rejects(createMcpHandler(pd), /no progress/);
    const rep = await doctor(pd);
    assert.equal(rep.ok, false);
    assert.match(rep.checks[0].detail, /no progress/);
    const rs = await doctor(ps, { seeds: 1, decisions: 1 });
    assert.equal(rs.ok, false);
    assert.match(JSON.stringify(rs.checks.find(c => c.id === 'termination')), /doctor-1: episode made no progress/);
    const b = await runBatch(ps, { workers: 1, seeds: { count: 2 } });
    assert.ok(b.records.every(r => !r.ok && /timeout/.test(r.error)));
  } finally { rm(d); rm(s); }
});
