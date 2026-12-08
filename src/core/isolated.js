// Run adapter code that is not an episode (load + describe(), doctor's strict random play) in a
// worker thread with a stall timeout, so an infinite loop in adapter code can be stopped with
// worker.terminate() instead of hanging the CLI or the MCP server's main thread.
// The worker sends heartbeats ({ beat }) to reset the timer; `timeoutMs` bounds the time between
// two heartbeats (load counts as the first interval).
import { Worker } from 'node:worker_threads';

const WORKER_URL = new URL('./isolated-worker.js', import.meta.url);

export class IsolationTimeout extends Error {
  constructor(message, last) { super(message); this.name = 'IsolationTimeout'; this.last = last; }
}

/**
 * @param {any} project loaded project
 * @param {{ op: string, [k: string]: any }} task
 * @param {{ timeoutMs?: number, what?: string, onBeat?: (beat: any) => void }} [opts]
 */
export function runIsolated(project, task, { timeoutMs = project.limits.episodeTimeoutMs, what = task.op, onBeat } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_URL, {
      workerData: { adapterPath: project.adapterPath, adapterOptions: project.adapterOptions, policyDefs: project.policies, task },
      resourceLimits: { maxOldGenerationSizeMb: project.limits.maxOldGenerationSizeMb }
    });
    let timer = null, settled = false, last = null;
    const finish = (fn, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      fn(v);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(reject, new IsolationTimeout(`${what}: adapter made no progress for ${timeoutMs} ms (infinite loop?); worker terminated`, last)), timeoutMs);
    };
    worker.on('message', (m) => {
      if (m.beat !== undefined) { last = m.beat; arm(); if (onBeat) onBeat(m.beat); return; }
      if (m.error) finish(reject, Object.assign(new Error(m.error.message), { name: m.error.name }));
      else finish(resolve, m.value);
    });
    worker.on('error', e => finish(reject, new Error(`${what}: worker crashed: ${e.code || e.name}: ${e.message}`)));
    worker.on('exit', code => finish(reject, new Error(`${what}: worker exited with code ${code}`)));
    arm();
  });
}

/** Load the adapter in a worker and return its normalized spec (describe() never runs on this thread). */
export function loadSpecIsolated(project, opts = {}) {
  return runIsolated(project, { op: 'spec' }, { what: 'load adapter / describe()', ...opts });
}
