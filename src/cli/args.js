// Tiny argv parser: `--key value`, `--key=value`, repeated keys collected into arrays, `--flag`.
const BOOLEAN = new Set(['json', 'help', 'quiet', 'trace', 'no-html']);
const REPEATABLE = new Set(['param', 'grid', 'range']);

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--')) { out._.push(a); continue; }
    let key = a.slice(2), val;
    const eq = key.indexOf('=');
    if (eq !== -1) { val = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (BOOLEAN.has(key)) val = true;
    else {
      if (i + 1 >= argv.length) throw new Error(`--${key} needs a value`);
      val = argv[++i];
    }
    if (REPEATABLE.has(key)) (out[key] ||= []).push(val);
    else out[key] = val;
  }
  return out;
}

/** "k=v" → [k, parsed v]; v is JSON if it parses, else a string. */
export function parseKeyValue(s) {
  const i = s.indexOf('=');
  if (i <= 0) throw new Error(`expected key=value, got "${s}"`);
  const k = s.slice(0, i), raw = s.slice(i + 1);
  return [k, parseScalar(raw)];
}

export function parseScalar(raw) {
  try { return JSON.parse(raw); } catch { return raw; }
}

export function intArg(v, name, min = 0) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new Error(`--${name} must be an integer >= ${min}`);
  return n;
}

export function jsonArg(v, name) {
  if (v === undefined) return undefined;
  try { return JSON.parse(v); } catch (e) { throw new Error(`--${name} must be JSON: ${e.message}`); }
}

/** Merge --params JSON and repeated --param k=v. */
export function paramsFrom(args) {
  const params = { ...(jsonArg(args.params, 'params') || {}) };
  for (const kv of args.param || []) { const [k, v] = parseKeyValue(kv); params[k] = v; }
  return params;
}
