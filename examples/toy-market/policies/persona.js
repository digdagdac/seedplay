// Scripted persona for Lantern Market. Persona knobs come from seedplay.config.json "params".
const ROTATION = ['noodle', 'dumpling', 'tea', 'skewer'];

export function choose({ decision, state, params }) {
  const ids = decision.actions.map(a => a.id);
  switch (decision.stage) {
    case 'shop':
      if (ids.includes('buy_oven') && state.cash > params.buyOvenAbove) return 'buy_oven';
      return 'done';
    case 'plan':
      if (state.stamina < params.restBelow) return 'preset:recover';
      return `preset:${params.preset || 'steady'}`;
    case 'menu': {
      if (!params.rotate) return params.favorite;
      const i = state.lastDish ? (ROTATION.indexOf(state.lastDish) + 1) % ROTATION.length : ROTATION.indexOf(params.favorite);
      return ROTATION[i];
    }
    default:
      return decision.defaultActionId ?? ids[0];
  }
}
