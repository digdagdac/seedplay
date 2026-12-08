// Project config: `seedplay.config.json` read only from the --project root.
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot, resolveExisting, PathError } from './paths.js';
import { validate, formatErrors } from '../protocol/validate.js';

export const CONFIG_FILE = 'seedplay.config.json';

const configSchema = {
  type: 'object',
  required: ['adapter'],
  additionalProperties: false,
  properties: {
    $schema: { type: 'string' },
    adapter: { type: 'string', minLength: 1 },
    adapterOptions: { type: 'object' },
    policies: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        required: ['type'],
        additionalProperties: false,
        properties: {
          type: { enum: ['random', 'scripted', 'greedy'] },
          module: { type: 'string' },
          params: { type: 'object' },
          variant: { enum: ['all', 'macro'] },
          objective: { type: 'object', additionalProperties: { type: 'number' } },
          maxBranch: { type: 'integer', minimum: 1, maximum: 64 },
          description: { type: 'string', maxLength: 200 }
        }
      }
    },
    defaults: {
      type: 'object',
      additionalProperties: false,
      properties: {
        policies: { type: 'array', items: { type: 'string' } },
        seeds: { type: 'integer', minimum: 1 },
        seedPrefix: { type: 'string', maxLength: 32 },
        params: { type: 'object' }
      }
    },
    limits: {
      type: 'object',
      additionalProperties: false,
      properties: {
        episodeTimeoutMs: { type: 'integer', minimum: 100 },
        maxOldGenerationSizeMb: { type: 'integer', minimum: 32 },
        maxSeeds: { type: 'integer', minimum: 1 },
        maxSteps: { type: 'integer', minimum: 1 }
      }
    }
  }
};

/**
 * Effective params for every entry point (run, sweep, doctor, MCP run_batch/sweep/play_start):
 * schema defaults < project `defaults.params` < per-call overrides, merged per top-level key.
 * Callers pass the result through `resolveParams` which fills schema defaults and validates.
 */
export function projectParams(project, overrides) {
  return { ...(project.defaults.params || {}), ...(overrides || {}) };
}

export const BUILTIN_POLICIES = {
  random: { type: 'random', description: 'Uniform random over the listed actions (seeded).' },
  greedy: { type: 'greedy', variant: 'all', description: 'One-turn lookahead: roll each branch to the end of the turn, pick the best objective.' },
  'greedy:macro': { type: 'greedy', variant: 'macro', description: 'Greedy, evaluating only macro actions where a stage offers them.' }
};

/**
 * Load a project. Every path in the config must resolve (realpath) inside the project root.
 * @returns {{ root: string, configPath: string, config: any, adapterPath: string, policies: Record<string, any>, limits: any, defaults: any }}
 */
export function loadProject(dir = '.') {
  const root = projectRoot(dir);
  const configPath = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(configPath)) throw new PathError(`no ${CONFIG_FILE} in project root ${root}`);
  if (fs.lstatSync(configPath).isSymbolicLink()) throw new PathError(`${CONFIG_FILE} must not be a symlink`);
  let config;
  try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) { throw new Error(`cannot parse ${CONFIG_FILE}: ${e.message}`); }
  const errors = validate(configSchema, config);
  if (errors.length) throw new Error(`invalid ${CONFIG_FILE}: ${formatErrors(errors)}`);

  const adapterPath = resolveExisting(root, config.adapter, 'adapter');
  const policies = {};
  for (const [name, def] of Object.entries(BUILTIN_POLICIES)) policies[name] = { name, ...def };
  for (const [name, def] of Object.entries(config.policies || {})) {
    if (!/^[A-Za-z0-9_.:\-]{1,48}$/.test(name)) throw new Error(`invalid policy name: ${name}`);
    const p = { name, ...def };
    if (def.type === 'scripted') {
      if (!def.module) throw new Error(`policy ${name}: scripted policies need "module"`);
      p.modulePath = resolveExisting(root, def.module, `policy ${name}`);
    }
    policies[name] = p;
  }
  const limits = { episodeTimeoutMs: 60000, maxOldGenerationSizeMb: 1024, maxSeeds: 100000, ...(config.limits || {}) };
  const defaults = { policies: ['random', 'greedy'], seeds: 100, seedPrefix: 'seed-', params: {}, ...(config.defaults || {}) };
  for (const n of defaults.policies) if (!policies[n]) throw new Error(`defaults.policies: unknown policy ${n}`);
  return { root, configPath, config, adapterPath, adapterOptions: config.adapterOptions || {}, policies, limits, defaults };
}
