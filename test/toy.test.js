// Toy game rules that the critic watchlist cares about: the shop stage terminates; no hire/fire loops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import toy, { SHOP_CAP } from '../examples/toy-market/adapter.js';
import { repoRoot, toyDir } from './helpers.js';

const play = (state, id) => toy.step(state, id).state;

test('shop stage terminates: at most SHOP_CAP purchases per turn, then planning starts', () => {
  let s = toy.reset('shop', {}, { cash: 5000 });
  let shopDecisions = 0;
  for (;;) {
    const d = toy.decision(s);
    if (d.stage !== 'shop') break;
    shopDecisions++;
    const buy = d.actions.find(a => a.id !== 'done');
    s = play(s, buy ? buy.id : 'done');
    assert.ok(shopDecisions <= SHOP_CAP + 1, 'shop must exit');
  }
  assert.equal(toy.decision(s).stage, 'plan');
});

test('no hire/fire loop: a helper hired this turn cannot be fired, and vice versa', () => {
  let s = toy.reset('hf', {}, { cash: 500 });
  s = play(s, 'hire_helper');
  const ids = toy.decision(s).actions.map(a => a.id);
  assert.ok(!ids.includes('fire_helper'), 'cannot fire the helper hired this turn');
  // Next turn: fire, then hire is not offered again in the same turn.
  s = { ...s, phase: 'shop', turn: 2, shopCount: 0 };
  s = play(s, 'fire_helper');
  assert.ok(!toy.decision(s).actions.some(a => a.id === 'hire_helper'));
});

test('planted exploit makes the skewer persona dominant; without it, it is not', async () => {
  const { loadProject } = await import('../src/core/project.js');
  const { runBatch } = await import('../src/core/runner.js');
  const project = loadProject(toyDir);
  const mean = (b, p) => { const xs = b.records.filter(r => r.policy === p).map(r => r.score); return xs.reduce((a, c) => a + c, 0) / xs.length; };
  const fair = await runBatch(project, { workers: 0, policies: ['steady', 'skewer-spam'], seeds: { count: 60 } });
  const rigged = await runBatch(project, { workers: 0, policies: ['steady', 'skewer-spam'], seeds: { count: 60 }, params: { exploit: true } });
  assert.ok(mean(fair, 'steady') > mean(fair, 'skewer-spam'));
  assert.ok(mean(rigged, 'skewer-spam') > mean(rigged, 'steady'));
});

test('CLI run writes the result under .seedplay/results and doctor exits 0', () => {
  const bin = path.join(repoRoot, 'bin', 'seedplay.js');
  const out = execFileSync(process.execPath, [bin, 'run', '--project', toyDir, '--seeds', '20', '--out', 'cli-test', '--workers', '2'], { encoding: 'utf8' });
  assert.match(out, /80 episodes/);
  const file = path.join(toyDir, '.seedplay', 'results', 'cli-test.json');
  const result = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(result.seedplay.format, 1);
  assert.equal(result.episodes.length, 80);
  execFileSync(process.execPath, [bin, 'doctor', '--project', toyDir, '--decisions', '2000'], { encoding: 'utf8' });
});
