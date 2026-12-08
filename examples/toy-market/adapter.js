// Lantern Market — a tiny night-market food stall sim. MIT, part of SeedPlay's examples.
// It exists to exercise every part of Sim Protocol v0: staged decisions, macro presets,
// a capped shop stage, random events, failure endings, and a param that plants a dominant strategy.
//
// One turn = one market night:  shop* -> plan -> menu (if selling) -> event (sometimes) -> settle.
// State is a plain JSON object and is never mutated: every transition returns a new object.

const DISHES = {
  noodle: { label: 'Noodle soup', price: 6, appeal: [1.2, 0.8, 1.0, 1.4] },
  dumpling: { label: 'Dumplings', price: 5, appeal: [1.0, 1.0, 1.1, 1.2] },
  tea: { label: 'Iced tea', price: 3, appeal: [1.1, 1.6, 1.0, 0.6] },
  skewer: { label: 'Grilled skewers', price: 7, appeal: [0.9, 1.1, 1.2, 0.8] }
};
const SLOTS = ['cook', 'sell', 'rest'];
const PRESETS = {
  steady: { label: 'Preset: steady night (cook, sell, rest)', plan: { cook: 1, sell: 1, rest: 1 } },
  rush: { label: 'Preset: rush (cook, sell, sell)', plan: { cook: 1, sell: 2, rest: 0 } },
  recover: { label: 'Preset: recover (cook, rest, rest)', plan: { cook: 1, sell: 0, rest: 2 } }
};
const EVENTS = {
  rain: { text: 'A sudden shower empties the street.', options: [
    { id: 'tarp', label: 'Put up a tarp (-8 cash, keep selling)', cash: -8 },
    { id: 'close', label: 'Close early (half sales, +10 stamina)', demand: 0.5, stamina: 10 }] },
  critic: { text: 'A food blogger is walking the stalls.', options: [
    { id: 'sample', label: 'Hand out free samples (-15 cash, +6 rep)', cash: -15, rep: 6 },
    { id: 'ignore', label: 'Keep the line moving (-2 rep)', rep: -2 }] },
  rival: { text: 'A new stall opens next door with the same menu.', options: [
    { id: 'pricewar', label: 'Cut prices tonight (-20 cash, +3 rep)', cash: -20, rep: 3 },
    { id: 'practice', label: 'Practice a signature recipe (+5 skill, -5 stamina)', skill: 5, stamina: -5 },
    { id: 'shrug', label: 'Shrug it off (demand x0.8)', demand: 0.8 }] },
  festival: { text: 'The lantern festival committee asks for vendors.', options: [
    { id: 'join', label: 'Join the festival (-25 cash, demand x1.4, +4 rep)', cash: -25, demand: 1.4, rep: 4 },
    { id: 'skip', label: 'Skip it' }] },
  inspector: { text: 'A health inspector drops by.', options: [
    { id: 'scrub', label: 'Scrub everything (-6 stamina, +2 rep)', stamina: -6, rep: 2 },
    { id: 'wing', label: 'Wing it (+0, small rep risk)', rep: -1 }] }
};
const EVENT_IDS = Object.keys(EVENTS);
const SHOP_CAP = 2; // purchases per turn; the shop stage always terminates
const SALARY = 15;

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const r1 = v => Math.round(v * 10) / 10;
function roll(seed, turn, channel) {
  let h = 2166136261;
  for (const c of `${seed}:${turn}:${channel}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** All multisets of `k` slots over SLOTS, as plans. */
function slotPlans(k = 3) {
  const out = [];
  for (let c = 0; c <= k; c++) for (let s = 0; s <= k - c; s++) out.push({ cook: c, sell: s, rest: k - c - s });
  return out;
}
const planId = p => `slots:c${p.cook}s${p.sell}r${p.rest}`;
const ovenPrice = s => 60 + s.oven * 40;
const season = s => Math.min(3, Math.floor(((s.turn - 1) / s.params.turns) * 4));

const spec = {
  protocol: 'seedplay/v0',
  id: 'lantern-market',
  name: 'Lantern Market (toy)',
  version: '1.0.0',
  maxActions: 64,
  maxTurns: 60,
  maxDecisionsPerTurn: 8,
  stages: [
    { id: 'shop', label: 'Buy or staff before the night (max 2 purchases)' },
    { id: 'plan', label: 'Three time slots: cook / sell / rest', perTurn: true },
    { id: 'menu', label: 'Tonight\'s dish', perTurn: true },
    { id: 'event', label: 'Something happens' }
  ],
  stats: [
    { id: 'rep', label: 'Reputation', primary: true },
    { id: 'cash', label: 'Cash' },
    { id: 'stamina', label: 'Stamina' },
    { id: 'skill', label: 'Cooking skill' },
    { id: 'oven', label: 'Oven level' }
  ],
  endings: [
    { id: 'legend', label: 'Legend of the night market' },
    { id: 'famous', label: 'Famous stall' },
    { id: 'regular', label: 'Neighbourhood regular' },
    { id: 'quiet', label: 'Quiet corner stall' },
    { id: 'bankrupt', label: 'Bankrupt', failure: true },
    { id: 'exhausted', label: 'Exhausted', failure: true }
  ],
  paramsSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      turns: { type: 'integer', minimum: 4, maximum: 60, default: 24 },
      startCash: { type: 'number', minimum: 0, maximum: 10000, default: 120 },
      dishFatigue: { type: 'number', minimum: 0, maximum: 0.5, default: 0.15, description: 'Demand loss per consecutive night with the same dish' },
      eventRate: { type: 'number', minimum: 0, maximum: 1, default: 0.35 },
      exploit: { type: 'boolean', default: false, description: 'Planted imbalance: skewers ignore fatigue and sell at a premium' }
    }
  },
  scenarioSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { cash: { type: 'number' }, rep: { type: 'number' }, oven: { type: 'integer', minimum: 0, maximum: 3 }, turn: { type: 'integer', minimum: 1 } }
  },
  metrics: { primary: 'rep', score: 'rep', stagnantDelta: 0.02, changeStages: ['plan', 'menu'], window: 4 },
  greedy: { objective: { rep: 1, cash: 0.05 }, tagPriority: ['macro', 'sell', 'menu'], maxBranch: 16 }
};

function reset(seed, params, scenario) {
  const p = { turns: 24, startCash: 120, dishFatigue: 0.15, eventRate: 0.35, exploit: false, ...(params || {}) };
  const s = { seed, params: p, turn: 1, phase: 'shop', cash: p.startCash, rep: 10, stamina: 80, skill: 20, oven: 0,
    helper: false, hiredTurn: 0, firedTurn: 0, shopCount: 0, draft: null, lastDish: null, streak: 0,
    negTurns: 0, collapses: 0, outcome: null, seenEvents: [] };
  return scenario ? { ...s, ...scenario } : s;
}

function shopActions(s) {
  const acts = [{ id: 'done', label: 'Open the stall', tags: ['done'] }];
  if (s.oven < 3 && s.cash >= ovenPrice(s)) acts.push({ id: 'buy_oven', label: `Upgrade oven (${ovenPrice(s)})`, tags: ['invest'] });
  if (!s.helper && s.firedTurn !== s.turn) acts.push({ id: 'hire_helper', label: `Hire a helper (${SALARY}/night)`, tags: ['staff'] });
  if (s.helper && s.hiredTurn !== s.turn) acts.push({ id: 'fire_helper', label: 'Let the helper go', tags: ['staff'] });
  return acts;
}

function decision(s) {
  if (s.outcome) return null;
  const turn = s.turn;
  if (s.phase === 'shop') {
    return { stage: 'shop', turn, actions: shopActions(s), defaultActionId: 'done' };
  }
  if (s.phase === 'plan') {
    const actions = [
      ...Object.entries(PRESETS).map(([k, v]) => ({ id: `preset:${k}`, label: v.label, macro: true, tags: v.plan.sell ? ['sell'] : ['rest'] })),
      ...slotPlans().map(p => ({ id: planId(p), label: `cook ${p.cook} / sell ${p.sell} / rest ${p.rest}`, tags: p.sell ? ['sell'] : ['rest'] }))
    ];
    return { stage: 'plan', turn, actions, defaultActionId: 'preset:steady' };
  }
  if (s.phase === 'menu') {
    return { stage: 'menu', turn, actions: Object.entries(DISHES).map(([k, d]) => ({ id: k, label: d.label, tags: ['menu'] })), defaultActionId: s.lastDish && s.lastDish !== 'noodle' ? 'noodle' : 'dumpling' };
  }
  if (s.phase === 'event') {
    const ev = EVENTS[s.draft.event];
    return { stage: 'event', turn, prompt: ev.text, actions: ev.options.map(o => ({ id: o.id, label: o.label })), defaultActionId: ev.options[0].id };
  }
  throw new Error(`bad phase ${s.phase}`);
}

function afterPlanning(s, draft) {
  // Decide whether an event interrupts tonight, then settle when nothing is pending.
  const hit = roll(s.seed, s.turn, 'event') < s.params.eventRate;
  if (hit && !draft.event) {
    const ev = EVENT_IDS[Math.floor(roll(s.seed, s.turn, 'event-pick') * EVENT_IDS.length)];
    return { state: { ...s, phase: 'event', draft: { ...draft, event: ev } }, events: [{ id: `event:${ev}`, kind: 'event', text: EVENTS[ev].text }] };
  }
  return settle(s, draft);
}

function step(s, actionId) {
  const d = decision(s);
  if (!d || !d.actions.some(a => a.id === actionId)) throw new Error(`illegal action ${actionId}`);
  if (s.phase === 'shop') {
    if (actionId === 'done') return { state: { ...s, phase: 'plan' } };
    let n = { ...s, shopCount: s.shopCount + 1 };
    if (actionId === 'buy_oven') n = { ...n, cash: n.cash - ovenPrice(s), oven: n.oven + 1 };
    if (actionId === 'hire_helper') n = { ...n, helper: true, hiredTurn: s.turn };
    if (actionId === 'fire_helper') n = { ...n, helper: false, firedTurn: s.turn, rep: n.rep - 1 };
    if (n.shopCount >= SHOP_CAP) n = { ...n, phase: 'plan' };
    return { state: n };
  }
  if (s.phase === 'plan') {
    const plan = actionId.startsWith('preset:') ? PRESETS[actionId.slice(7)].plan : slotPlans().find(p => planId(p) === actionId);
    const draft = { plan: { ...plan }, dish: null, event: null, choice: null };
    if (plan.sell > 0) return { state: { ...s, phase: 'menu', draft } };
    return afterPlanning(s, draft);
  }
  if (s.phase === 'menu') return afterPlanning(s, { ...s.draft, dish: actionId });
  if (s.phase === 'event') return settle(s, { ...s.draft, choice: actionId });
  throw new Error(`bad phase ${s.phase}`);
}

function settle(s, draft) {
  const p = s.params, plan = draft.plan;
  const opt = draft.event ? EVENTS[draft.event].options.find(o => o.id === draft.choice) : {};
  const dish = draft.dish;
  const streak = dish && dish === s.lastDish ? s.streak + 1 : dish ? 1 : 0;
  const exploitDish = p.exploit && dish === 'skewer';
  const fatigue = exploitDish ? 1.8 :Math.max(0.3, 1 - p.dishFatigue * (streak - 1));
  const quality = 0.6 + s.skill / 100 + s.oven * 0.1;
  const stock = 8 + plan.cook * (12 + s.oven * 6 + s.skill * 0.1) + (s.helper ? 6 : 0);
  const noise = 0.85 + roll(s.seed, s.turn, 'crowd') * 0.3;
  const demand = dish ? plan.sell * (14 + s.rep * 0.6) * DISHES[dish].appeal[season(s)] * fatigue * quality * noise * (opt.demand ?? 1) : 0;
  const sold = Math.floor(Math.min(stock, demand));
  const price = dish ? DISHES[dish].price * (exploitDish ? 1.6 : 1) : 0;
  const income = sold * price;
  const upkeep = 10 + s.oven * 4 + (s.helper ? SALARY : 0);
  const effort = (plan.cook * 9 + plan.sell * 11) * (s.helper ? 0.6 : 1);
  let stamina = clamp(s.stamina - effort + plan.rest * 16 + (opt.stamina ?? 0));
  let rep = clamp(s.rep + (sold / 12) * quality - 1.5 + (opt.rep ?? 0) - (streak >= 3 && !exploitDish ? 1 : 0));
  const skill = clamp(s.skill + plan.cook * 1.5 + (opt.skill ?? 0));
  const cash = r1(s.cash + income - upkeep + (opt.cash ?? 0));
  let collapses = s.collapses;
  const events = [];
  if (stamina <= 0) { collapses++; stamina = 30; rep = clamp(rep - 8); events.push({ id: 'collapse', kind: 'warning', text: 'Collapsed from overwork.' }); }
  const negTurns = cash < 0 ? s.negTurns + 1 : 0;
  let n = { ...s, cash, rep: r1(rep), stamina: r1(stamina), skill: r1(skill), collapses, negTurns,
    lastDish: dish ?? s.lastDish, streak: dish ? streak : s.streak, draft: null, shopCount: 0,
    seenEvents: draft.event && !s.seenEvents.includes(draft.event) ? [...s.seenEvents, draft.event] : s.seenEvents };
  let outcome = null;
  if (negTurns >= 2) outcome = { id: 'bankrupt', failed: true, cause: 'bankrupt' };
  else if (collapses >= 2) outcome = { id: 'exhausted', failed: true, cause: 'exhausted' };
  else if (s.turn >= p.turns) outcome = { id: n.rep >= 90 ? 'legend' : n.rep >= 60 ? 'famous' : n.rep >= 30 ? 'regular' : 'quiet', failed: false };
  if (outcome) {
    outcome = { ...outcome, score: n.rep };
    return { state: { ...n, outcome, phase: 'end' }, events, terminal: true, outcome };
  }
  n = { ...n, turn: s.turn + 1, phase: 'shop' };
  return { state: n, events };
}

function observe(s) {
  return { stats: { rep: s.rep, cash: s.cash, stamina: s.stamina, skill: s.skill, oven: s.oven }, tags: [s.phase, s.lastDish ? `dish:${s.lastDish}` : 'dish:none'] };
}

const outcome = s => s.outcome;

const adapter = { describe: () => structuredClone(spec), reset, decision, step, observe, outcome };
export default adapter;
export { DISHES, PRESETS, EVENTS, SHOP_CAP, slotPlans };
