// Project-root containment (critic watchlist: Windows-safe, path.relative + realpath, not startsWith).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isInside, resolveExisting, resolveOutput, projectRoot } from '../src/core/paths.js';
import { loadProject } from '../src/core/project.js';
import { makeProject, rm, counterAdapter } from './helpers.js';

const win = process.platform === 'win32';

test('isInside uses path.relative semantics, not string prefixes', () => {
  const root = path.resolve('/tmp/proj');
  assert.equal(isInside(root, root), true);
  assert.equal(isInside(root, path.join(root, 'a', 'b.js')), true);
  assert.equal(isInside(root, path.resolve('/tmp/proj-evil/x.js')), false, 'sibling with shared prefix');
  assert.equal(isInside(root, path.resolve('/tmp/x.js')), false);
  assert.equal(isInside(root, path.join(root, '..dots', 'f')), true, 'a child literally named "..dots" is inside');
});

test('isInside on Windows: other drive, case, and separators', { skip: !win }, () => {
  assert.equal(isInside('C:\\proj', 'D:\\proj\\a.js'), false, 'different drive gives an absolute relative path');
  assert.equal(isInside('C:\\Proj', 'c:\\proj\\sub\\a.js'), true, 'drive letter and case are insensitive');
  assert.equal(isInside('C:\\proj', 'C:/proj/sub/a.js'), true, 'forward slashes');
  assert.equal(isInside('C:\\proj', 'C:\\proj2\\a.js'), false, 'prefix sibling');
  assert.equal(isInside('C:\\proj', '\\\\server\\share\\a.js'), false, 'UNC path');
});

test('resolveExisting rejects .., absolute, drive-relative paths and missing files', () => {
  const dir = makeProject({ 'a.js': '', 'sub/b.js': '' });
  const outside = makeProject({ 'secret.js': '' });
  try {
    const root = projectRoot(dir);
    assert.equal(resolveExisting(root, 'sub/b.js'), fs.realpathSync.native(path.join(dir, 'sub', 'b.js')));
    assert.throws(() => resolveExisting(root, '../x.js'), /escapes the project root/);
    assert.throws(() => resolveExisting(root, `../${path.basename(outside)}/secret.js`), /escapes/);
    assert.throws(() => resolveExisting(root, path.join(outside, 'secret.js')), /absolute paths are not allowed/);
    assert.throws(() => resolveExisting(root, 'C:secret.js'), /absolute paths are not allowed/);
    assert.throws(() => resolveExisting(root, '/etc/passwd'), /absolute paths are not allowed/);
    assert.throws(() => resolveExisting(root, 'sub/../../x.js'), /escapes/);
    assert.throws(() => resolveExisting(root, 'nope.js'), /not found/);
    assert.throws(() => resolveExisting(root, 'a\0.js'), /NUL/);
  } finally { rm(dir); rm(outside); }
});

test('links (symlink / Windows junction) that point outside the project are rejected', () => {
  const dir = makeProject({ 'a.js': '' });
  const outside = makeProject({ 'evil.js': 'module.exports = 1;' });
  try {
    // Directory junctions need no admin rights on Windows; plain dir symlinks elsewhere.
    fs.symlinkSync(outside, path.join(dir, 'linked'), win ? 'junction' : 'dir');
    const root = projectRoot(dir);
    assert.throws(() => resolveExisting(root, 'linked/evil.js'), /outside the project root via a link/);
    fs.writeFileSync(path.join(dir, 'seedplay.config.json'), JSON.stringify({ adapter: 'linked/evil.js' }));
    assert.throws(() => loadProject(dir), /outside the project root via a link/);
  } finally { rm(dir); rm(outside); }
});

test('resolveOutput only writes under .seedplay/ and refuses a .seedplay link escape', () => {
  const dir = makeProject({ 'x.txt': '' });
  const outside = makeProject({});
  try {
    const root = projectRoot(dir);
    const f = resolveOutput(root, 'results/r.json');
    assert.ok(isInside(path.join(root, '.seedplay'), f));
    assert.throws(() => resolveOutput(root, '../x.txt'), /must stay inside \.seedplay/);
    assert.throws(() => resolveOutput(root, 'results/../../x.txt'), /must stay inside \.seedplay/);
    assert.throws(() => resolveOutput(root, path.join(outside, 'f.json')), /absolute/);
    fs.rmSync(path.join(root, '.seedplay'), { recursive: true });
    fs.symlinkSync(outside, path.join(root, '.seedplay'), win ? 'junction' : 'dir');
    assert.throws(() => resolveOutput(root, 'results/r.json'), /outside the project root/);
  } finally { rm(dir); rm(outside); }
});

test('config is read only from the project root and every path is validated', () => {
  const dir = makeProject({ 'adapter.js': counterAdapter(), 'package.json': { type: 'module' }, 'seedplay.config.json': { adapter: 'adapter.js', policies: { p: { type: 'scripted', module: '../../p.js' } } } });
  try {
    assert.throws(() => loadProject(dir), /escapes the project root/);
    fs.writeFileSync(path.join(dir, 'seedplay.config.json'), JSON.stringify({ adapter: 'adapter.js', unknownKey: 1 }));
    assert.throws(() => loadProject(dir), /unknownKey: is not allowed/);
    const sub = path.join(dir, 'sub');
    fs.mkdirSync(sub);
    assert.throws(() => loadProject(sub), /no seedplay\.config\.json in project root/);
  } finally { rm(dir); }
});

test('R5: a link under .seedplay/ pointing outside is refused before any directory is created outside', () => {
  const dir = makeProject({});
  const outside = makeProject({});
  try {
    const root = projectRoot(dir);
    fs.mkdirSync(path.join(root, '.seedplay'));
    fs.symlinkSync(outside, path.join(root, '.seedplay', 'linked'), win ? 'junction' : 'dir');
    for (const name of ['linked/created-outside/report.json', 'linked/a/b/c/x.json', 'linked/x.json']) {
      assert.throws(() => resolveOutput(root, name), /outside \.seedplay/);
    }
    assert.deepEqual(fs.readdirSync(outside).filter(n => n !== 'seedplay.config.json'), [], 'nothing created outside');
    assert.equal(fs.existsSync(path.join(outside, 'created-outside')), false);
    // nested new directories inside .seedplay still work, one level at a time
    const ok = resolveOutput(root, 'deep/er/still/inside.json');
    assert.ok(isInside(path.join(root, '.seedplay'), ok));
    assert.ok(fs.statSync(path.dirname(ok)).isDirectory());
  } finally { rm(dir); rm(outside); }
});
