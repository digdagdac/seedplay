'use strict';
// PROVISIONAL probe adapter for "작은 방송국" (vtuber-management-prototype), used only to produce the
// v0.1 demo report before milestone 4 lands. It loads the game's real rule modules READ-ONLY from
// SEEDPLAY_VTUBER_ROOT (nothing is copied into this repo, and the game repo is not modified).
//
// Params: until the game gets proper params injection (milestone 4), this probe applies a few
// params by temporarily overwriting fields of objects the game module exports (tiers, policies,
// live, staff, projects). Defaults are snapshotted at load and restored on every reset().
// Milestone 4 must replace this with real injection — see docs/adapter-vtuber-plan.md.
//
// Stage mapping per quarter: goal? → followup? → shop* (≤3 actions) → schedule → theme → concept →
// options → [core.start] → event → production? → live? → [settle + advance].
// The in-progress plan lives in an immutable `draft` inside the wrapper state until core.start().
const path = require('node:path');

const root = process.env.SEEDPLAY_VTUBER_ROOT;
if (!root) throw new Error('set SEEDPLAY_VTUBER_ROOT to the vtuber-management-prototype checkout');
const G = require(path.join(root, 'prototype', 'core.js'));

const SHOP_CAP = 3;
const ACTS = ['stream', 'train', 'charm', 'rest'];
const TOPICS = Object.keys(G.topics);
const CONCEPTS = Object.keys(G.concepts);
const BANDS = { low: 0.3, mid: 0.6, high: 0.9 };

function slotPlans() {
  const out = [];
  for (let a = 4; a >= 0; a--) for (let b = 4 - a; b >= 0; b--) for (let c = 4 - a - b; c >= 0; c--) out.push({ stream: a, train: b, charm: c, rest: 4 - a - b - c });
  return out;
}
const SLOT_PLANS = slotPlans(); // 35
const planKey = p => `s${p.stream}t${p.train}c${p.charm}r${p.rest}`;

// ---- params (probe-only override of exported constants) ----
const DEFAULTS = JSON.parse(JSON.stringify({ tiers: G.tiers, live: G.live, policies: G.policies, auto: G.auto }));
const paramsSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    tierCeilingScale: { type: 'number', minimum: 0.25, maximum: 4, default: 1, description: 'Scales TIERS[*].ceiling (fan growth room per career stage)' },
    tierNeedScale: { type: 'number', minimum: 0.25, maximum: 4, default: 1, description: 'Scales TIERS[*].need (fans needed for the leap stage)' },
    leapCostScale: { type: 'number', minimum: 0, maximum: 4, default: 1 },
    liveFans: { type: 'number', minimum: 0, maximum: 1, default: 0.05, description: 'LIVE.fans: per-broadcast fan bonus from the live minigame' },
    autoScore: { type: 'number', minimum: 0, maximum: 1, default: 0.5, description: 'AUTO.score: staff-delegated minigame score' }
  }
};
let applied = null;
function applyParams(p) {
  const key = JSON.stringify(p);
  if (applied === key) return;
  G.tiers.forEach((t, i) => {
    const d = DEFAULTS.tiers[i];
    t.ceiling = Math.round(d.ceiling * p.tierCeilingScale);
    t.need = Math.round(d.need * p.tierNeedScale);
    t.leapCost = Math.round(d.leapCost * p.leapCostScale);
  });
  G.live.fans = p.liveFans;
  G.auto.score = p.autoScore;
  applied = key;
}

