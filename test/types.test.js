// R6: public type declarations resolve through package.json "exports" and match the runtime API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { repoRoot } from './helpers.js';

let ts;
try { ts = (await import('typescript')).default; } catch { ts = null; }
const skip = !ts && 'typescript devDependency not installed (npm ci)';
const consumer = path.join(repoRoot, 'test', 'fixtures', 'types-consumer', 'consumer.ts');
const options = () => ({
  module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022,
  strict: true, noEmit: true, skipLibCheck: false, noUncheckedIndexedAccess: true, types: [], lib: ['lib.es2022.d.ts']
});

test('R6: package.json exports point every entry at existing types and code', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  for (const entry of ['.', './sdk']) {
    const e = pkg.exports[entry];
    assert.equal(Object.keys(e)[0], 'types', `${entry}: "types" must be the first condition`);
    for (const p of [e.types, e.default]) assert.ok(fs.existsSync(path.join(repoRoot, p)), `${entry}: ${p} exists`);
    assert.ok(pkg.files.some(f => e.types.startsWith(`./${f}/`)), `${entry}: types are published`);
  }
});

test('R6: a strict NodeNext TypeScript consumer compiles against seedplay and seedplay/sdk', { skip }, () => {
  const program = ts.createProgram([consumer], options());
  const diags = ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n') + (d.file ? ` (${path.basename(d.file.fileName)})` : ''));
  assert.deepEqual(diags, []);
  // Resolution must go through the "types" condition, not the top-level "types" fallback.
  const resolved = program.getSourceFiles().map(f => path.relative(repoRoot, f.fileName).replace(/\\/g, '/'));
  assert.ok(resolved.includes('types/index.d.ts') && resolved.includes('types/sdk.d.ts'), resolved.filter(f => !f.includes('node_modules')).join(', '));
});

test('R6: every runtime export is declared and every declared value exists at runtime', { skip }, async () => {
  const program = ts.createProgram([consumer], options());
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(consumer);
  const declared = {};
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue;
    const spec = st.moduleSpecifier.text;
    const mod = checker.getSymbolAtLocation(st.moduleSpecifier);
    assert.ok(mod, `${spec} resolves`);
    declared[spec] ||= checker.getExportsOfModule(mod)
      .filter(s => { const t = s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s; return t.flags & ts.SymbolFlags.Value; })
      .map(s => s.name).sort();
  }
  const runtime = {
    seedplay: Object.keys(await import('../src/index.js')).sort(),
    'seedplay/sdk': Object.keys(await import('../src/sdk/index.js')).sort()
  };
  assert.deepEqual(declared['seedplay/sdk'], runtime['seedplay/sdk']);
  assert.deepEqual(declared.seedplay, runtime.seedplay);
});
