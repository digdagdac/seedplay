// One play_* session per worker thread, so a hung adapter call can be stopped with terminate().
import { parentPort, workerData } from 'node:worker_threads';
import { createEngine } from '../core/engine.js';
import { resolveParams, resolveScenario, quickDecisionError } from '../protocol/checks.js';

export const PAGE_SIZE = 20;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

const enginePromise = createEngine(workerData);
enginePromise.catch(() => {});
let S = null; // { engine, state, seed, params, steps, trace, events, outcome, turn }

function ordered(d) {
  return [...d.actions.filter(a => a.macro), ...d.actions.filter(a => !a.macro)];
}

function view(page = 0) {
  const { engine } = S;
  const obs = engine.adapter.observe(S.state);
  const statIds = engine.spec.stats.map(s => s.id);
  const stats = {};
  for (const k of statIds.slice(0, 10)) if (Number.isFinite(obs.stats[k])) stats[k] = Math.round(obs.stats[k] * 100) / 100;
  const base = { step: S.steps, stats, recentEvents: S.events.slice(-5) };
  if (S.outcome) return { ...base, terminal: true, outcome: S.outcome };
  const d = engine.adapter.decision(S.state);
  if (!d) {
    S.outcome = (engine.adapter.outcome && engine.adapter.outcome(S.state)) || { id: 'end' };
    return { ...base, terminal: true, outcome: S.outcome };
  }
  const err = quickDecisionError(d, engine.spec);
  if (err) throw new Error(`protocol: ${err}`);
  const all = ordered(d);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page | 0), pages - 1);
  return {
    ...base, turn: d.turn, stage: d.stage,
    game: { prompt: d.prompt ? clip(d.prompt, 300) : undefined },
    actions: all.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE).map(a => ({ id: a.id, label: clip(a.label, 80), ...(a.macro ? { macro: true } : {}) })),
    page: { index: p, count: pages, totalActions: all.length },
    ...(d.defaultActionId ? { defaultActionId: d.defaultActionId } : {})
  };
}

async function handle(msg) {
  if (msg.op === 'start') {
    const engine = await enginePromise;
    const params = resolveParams(engine.spec, msg.params || {});
    const scenario = resolveScenario(engine.spec, msg.scenario);
    S = { engine, seed: String(msg.seed), params, state: engine.adapter.reset(String(msg.seed), params, scenario), steps: 0, trace: [], events: [], outcome: null };
    return { game: engine.spec.id, seed: S.seed, params, view: view(0) };
  }
  if (!S) throw new Error('session not started');
  if (msg.op === 'step') {
    if (msg.actionId === undefined) return { view: view(msg.page || 0) };
    if (S.outcome) throw new Error('episode is over; call play_end');
    const d = S.engine.adapter.decision(S.state);
    if (!d) throw new Error('episode is over; call play_end');
    const action = d.actions.find(a => a.id === msg.actionId);
    if (!action) throw new Error(`unknown action "${clip(msg.actionId, 64)}" at stage ${d.stage}; list actions with play_step {page}`);
    const r = S.engine.adapter.step(S.state, action.id);
    S.steps++;
    const evs = (Array.isArray(r.events) ? r.events : []).filter(e => e && e.id);
    S.trace.push({ turn: d.turn, stage: d.stage, actionId: action.id, label: clip(action.label, 80), nActions: d.actions.length, events: evs.map(e => String(e.id)).slice(0, 8) });
    for (const e of evs) S.events.push({ turn: d.turn, id: clip(e.id, 64), ...(e.text ? { text: clip(e.text, 160) } : {}) });
    S.events = S.events.slice(-20);
    S.state = r.state;
    if (r.terminal) S.outcome = r.outcome || (S.engine.adapter.outcome && S.engine.adapter.outcome(S.state)) || { id: 'end' };
    return { view: view(0) };
  }
  if (msg.op === 'end') {
    const obs = S.engine.adapter.observe(S.state);
    return { game: S.engine.spec.id, seed: S.seed, params: S.params, steps: S.steps, outcome: S.outcome, finalStats: obs.stats, trace: S.trace };
  }
  throw new Error(`bad op ${msg.op}`);
}

parentPort.on('message', async (msg) => {
  try { parentPort.postMessage({ id: msg.id, ok: true, value: await handle(msg) }); }
  catch (e) { parentPort.postMessage({ id: msg.id, ok: false, error: e.message }); }
});