// ---- spec ----
const spec = {
  protocol: 'seedplay/v0', id: 'vtuber-small-station', name: '작은 방송국 (probe)', version: `core-v${G.VERSION}-probe`,
  maxActions: 64, maxTurns: G.MAX_Q, maxDecisionsPerTurn: 20,
  stages: [
    { id: 'goal', label: 'Year goal' }, { id: 'followup', label: 'Follow-up offer' }, { id: 'shop', label: 'Gear / staff / projects (max 3)' },
    { id: 'schedule', label: '4 slots: presets (macro) or 35 combos', perTurn: true, maxActions: 41 },
    { id: 'theme', label: 'Broadcast topic', perTurn: true }, { id: 'concept', label: 'Broadcast concept', perTurn: true },
    { id: 'options', label: 'Ambitious × program × leap', maxActions: 8 }, { id: 'event', label: 'Event choice' },
    { id: 'production', label: 'Mid-production direction' }, { id: 'live', label: 'Live minigame (skill band model)' }
  ],
  stats: [{ id: 'fans', primary: true }, { id: 'cash' }, { id: 'health' }, { id: 'trust' }, { id: 'tier' }, { id: 'charm' }, { id: 'talk' }, { id: 'game' }, { id: 'song' }, { id: 'gear' }],
  endings: G.endings.map(e => ({ id: e.id, label: e.title.slice(0, 80), failure: ['bankrupt', 'burnout', 'independent'].includes(e.id) })),
  paramsSchema,
  metrics: { primary: 'fans', score: 'fans', stagnantDelta: 0.02, changeStages: ['schedule', 'theme', 'concept'], window: 4 },
  greedy: { objective: { fans: 1, cash: 1, trust: 5, health: 3 }, tagPriority: ['macro', 'stream', 'trend', 'fit'], maxBranch: 16 }
};

// ---- wrapper state: { g, draft, shopN, hired, fired, followupDone, goalDone } ----
const fresh = g => ({ g, draft: {}, shopN: 0, hired: [], fired: [], followupDone: false });

function settleForward(w) {
  // Advance through phases that need no decision; never mutates the input.
  let g = w.g, changed = false;
  for (let guard = 0; guard < 20; guard++) {
    if (g.ending) break;
    if (g.phase === 'production') {
      const ws = g.pending.workshop;
      if (ws.step === 3 && !ws.choice) break; // needs a decision
      g = ws.step < 6 ? G.productionTick(g) : G.launchProduction(g);
      changed = true; continue;
    }
    if (g.phase === 'result') { g = G.advance(g); return fresh(g); }
    break;
  }
  return changed ? { ...w, g } : w;
}

function shopActions(w) {
  const g = w.g, acts = [{ id: 'done', label: '쇼핑 끝', tags: ['done'] }];
  if (w.shopN >= SHOP_CAP) return acts;
  if (g.gear < G.gearCap(g) && g.cash >= G.gearPrice(g)) acts.push({ id: 'buy_gear', label: `장비 업그레이드 (${G.gearPrice(g)})`, tags: ['invest'] });
  const slots = G.tiers[g.tier].slots;
  for (const id of Object.keys(G.staff)) {
    if (!g.staff[id] && Object.keys(g.staff).length < slots && !w.fired.includes(id)) acts.push({ id: `hire:${id}`, label: `고용: ${G.staff[id].name}`, tags: ['staff'] });
    if (g.staff[id] && !w.hired.includes(id)) acts.push({ id: `fire:${id}`, label: `해고: ${G.staff[id].name}`, tags: ['staff'] });
  }
  for (const [id, pj] of Object.entries(G.projects)) if (!g.projects[id] && g.tier >= pj.tier && g.cash >= pj.price) acts.push({ id: `buy_project:${id}`, label: `프로젝트: ${pj.name} (${pj.price})`, tags: ['invest'] });
  return acts;
}

function programOk(g, topic, id) { try { G.programInfo(g, topic, id); return true; } catch { return false; } }

