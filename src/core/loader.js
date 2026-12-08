// Loads adapter and policy modules: ESM (.mjs / .js in a "type":"module" package),
// CommonJS and UMD (.cjs / .js otherwise). Runs in worker_threads (and on the main thread only for workers: 0).
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { assertAdapterShape } from '../protocol/checks.js';

const require = createRequire(import.meta.url);

/** Nearest package.json "type" for a file, or "commonjs". */
function packageType(file) {
  let dir = path.dirname(file);
  for (;;) {
    const pj = path.join(dir, 'package.json');
    if (existsSync(pj)) {
      try { return JSON.parse(readFileSync(pj, 'utf8')).type === 'module' ? 'module' : 'commonjs'; } catch { return 'commonjs'; }
    }
    const up = path.dirname(dir);
    if (up === dir) return 'commonjs';
    dir = up;
  }
}

export function moduleKind(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.cjs') return 'commonjs';
  if (ext === '.mjs') return 'module';
  if (ext === '.js') return packageType(file);
  throw new Error(`unsupported module extension: ${ext || '(none)'} (${file})`);
}

/** Import a module by absolute path and return its namespace (ESM) or exports (CJS/UMD). */
export async function loadModule(absPath) {
  if (moduleKind(absPath) === 'commonjs') return require(absPath);
  return import(pathToFileURL(absPath).href);
}

/** Picks the adapter out of a module: default export, `adapter` export, a factory, or the module itself. */
export function pickAdapter(mod, options) {
  let candidate = mod;
  if (candidate && candidate.default && typeof candidate.describe !== 'function') candidate = candidate.default;
  if (candidate && candidate.adapter) candidate = candidate.adapter;
  if (candidate && typeof candidate.createAdapter === 'function') candidate = candidate.createAdapter(options);
  else if (typeof candidate === 'function') candidate = candidate(options);
  assertAdapterShape(candidate);
  return candidate;
}

export async function loadAdapter(absPath, options) {
  return pickAdapter(await loadModule(absPath), options);
}
