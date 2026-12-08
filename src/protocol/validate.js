// Minimal JSON Schema validator (draft 2020-12 subset) with no dependencies.
// Supported keywords: type, enum, const, properties, required, additionalProperties,
// items, minItems, maxItems, uniqueItems, minimum, maximum, exclusiveMinimum, exclusiveMaximum,
// minLength, maxLength, pattern, anyOf, oneOf, allOf, $ref (local "#/..." only), default (ignored).
// Unknown keywords are ignored, as in JSON Schema. Used to validate params/scenario and protocol values.

const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' && Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (v, t) => {
  const actual = typeOf(v);
  if (t === 'number') return actual === 'number' || actual === 'integer';
  return actual === t;
};

function resolveRef(root, ref) {
  if (!ref.startsWith('#')) throw new Error(`only local $ref supported: ${ref}`);
  const parts = ref.slice(1).split('/').filter(Boolean).map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let node = root;
  for (const p of parts) {
    if (node == null || !(p in node)) throw new Error(`unresolved $ref: ${ref}`);
    node = node[p];
  }
  return node;
}

/**
 * Validate `value` against `schema`. Returns an array of `{ path, message }`; empty means valid.
 * @param {any} schema @param {any} value @param {{ root?: any, maxErrors?: number }} [opts]
 */
export function validate(schema, value, opts = {}) {
  const root = opts.root || schema;
  const errors = [];
  const max = opts.maxErrors || 50;
  walk(schema, value, '$', 0);
  return errors;

  function err(path, message) { if (errors.length < max) errors.push({ path, message }); }

  function walk(s, v, path, depth) {
    if (depth > 64) { err(path, 'schema nesting too deep'); return; }
    if (s === true || s === undefined) return;
    if (s === false) { err(path, 'not allowed'); return; }
    if (s.$ref) { walk(resolveRef(root, s.$ref), v, path, depth + 1); }
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some(t => typeMatches(v, t))) { err(path, `expected ${types.join('|')}, got ${typeOf(v)}`); return; }
    }
    if (s.const !== undefined && JSON.stringify(s.const) !== JSON.stringify(v)) err(path, `must equal ${JSON.stringify(s.const)}`);
    if (s.enum && !s.enum.some(e => JSON.stringify(e) === JSON.stringify(v))) err(path, `must be one of ${s.enum.map(e => JSON.stringify(e)).join(', ')}`);
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) err(path, 'must be finite');
      if (s.minimum !== undefined && v < s.minimum) err(path, `must be >= ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) err(path, `must be <= ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) err(path, `must be > ${s.exclusiveMinimum}`);
      if (s.exclusiveMaximum !== undefined && v >= s.exclusiveMaximum) err(path, `must be < ${s.exclusiveMaximum}`);
    }
    if (typeof v === 'string') {
      if (s.minLength !== undefined && v.length < s.minLength) err(path, `length must be >= ${s.minLength}`);
      if (s.maxLength !== undefined && v.length > s.maxLength) err(path, `length must be <= ${s.maxLength}`);
      if (s.pattern !== undefined && !new RegExp(s.pattern, 'u').test(v)) err(path, `must match ${s.pattern}`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) err(path, `must have >= ${s.minItems} items`);
      if (s.maxItems !== undefined && v.length > s.maxItems) err(path, `must have <= ${s.maxItems} items`);
      if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) err(path, 'items must be unique');
      if (s.items !== undefined) v.forEach((item, i) => walk(s.items, item, `${path}[${i}]`, depth + 1));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const props = s.properties || {};
      for (const r of s.required || []) if (!Object.hasOwn(v, r)) err(`${path}.${r}`, 'is required');
      for (const [k, val] of Object.entries(v)) {
        if (Object.hasOwn(props, k)) walk(props[k], val, `${path}.${k}`, depth + 1);
        else if (s.additionalProperties === false) err(`${path}.${k}`, 'is not allowed');
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, val, `${path}.${k}`, depth + 1);
      }
      if (s.maxProperties !== undefined && Object.keys(v).length > s.maxProperties) err(path, `must have <= ${s.maxProperties} properties`);
    }
    if (s.allOf) for (const sub of s.allOf) walk(sub, v, path, depth + 1);
    if (s.anyOf && !s.anyOf.some(sub => validate(sub, v, { root }).length === 0)) err(path, 'must match at least one schema in anyOf');
    if (s.oneOf && s.oneOf.filter(sub => validate(sub, v, { root }).length === 0).length !== 1) err(path, 'must match exactly one schema in oneOf');
  }
}

/** Fill `default` values of top-level object properties (shallow). Returns a new object. */
export function applyDefaults(schema, value) {
  const out = { ...(value || {}) };
  for (const [k, p] of Object.entries((schema && schema.properties) || {})) {
    if (!Object.hasOwn(out, k) && p && Object.hasOwn(p, 'default')) out[k] = structuredClone(p.default);
  }
  return out;
}

export const formatErrors = errors => errors.map(e => `${e.path}: ${e.message}`).join('; ');