function decision(w) {
  const g = w.g, turn = g.q;
  if (g.ending) return null;
  if (g.phase === 'plan') {
    if (G.goalOpen(g)) return { stage: 'goal', turn, actions: G.yearGoals(g).map(id => ({ id, label: G.goals[id].name })), defaultActionId: G.yearGoals(g)[0] };
    const fu = !w.followupDone && G.followup(g);
    if (fu) {
      const acts = fu.options.filter(o => !(o.cost > 0 && g.cash < o.cost)).map(o => ({ id: o.id, label: o.label }));
      return { stage: 'followup', turn, prompt: fu.title, actions: [...acts, { id: 'skip', label: '나중에' }], defaultActionId: 'skip' };
    }
    if (!w.draft.shopDone) { const acts = shopActions(w); if (acts.length > 1) return { stage: 'shop', turn, actions: acts, defaultActionId: 'done' }; }
    const d = w.draft;
    if (!d.plan) {
      const macros = Object.entries(G.policies).map(([k, p]) => ({ id: `preset:${k}`, label: `운영 방침: ${p.name}`, macro: true, tags: p.plan.stream ? ['stream'] : ['rest'] }));
      return { stage: 'schedule', turn, actions: [...macros, ...SLOT_PLANS.map(p => ({ id: `slots:${planKey(p)}`, label: `방송${p.stream} 훈련${p.train} 관리${p.charm} 휴식${p.rest}`, tags: p.stream ? ['stream'] : [] }))], defaultActionId: 'preset:balance' };
    }
    if (d.plan.stream > 0 && !d.topic) {
      const trend = G.market(g).key;
      return { stage: 'theme', turn, actions: TOPICS.map(t => ({ id: t, label: G.topics[t] + (t === trend ? ' (유행)' : ''), tags: t === trend ? ['trend'] : [] })), defaultActionId: trend };
    }
    if (d.plan.stream > 0 && !d.concept) {
      return { stage: 'concept', turn, actions: CONCEPTS.map(c => ({ id: c, label: G.concepts[c], tags: G.fitOf(d.topic, c) >= 4 ? ['fit'] : [] })), defaultActionId: 'cozy' };
    }
    if (d.plan.stream > 0) {
      const progs = ['regular', ...Object.keys(G.programs).filter(id => programOk(g, d.topic, id))];
      const li = G.leapInfo(g), leapOk = li.open && g.cash >= li.cost;
      const acts = [];
      for (const prog of progs) for (const amb of [false, true]) for (const leap of leapOk ? [false, true] : [false]) {
        acts.push({ id: `${prog}${amb ? '+amb' : ''}${leap ? '+leap' : ''}`, label: `${prog === 'regular' ? '자유 기획' : G.programs[prog].name}${amb ? ' · 큰 기획' : ''}${leap ? ' · 도약 무대' : ''}` });
      }
      return { stage: 'options', turn, actions: acts, defaultActionId: 'regular' };
    }
    throw new Error('unreachable: no-stream plans start immediately');
  }
  if (g.phase === 'event') {
    const e = g.pending.event, stream = g.pending.plan.stream > 0, archive = stream && !!G.archiveTarget(g);
    const acts = e.options.flatMap(o => [{ id: o.id, label: o.label }, ...(archive ? [{ id: `${o.id}@archive`, label: `${o.label} · 지난 방송 편집` }] : [])]);
    return { stage: 'event', turn, prompt: e.title, actions: acts, defaultActionId: e.options[0].id };
  }
  if (g.phase === 'production') {
    const acts = Object.entries(G.workChoices).filter(([, c]) => !(c.cost > 0 && g.cash < c.cost)).map(([id, c]) => ({ id, label: c.name }));
    return { stage: 'production', turn, actions: acts, defaultActionId: 'delegate' };
  }
  if (g.phase === 'live') {
    const kind = g.pending.live.kind, ws = g.pending.workshop;
    const acts = Object.keys(BANDS).map(b => ({ id: `perform:${b}`, label: `직접 진행 (${b})` }));
    if (G.staffFor(g, kind)) acts.unshift({ id: 'delegate', label: '스태프에게 맡김' });
    if (ws && ws.cue && !ws.cueUsed) acts.push({ id: 'cue', label: '준비한 애드리브 사용' });
    acts.push({ id: 'skip', label: '미니게임 건너뛰기' });
    return { stage: 'live', turn, actions: acts, defaultActionId: 'perform:mid' };
  }
  throw new Error(`unexpected phase ${g.phase}`);
}

function liveInput(live, f) {
  const n = k => Math.round(f * k);
  if (live.kind === 'assist') return { hits: n(live.cues.length), wrong: 0 };
  if (live.kind === 'sing') { const m = live.notes.length; return { perfect: n(m * 0.6), good: n(m * 0.4), extra: 0 }; }
  if (Array.isArray(live.rounds)) { const rs = live.rounds.filter(r => live.kind !== 'aim' || r.answer === 'enemy'); return { hits: rs.slice(0, n(rs.length)).map(r => r.id), wrong: 0 }; }
  const toxic = live.chat.filter(c => c.kind === 'toxic'), good = live.chat.filter(c => c.kind === 'good');
  return { blocked: toxic.slice(0, n(toxic.length)).map(c => c.id), mentioned: good.slice(0, n(Math.min(3, good.length))).map(c => c.id) };
}

