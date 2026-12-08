import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, applyDefaults } from '../src/protocol/validate.js';
import { normalizeSpec, strictDecisionErrors } from '../src/protocol/checks.js';
import { multisets } from '../src/sdk/index.js';

test('validate: types, ranges, enums, required, additionalProperties, $ref', () => {
  const s = { type: 'object', required: ['a'], additionalProperties: false, properties: { a: { type: 'integer', minimum: 1 }, b: { enum: ['x', 'y'] }, c: { $ref: '#/$defs/n' } }, $defs: { n: { type: 'number', maximum: 2 } } };
  assert.deepEqual(validate(s, { a: 1, b: 'x', c: 2 }), []);
  const errs = validate(s, { a: 0.5, b: 'z', c: 3, d: 1 }).map(e => e.path);
  assert.deepEqual(errs.sort(), ['$.a', '$.b', '$.c', '$.d']);
  assert.equal(validate(s, {})[0].path, '$.a');
  assert.deepEqual(applyDefaults({ properties: { k: { default: 3 } } }, {}), { k: 3 });
});

test('protocol: label <= 80 chars, unique ids, default in actions, maxActions <= 64', () => {
  const spec = normalizeSpec({ protocol: 'seedplay/v0', id: 'g', version: '1', stages: [{ id: 's' }], stats: [{ id: 'x' }] });
  assert.equal(spec.maxActions, 64);
  assert.throws(() => normalizeSpec({ ...spec, maxActions: 65 }), /must be <= 64/);
  const d = { stage: 's', turn: 1, actions: [{ id: 'a', label: 'x'.repeat(81) }, { id: 'a', label: 'b' }], defaultActionId: 'zz' };
  assert.match(strictDecisionErrors(d, spec).join('\n'), /length must be <= 80/);
  d.actions[0].label = 'ok';
  const e = strictDecisionErrors(d, spec).join('\n');
  assert.match(e, /duplicate action id a/);
  assert.match(e, /defaultActionId zz is not in actions/);
});

test('multisets: 4 activities × 4 slots = 35 schedules', () => {
  const m = multisets(['stream', 'train', 'charm', 'rest'], 4);
  assert.equal(m.length, 35);
  assert.ok(m.every(p => Object.values(p).reduce((a, b) => a + b, 0) === 4));
  assert.equal(new Set(m.map(p => JSON.stringify(p))).size, 35);
});
