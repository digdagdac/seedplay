// Protocol checks shared by the runner (cheap) and doctor (strict).
import { readFileSync } from 'node:fs';
import { validate, formatErrors, applyDefaults } from './validate.js';

export const PROTOCOL = 'seedplay/v0';
export const MAX_ACTIONS_LIMIT = 64;
export const LABEL_MAX = 80;

export const schema = JSON.parse(readFileSync(new URL('./sim-protocol-v0.schema.json', import.meta.url), 'utf8'));
const def = name => ({ $ref: `#/$defs/${name}` });
const check = (name, value) => validate(def(name), value, { root: schema });

export class ProtocolError extends Error {
  constructor(message, details) { super(message); this.name = 'ProtocolError'; this.details = details; }
}

const ADAPTER_METHODS = ['describe', 'reset', 'decision', 'step', 'observe'];

/** Throws unless `adapter` has every required method. */
export function assertAdapterShape(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new ProtocolError('adapter module must export an adapter object');
  const missing = ADAPTER_METHODS.filter(m => typeof adapter[m] !== 'function');
  if (missing.length) throw new ProtocolError(`adapter is missing method(s): ${missing.join(', ')}`);
}

/** Validates and normalizes a GameSpec (fills defaults). Throws ProtocolError. */
export function normalizeSpec(raw) {
  const errors = check('GameSpec', raw);
  if (errors.length) throw new ProtocolError(`invalid GameSpec: ${formatErrors(errors)}`, errors);
  const spec = structuredClone(raw);
  spec.maxActions = spec.maxActions ?? MAX_ACTIONS_LIMIT;
  spec.maxDecisionsPerTurn = spec.maxDecisionsPerTurn ?? 64;
  spec.maxStepsPerEpisode = spec.maxStepsPerEpisode ?? 100000;
  spec.paramsSchema = spec.paramsSchema ?? { type: 'object', additionalProperties: false, properties: {} };
  spec.endings = spec.endings ?? [];
  const statIds = spec.stats.map(s => s.id);
  const primary = spec.stats.find(s => s.primary)?.id ?? statIds[0];
  spec.metrics = { primary, score: primary, stagnantDelta: 0.01, window: 4, changeStages: spec.stages.filter(s => s.perTurn).map(s => s.id), ...(spec.metrics || {}) };
  spec.greedy = { objective: { [primary]: 1 }, tagPriority: ['macro'], maxBranch: 16, ...(spec.greedy || {}) };
  const ids = new Set();
  for (const st of spec.stages) {
    if (ids.has(st.id)) throw new ProtocolError(`duplicate stage id: ${st.id}`);
    ids.add(st.id);
  }
  for (const k of Object.keys(spec.greedy.objective)) {
    if (!statIds.includes(k)) throw new ProtocolError(`greedy.objective references unknown stat: ${k}`);
  }
  if (spec.metrics.score !== 'outcome.score' && !statIds.includes(spec.metrics.score)) throw new ProtocolError(`metrics.score references unknown stat: ${spec.metrics.score}`);
  return spec;
}

/** Validates params against spec.paramsSchema after applying defaults. Returns the params or throws. */
export function resolveParams(spec, params) {
  const merged = applyDefaults(spec.paramsSchema, params || {});
  const errors = validate(spec.paramsSchema, merged);
  if (errors.length) throw new ProtocolError(`invalid params: ${formatErrors(errors)}`, errors);
  return merged;
}

export function resolveScenario(spec, scenario) {
  if (scenario == null) return undefined;
  if (!spec.scenarioSchema) throw new ProtocolError('this game does not accept a scenario');
  const errors = validate(spec.scenarioSchema, scenario);
  if (errors.length) throw new ProtocolError(`invalid scenario: ${formatErrors(errors)}`, errors);
  return scenario;
}

/** Cheap per-decision checks used on every decision during runs. Returns an error string or null. */
export function quickDecisionError(d, spec) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.actions)) return 'decision must be an object with an actions array';
  if (d.actions.length === 0) return `stage ${d.stage}: decision has no actions`;
  const cap = Math.min(spec.maxActions, spec._stageCaps?.[d.stage] ?? Infinity);
  if (d.actions.length > cap) return `stage ${d.stage}: ${d.actions.length} actions exceeds maxActions ${cap}`;
  return null;
}

/** Strict decision check used by doctor. Returns an array of error strings. */
export function strictDecisionErrors(d, spec) {
  const out = check('Decision', d).map(e => `${e.path}: ${e.message}`);
  if (out.length) return out;
  const q = quickDecisionError(d, spec);
  if (q) out.push(q);
  if (!spec.stages.some(s => s.id === d.stage)) out.push(`unknown stage: ${d.stage}`);
  const seen = new Set();
  for (const a of d.actions) {
    if (seen.has(a.id)) out.push(`stage ${d.stage}: duplicate action id ${a.id}`);
    seen.add(a.id);
  }
  if (d.defaultActionId !== undefined && !seen.has(d.defaultActionId)) out.push(`stage ${d.stage}: defaultActionId ${d.defaultActionId} is not in actions`);
  return out;
}

export const stepResultErrors = r => check('StepResult', r).map(e => `${e.path}: ${e.message}`);
export const observationErrors = o => check('Observation', o).map(e => `${e.path}: ${e.message}`);
export const outcomeErrors = o => check('Outcome', o).map(e => `${e.path}: ${e.message}`);

/** Attach per-stage caps for fast lookup. */
export function withStageCaps(spec) {
  spec._stageCaps = Object.fromEntries(spec.stages.filter(s => s.maxActions).map(s => [s.id, s.maxActions]));
  return spec;
}
