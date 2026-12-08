// Batch runner: seeds × policies → episode records, in-process or on a worker_threads pool.
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import { createEngine } from './engine.js';
import { loadSpecIsolated } from './isolated.js';
import { runEpisode } from './episode.js';
import { projectParams } from './project.js';
import { resolveParams, resolveScenario } from '../protocol/checks.js';

const WORKER_URL = new URL('./worker.js', import.meta.url);

/** Expand a seed spec into a list of seed strings. */
export function expandSeeds(seeds, defaults = {}) {
  if (Array.isArray(seeds)) return { list: seeds.map(String), desc: { list: seeds.map(String) } };
  const prefix = seeds?.prefix ?? defaults.seedPrefix ?? 'seed-';
  const from = seeds?.from ?? 1;
  const count = seeds?.count ?? defaults.seeds ?? 100;
  if (!Number.isInteger(from) || !Number.isInteger(count) || count < 1) throw new Error('seeds: from/count must be integers, count >= 1');
  const list = Array.from({ length: count }, (_, i) => `${prefix}${from + i}`);
  return { list, desc: { prefix, from, count } };
}

/**
 * Run a batch.
 * @param {ReturnType<import('./project.js').loadProject>} project
 * @param {{ policies?: string[], seeds?: any, params?: any, scenario?: any, workers?: number, timeoutMs?: number, maxSteps?: number, trace?: boolean, engine?: any, spec?: any, onProgress?: (done:number,total:number)=>void }} [opts]
 * @returns {Promise<{ spec: any, params: any, scenario: any, policies: string[], seeds: any, records: any[], timing: any }>}
 */
export async function runBatch(project, opts = {}) {
  const t0 = performance.now();
  const requested = opts.workers ?? Math.max(1, Math.min(os.availableParallelism() - 1, 8));
  const timeoutMs = opts.timeoutMs || project.limits.episodeTimeoutMs;
  // workers: 0 runs adapter code in-process (fast, for tests/debugging) and is NOT protected against
  // infinite loops. Otherwise describe() runs in an isolated worker with the episode timeout.
  let engine = null, spec;
  if (requested === 0) { engine = opts.engine || await createEngine({ adapterPath: project.adapterPath, adapterOptions: project.adapterOptions, policyDefs: project.policies }); spec = engine.spec; }
  else spec = opts.spec || opts.engine?.spec || await loadSpecIsolated(project, { timeoutMs });
  const policies = opts.policies?.length ? opts.policies : project.defaults.policies;
  for (const p of policies) if (!project.policies[p]) throw new Error(`unknown policy: ${p} (known: ${Object.keys(project.policies).join(', ')})`);
  const params = resolveParams(spec, projectParams(project, opts.params));
  const scenario = resolveScenario(spec, opts.scenario);
  const { list: seedList, desc: seedDesc } = expandSeeds(opts.seeds, project.defaults);
  if (seedList.length > project.limits.maxSeeds) throw new Error(`too many seeds: ${seedList.length} > limits.maxSeeds ${project.limits.maxSeeds}`);
  const maxSteps = opts.maxSteps || project.limits.maxSteps;
  const jobs = [];
  for (const policy of policies) for (const seed of seedList) jobs.push({ id: jobs.length, policy, seed, params, scenario, maxSteps, trace: !!opts.trace });

  const workers = Math.max(0, Math.min(requested, jobs.length));

  const records = new Array(jobs.length);
  let done = 0;
  const progress = () => { done++; if (opts.onProgress) opts.onProgress(done, jobs.length); };

  if (workers === 0) {
    for (const job of jobs) {
      const policy = await engine.policy(job.policy);
      records[job.id] = runEpisode({ adapter: engine.adapter, spec, seed: job.seed, params, scenario, policy, maxSteps, trace: job.trace });
      progress();
    }
  } else {
    await runPool({ project, jobs, records, workers, timeoutMs, onDone: progress });
  }
  return {
    spec, params, scenario, policies, seeds: seedDesc, records,
    timing: { ms: Math.round(performance.now() - t0), workers, episodes: jobs.length }
  };
}

/** worker_threads pool with a per-episode timeout enforced by worker.terminate(). */
export function runPool({ project, jobs, records, workers, timeoutMs, onDone = () => {} }) {
  const workerData = { adapterPath: project.adapterPath, adapterOptions: project.adapterOptions, policyDefs: project.policies };
  const resourceLimits = { maxOldGenerationSizeMb: project.limits.maxOldGenerationSizeMb };
  return new Promise((resolve, reject) => {
    let next = 0, finished = 0, failed = false;
    const slots = new Set();

    const fail = (err) => {
      if (failed) return;
      failed = true;
      for (const s of slots) { clearTimeout(s.timer); s.worker.terminate(); }
      reject(err);
    };
    const complete = (slot, job, rec) => {
      clearTimeout(slot.timer);
      slot.job = null;
      records[job.id] = rec;
      finished++;
      onDone();
      if (finished === jobs.length) {
        for (const s of slots) s.worker.terminate();
        resolve();
      } else feed(slot);
    };
    const errorRecord = (job, error) => ({ seed: job.seed, policy: job.policy, ok: false, error, outcome: null, score: null, steps: 0, decisions: 0, turns: 0, turnStats: [], choices: [], events: [], finalStats: null, traceHash: '', maxActions: 0, maxDecisionsInTurn: 0 });

    function spawn() {
      const slot = { worker: new Worker(WORKER_URL, { workerData, resourceLimits }), job: null, timer: null, dead: false };
      slots.add(slot);
      slot.worker.on('message', (msg) => {
        if (!slot.job || msg.id !== slot.job.id) return;
        if (msg.fatal) return fail(new Error(msg.fatal));
        complete(slot, slot.job, msg.rec);
      });
      slot.worker.on('error', (e) => {
        if (failed || slot.dead) return;
        slot.dead = true;
        slots.delete(slot);
        const job = slot.job;
        if (!job) return fail(e);
        clearTimeout(slot.timer);
        records[job.id] = errorRecord(job, `worker crashed: ${e.code || e.name}: ${e.message}`);
        finished++; onDone();
        if (finished === jobs.length) { for (const s of slots) s.worker.terminate(); resolve(); } else feed(spawn());
      });
      slot.worker.on('exit', () => { slot.dead = true; slots.delete(slot); });
      return slot;
    }
    function feed(slot) {
      if (failed || next >= jobs.length) return;
      const job = jobs[next++];
      slot.job = job;
      slot.timer = setTimeout(() => {
        // Runaway episode (e.g. an infinite loop in adapter code): kill the thread, record, replace it.
        slot.dead = true;
        slots.delete(slot);
        slot.worker.terminate();
        records[job.id] = errorRecord(job, `timeout: episode exceeded ${timeoutMs} ms; worker terminated`);
        finished++; onDone();
        if (finished === jobs.length) { for (const s of slots) s.worker.terminate(); resolve(); } else feed(spawn());
      }, timeoutMs);
      slot.worker.postMessage(job);
    }
    for (let i = 0; i < workers; i++) feed(spawn());
  });
}