function start(w, d) {
  const plan = d.plan, stream = plan.stream > 0;
  const g = G.start(w.g, plan, stream ? d.topic : 'talk', !!d.ambitious, !!d.leap, stream ? d.concept : 'cozy', stream ? d.program : 'regular');
  return { state: settleForward({ ...w, g, draft: {} }), events: [{ id: `event:${g.pending.event.id}`, kind: 'event' }] };
}

function step(w, id) {
  const d = decision(w);
  if (!d || !d.actions.some(a => a.id === id)) throw new Error(`illegal action ${id} at ${d && d.stage}`);
  const g = w.g, finish = n => {
    const s = settleForward(n);
    if (s.g.ending) { const e = s.g.ending; const outcome = { id: e.id, failed: !!e.cause, ...(e.cause ? { cause: e.cause } : {}), score: s.g.fans }; return { state: s, terminal: true, outcome }; }
    return { state: s };
  };
  switch (d.stage) {
    case 'goal': return { state: { ...w, g: G.setGoal(g, id) } };
    case 'followup': return id === 'skip' ? { state: { ...w, followupDone: true } } : { state: { ...w, g: G.respondFollowup(g, id), followupDone: true } };
    case 'shop': {
      if (id === 'done') return { state: { ...w, draft: { ...w.draft, shopDone: true } } };
      const [kind, arg] = id.split(':');
      const n = kind === 'buy_gear' ? G.upgrade(g) : kind === 'hire' ? G.hire(g, arg) : kind === 'fire' ? G.fire(g, arg) : G.buyProject(g, arg);
      return { state: { ...w, g: n, shopN: w.shopN + 1, hired: kind === 'hire' ? [...w.hired, arg] : w.hired, fired: kind === 'fire' ? [...w.fired, arg] : w.fired } };
    }
    case 'schedule': {
      const plan = id.startsWith('preset:') ? { ...G.policies[id.slice(7)].plan } : { ...SLOT_PLANS.find(p => `slots:${planKey(p)}` === id) };
      const draft = { ...w.draft, plan };
      return plan.stream > 0 ? { state: { ...w, draft } } : start(w, draft);
    }
    case 'theme': return { state: { ...w, draft: { ...w.draft, topic: id } } };
    case 'concept': return { state: { ...w, draft: { ...w.draft, concept: id } } };
    case 'options': {
      const [program, ...flags] = id.split('+');
      return start(w, { ...w.draft, program, ambitious: flags.includes('amb'), leap: flags.includes('leap') });
    }
    case 'event': {
      const [choice, effort] = id.split('@');
      const n = g.pending.plan.stream > 0 ? G.beginProduction(g, choice, effort || 'next') : G.goLive(g, choice);
      return finish({ ...w, g: n });
    }
    case 'production': return finish({ ...w, g: G.chooseProduction(g, id) });
    case 'live': {
      if (id === 'cue') return { state: { ...w, g: G.usePreparedCue(g) } };
      const input = id === 'delegate' ? { auto: true } : id === 'skip' ? null : liveInput(g.pending.live, BANDS[id.split(':')[1]]);
      return finish({ ...w, g: G.finishLive(g, input) });
    }
  }
  throw new Error(`unhandled stage ${d.stage}`);
}

function observe(w) {
  const g = w.g;
  return { stats: { fans: g.fans, cash: g.cash, health: g.health, trust: g.trust, tier: g.tier, charm: g.charm, talk: g.skills.talk, game: g.skills.game, song: g.skills.song, gear: g.gear }, tags: [g.phase] };
}

module.exports = {
  describe: () => JSON.parse(JSON.stringify(spec)),
  reset(seed, params) {
    applyParams(params);
    return fresh(G.create('slots', seed));
  },
  // Probe limitation: params are module-global, so one process/worker must use one params set at a
  // time (true for run/sweep points). Real injection in milestone 4 removes this.
  decision,
  step,
  observe,
  outcome: w => (w.g.ending ? { id: w.g.ending.id, failed: !!w.g.ending.cause, score: w.g.fans } : null)
};
