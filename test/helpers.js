// Test helpers: throwaway projects in the OS temp dir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const toyDir = path.join(repoRoot, 'examples', 'toy-market');

/** Create a temp project. `files` maps relative path → content (objects are JSON-encoded). */
export function makeProject(files, prefix = 'seedplay-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}

export const rm = dir => fs.rmSync(dir, { recursive: true, force: true });

/**
 * Source of a tiny "counter" game adapter body. Options switch on deliberate defects.
 * Module format: 'esm' | 'cjs' | 'umd'.
 */
export function counterAdapter({ format = 'esm', turns = 5, defect = '' } = {}) {
  const body = `
  const spec = { protocol: 'seedplay/v0', id: 'counter', version: '1', maxActions: 8, maxDecisionsPerTurn: 6,
    stages: [{ id: 'pick', perTurn: true }, { id: 'shop' }], stats: [{ id: 'n', primary: true }],
    paramsSchema: { type: 'object', additionalProperties: false, properties: { turns: { type: 'integer', minimum: 1, default: ${turns} } } } };
  function h(seed, t) { let x = 2166136261; for (const c of seed + ':' + t) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return (x >>> 0) / 4294967296; }
  const adapter = {
    describe: () => JSON.parse(JSON.stringify(spec)),
    reset: (seed, params) => ({ seed, turn: 1, n: 0, turns: params.turns, phase: 'pick' }),
    decision(s) {
      if (s.turn > s.turns) return null;
      ${defect === 'loop' ? "if (s.phase === 'shop') return { stage: 'shop', turn: s.turn, actions: [{ id: 'buy', label: 'buy' }, { id: 'sell', label: 'sell' }] };" : ''}
      ${defect === 'too-many' ? "return { stage: 'pick', turn: s.turn, actions: Array.from({ length: 9 }, (_, i) => ({ id: 'a' + i, label: 'a' + i })) };" : ''}
      return { stage: 'pick', turn: s.turn, actions: [{ id: 'inc', label: 'inc' }, { id: 'dbl', label: 'double' }, { id: 'skip', label: 'skip' }], defaultActionId: 'inc' };
    },
    step(s, id) {
      ${defect === 'infinite' ? 'for (;;) {}' : ''}
      ${defect === 'mutate' ? 's.n += 1; return { state: { ...s, turn: s.turn + 1 } };' : ''}
      ${defect === 'loop' ? "if (s.phase === 'pick') return { state: { ...s, phase: 'shop' } }; if (s.phase === 'shop') return { state: { ...s } };" : ''}
      const jitter = ${defect === 'nondet' ? 'Math.random() < 0.5 ? 1 : 0' : 'h(s.seed, s.turn) < 0.5 ? 1 : 0'};
      const n = id === 'inc' ? s.n + 1 + jitter : id === 'dbl' ? s.n * 2 : s.n;
      const t = s.turn + 1;
      const done = t > s.turns;
      return { state: { ...s, n, turn: t }, terminal: done, ...(done ? { outcome: { id: n > 10 ? 'big' : 'small', score: n } } : {}) };
    },
    observe: s => ({ stats: { n: s.n } })
  };`;
  if (format === 'esm') return `${body}\nexport default adapter;\n`;
  if (format === 'cjs') return `'use strict';${body}\nmodule.exports = adapter;\n`;
  // UMD, like the VTuber game's rule modules.
  return `(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Counter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () { 'use strict';${body}\nreturn adapter; });\n`;
}

/** Project with a counter adapter. */
export function counterProject(opts = {}, extraConfig = {}) {
  const ext = opts.format === 'cjs' ? 'cjs' : 'js';
  const files = {
    [`adapter.${ext}`]: counterAdapter(opts),
    'seedplay.config.json': { adapter: `adapter.${ext}`, defaults: { policies: ['random'], seeds: 5 }, ...extraConfig }
  };
  // ESM .js needs "type":"module"; UMD .js runs as CommonJS (no type field).
  files['package.json'] = opts.format === 'esm' || !opts.format ? { type: 'module' } : { type: 'commonjs' };
  return makeProject(files);
}
