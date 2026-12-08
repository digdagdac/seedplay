'use strict';
// Scripted personas for the VTuber probe.
//  careful: the game's own test bot (verify-core.cjs `careful`): game topic, base plan, rest when health < 45,
//           first event option, mini-game skipped, delegate production.
//  trend:   follows the market trend with the best-fitting concept, invests in gear and staff.
const BASE = 'slots:s2t1c0r1', RECOVER = 'slots:s1t0c0r3';

function careful({ decision: d, state }) {
  const ids = d.actions.map(a => a.id);
  switch (d.stage) {
    case 'goal': return ids[0];
    case 'followup': return 'skip';
    case 'shop': return 'done';
    case 'schedule': return state.g.health < 45 ? RECOVER : BASE;
    case 'theme': return 'game';
    case 'concept': return 'cozy';
    case 'options': return 'regular';
    case 'event': return d.defaultActionId;
    case 'production': return 'delegate';
    case 'live': return 'skip';
    default: return d.defaultActionId ?? ids[0];
  }
}

function trend({ decision: d, state, params }) {
  const ids = d.actions.map(a => a.id), g = state.g;
  switch (d.stage) {
    case 'goal': return ids.includes('leap') ? 'leap' : ids[0];
    case 'followup': return ids.find(i => i !== 'skip' && i !== 'decline') || 'skip';
    case 'shop': {
      if (ids.includes('buy_gear') && g.cash > 200) return 'buy_gear';
      const hire = ['hire:sales', 'hire:trainer', 'hire:editor'].find(h => ids.includes(h));
      if (hire && g.cash > 300) return hire;
      return 'done';
    }
    case 'schedule': return g.health < 40 ? 'preset:recover' : `preset:${params.preset || 'balance'}`;
    case 'theme': return d.defaultActionId; // market trend
    case 'concept': return (d.actions.find(a => (a.tags || []).includes('fit')) || d.actions[0]).id;
    case 'options': return ids.find(i => i.includes('+leap') && !i.includes('+amb')) || ids.find(i => i !== 'regular' && !i.includes('+')) || 'regular';
    case 'event': return d.defaultActionId;
    case 'production': return ids.includes('practice') ? 'practice' : 'delegate';
    case 'live': return ids.includes('cue') ? 'cue' : ids.includes('delegate') ? 'delegate' : 'perform:mid';
    default: return d.defaultActionId ?? ids[0];
  }
}

module.exports = {
  createPolicy(params) { return { choose: ctx => (params.persona === 'trend' ? trend : careful)({ ...ctx, params }) }; }
};
