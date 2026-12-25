// `seedplay --version` and `seedplay version` print the published package version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { repoRoot } from './helpers.js';

const { version } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

for (const arg of ['version', '--version']) {
  test(`cli: seedplay ${arg} prints the package version and exits 0`, () => {
    const r = spawnSync(process.execPath, [path.join(repoRoot, 'bin', 'seedplay.js'), arg], { encoding: 'utf8' });
    assert.deepEqual({ status: r.status, stdout: r.stdout.trim(), stderr: r.stderr }, { status: 0, stdout: version, stderr: '' });
  });
}
