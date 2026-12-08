// Project-root containment. Every path taken from config, CLI output names or MCP input
// is resolved with realpath and must stay inside the project root. Uses path.relative,
// not string prefixes, so it is correct on Windows (drive letters, case, \ vs /, junctions).
import fs from 'node:fs';
import path from 'node:path';

export class PathError extends Error {
  constructor(message) { super(message); this.name = 'PathError'; }
}

const realpath = p => fs.realpathSync.native(p);

/** True when `target` is `root` or inside it. Both should already be real, absolute paths. */
export function isInside(root, target) {
  const rel = path.relative(root, target);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false; // different drive on Windows
  const first = rel.split(/[\\/]/)[0];
  return first !== '..';
}

/** Rejects absolute paths, drive-relative paths, NUL bytes and non-strings. */
function assertRelative(p, what) {
  if (typeof p !== 'string' || p.length === 0) throw new PathError(`${what}: path must be a non-empty string`);
  if (p.includes('\0')) throw new PathError(`${what}: path contains NUL`);
  if (path.isAbsolute(p) || path.win32.isAbsolute(p) || path.posix.isAbsolute(p) || /^[A-Za-z]:/.test(p)) {
    throw new PathError(`${what}: absolute paths are not allowed (${p})`);
  }
}

/** Real path of the project root (must exist and be a directory). */
export function projectRoot(dir) {
  let real;
  try { real = realpath(path.resolve(dir)); } catch { throw new PathError(`project directory not found: ${dir}`); }
  if (!fs.statSync(real).isDirectory()) throw new PathError(`project path is not a directory: ${dir}`);
  return real;
}

/** Resolve an existing file referenced relative to the project root. */
export function resolveExisting(root, p, what = 'path') {
  assertRelative(p, what);
  const joined = path.resolve(root, p);
  if (!isInside(root, joined)) throw new PathError(`${what}: escapes the project root (${p})`);
  let real;
  try { real = realpath(joined); } catch { throw new PathError(`${what}: not found (${p})`); }
  if (!isInside(root, real)) throw new PathError(`${what}: resolves outside the project root via a link (${p})`);
  return real;
}

/**
 * Resolve a file to write inside `<root>/.seedplay/`. Creates parent directories.
 * Rejects names that escape .seedplay, and a .seedplay (or subdirectory) that is a link pointing outside.
 */
export function resolveOutput(root, name, what = 'output') {
  assertRelative(name, what);
  const base = path.join(root, '.seedplay');
  fs.mkdirSync(base, { recursive: true });
  const realBase = realpath(base);
  if (!isInside(root, realBase)) throw new PathError(`${what}: .seedplay resolves outside the project root`);
  const joined = path.resolve(realBase, name);
  if (!isInside(realBase, joined) || joined === realBase) throw new PathError(`${what}: must stay inside .seedplay/ (${name})`);
  // Walk the parent chain one directory at a time: every existing component is realpath-checked
  // BEFORE anything is created below it, so a link (junction/symlink) under .seedplay/ that points
  // outside is refused without creating directories on the far side.
  const parts = path.relative(realBase, path.dirname(joined)).split(path.sep).filter(Boolean);
  let realParent = realBase;
  for (const part of parts) {
    const next = path.join(realParent, part);
    let real = null;
    try { real = realpath(next); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (real === null) {
      if (fs.lstatSync(next, { throwIfNoEntry: false })) throw new PathError(`${what}: broken link inside .seedplay/ (${name})`);
      fs.mkdirSync(next);
      real = realpath(next);
    }
    if (!isInside(realBase, real)) throw new PathError(`${what}: resolves outside .seedplay/ via a link (${name})`);
    if (!fs.statSync(real).isDirectory()) throw new PathError(`${what}: ${part} is not a directory (${name})`);
    realParent = real;
  }
  const target = path.join(realParent, path.basename(joined));
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new PathError(`${what}: refusing to write through a symlink (${name})`);
  return target;
}
