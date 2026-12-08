// play_* session manager: limits (docs/design.md §7) and per-call timeouts with worker.terminate().
import { Worker } from 'node:worker_threads';
import { randomBytes } from 'node:crypto';
import { projectParams } from '../core/project.js';

export const DEFAULT_LIMITS = { maxConcurrent: 4, idleTtlMs: 30 * 60 * 1000, maxStepsPerSession: 5000, maxSessionsPerServer: 100, callTimeoutMs: 10000 };
const WORKER_URL = new URL('./session-worker.js', import.meta.url);

export class SessionError extends Error {}

export function createSessionManager(project, limits = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const sessions = new Map();
  let created = 0, seq = 0;

  const close = (id) => {
    const s = sessions.get(id);
    if (!s) return;
    sessions.delete(id);
    s.worker.terminate();
  };
  const sweep = () => {
    const now = Date.now();
    for (const [id, s] of sessions) if (now - s.lastUsed > L.idleTtlMs) close(id);
  };
  const timer = setInterval(sweep, Math.min(60000, L.idleTtlMs));
  timer.unref();

  function call(s, msg) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const t = setTimeout(() => {
        s.worker.off('message', on);
        close(s.id);
        reject(new SessionError(`session ${s.id} timed out after ${L.callTimeoutMs} ms; worker terminated and session closed`));
      }, L.callTimeoutMs);
      const on = (m) => {
        if (m.id !== id) return;
        clearTimeout(t);
        s.worker.off('message', on);
        if (m.ok) resolve(m.value); else reject(new SessionError(m.error));
      };
      s.worker.on('message', on);
      s.worker.postMessage({ ...msg, id });
    });
  }

  function get(id) {
    sweep();
    const s = sessions.get(String(id));
    if (!s) throw new SessionError(`unknown or expired session: ${String(id).slice(0, 40)}`);
    s.lastUsed = Date.now();
    return s;
  }

  return {
    limits: L,
    get size() { return sessions.size; },
    get created() { return created; },
    async start({ seed, params, scenario }) {
      sweep();
      if (created >= L.maxSessionsPerServer) throw new SessionError(`session limit for this server reached (${L.maxSessionsPerServer}); restart the MCP server`);
      if (sessions.size >= L.maxConcurrent) throw new SessionError(`too many open sessions (${L.maxConcurrent}); call play_end on one first`);
      created++;
      const id = `s${created}-${randomBytes(3).toString('hex')}`;
      const worker = new Worker(WORKER_URL, {
        workerData: { adapterPath: project.adapterPath, adapterOptions: project.adapterOptions, policyDefs: {} },
        resourceLimits: { maxOldGenerationSizeMb: project.limits.maxOldGenerationSizeMb }
      });
      worker.on('error', () => close(id));
      const s = { id, worker, steps: 0, lastUsed: Date.now() };
      sessions.set(id, s);
      try {
        const v = await call(s, { op: 'start', seed: seed ?? `play-${created}`, params: projectParams(project, params), scenario });
        return { session: id, ...v };
      } catch (e) { close(id); throw e; }
    },
    async step(id, { actionId, page }) {
      const s = get(id);
      if (actionId !== undefined) {
        if (s.steps >= L.maxStepsPerSession) { close(s.id); throw new SessionError(`session ${s.id} reached ${L.maxStepsPerSession} steps and was closed`); }
        s.steps++;
      }
      return call(s, { op: 'step', actionId, page });
    },
    async end(id) {
      const s = get(id);
      try { return await call(s, { op: 'end' }); } finally { close(s.id); }
    },
    closeAll() { for (const id of [...sessions.keys()]) close(id); clearInterval(timer); }
  };
}
