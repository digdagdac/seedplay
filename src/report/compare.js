// compare: two saved result JSON files (before/after). No git refs in v0.1.
import { isResult } from '../core/result.js';
import { round } from '../metrics/stats.js';
import { esc, lineChart, fmtNum, fmtPct } from './svg.js';
import { page, slotOf, seedText } from './html.js';
import { stableStringify } from '../util/hash.js';

const KEYS = [
  ['scoreMean', 'score mean', 'num', r => r.summary.score.mean],
  ['scoreP50', 'score p50', 'num', r => r.summary.score.p50],
  ['failureRate', 'failure rate', 'pct', r => r.summary.failureRate],
  ['winShare', 'win share', 'pct', r => r.dom?.winShare],
  ['changeRate', 'decision change', 'pct', r => r.pacing.changeRate],
  ['changeEarly', 'decision change · early half', 'pct', r => r.pacing.changeRateHalves.early],
  ['changeLate', 'decision change · late half', 'pct', r => r.pacing.changeRateHalves.late],
  ['stagnant', 'stagnant turns', 'pct', r => r.pacing.stagnantRatio],
  ['stagnantLate', 'stagnant turns · late half', 'pct', r => r.pacing.stagnantHalves.late],
  ['newEventsLate', 'new events/turn · late half', 'num', r => r.pacing.newEventHalves.late],
  ['newEventGap', 'new-event gap (turns)', 'num', r => r.pacing.newEventGap.mean]
];

const view = (res, p) => ({ summary: res.summary[p], pacing: res.metrics.pacing[p], diversity: res.metrics.diversity[p], dom: res.metrics.dominance.ranking.find(r => r.policy === p), endings: res.metrics.endings[p] });

export function compareResults(a, b, { labelA = 'before', labelB = 'after' } = {}) {
  if (!isResult(a) || !isResult(b)) throw new Error('compare needs two SeedPlay result JSON files (format 1)');
  if (!a.metrics || !b.metrics) throw new Error('result files have no metrics; re-run with seedplay >= m2');
  const warnings = [];
  if (a.game.id !== b.game.id) warnings.push(`different games: ${a.game.id} vs ${b.game.id}`);
  if (a.game.version !== b.game.version) warnings.push(`game version differs: ${a.game.version} → ${b.game.version}`);
  if (stableStringify(a.seeds) !== stableStringify(b.seeds)) warnings.push(`seed ranges differ: ${JSON.stringify(a.seeds)} vs ${JSON.stringify(b.seeds)} — differences mix balance changes with sampling noise`);
  if (stableStringify(a.policies) !== stableStringify(b.policies)) warnings.push(`policy sets differ: [${a.policies}] vs [${b.policies}]; only shared policies are compared`);
  if (stableStringify(a.scenario) !== stableStringify(b.scenario)) warnings.push('scenarios differ');
  const policies = a.policies.filter(p => b.policies.includes(p));
  if (!policies.length) throw new Error('no policy in common');
  const paramDiff = {};
  for (const k of new Set([...Object.keys(a.params || {}), ...Object.keys(b.params || {})])) {
    if (stableStringify(a.params?.[k]) !== stableStringify(b.params?.[k])) paramDiff[k] = { before: a.params?.[k] ?? null, after: b.params?.[k] ?? null };
  }
  const rows = {};
  for (const p of policies) {
    const va = view(a, p), vb = view(b, p);
    rows[p] = Object.fromEntries(KEYS.map(([k, , , f]) => {
      const x = f(va) ?? null, y = f(vb) ?? null;
      return [k, { before: x, after: y, delta: x != null && y != null ? round(y - x) : null }];
    }));
    const ends = new Set([...Object.keys(va.endings.shares), ...Object.keys(vb.endings.shares)]);
    rows[p].endings = Object.fromEntries([...ends].map(id => [id, { before: va.endings.shares[id] ?? 0, after: vb.endings.shares[id] ?? 0, delta: round((vb.endings.shares[id] ?? 0) - (va.endings.shares[id] ?? 0)) }]));
    const stages = new Set([...Object.keys(va.diversity.stages), ...Object.keys(vb.diversity.stages)]);
    rows[p].entropy = Object.fromEntries([...stages].map(st => [st, { before: va.diversity.stages[st]?.entropyNorm ?? null, after: vb.diversity.stages[st]?.entropyNorm ?? null }]));
  }
  return {
    seedplay: { format: 1, kind: 'compare' },
    labels: { before: labelA, after: labelB },
    game: b.game,
    before: { label: a.label, createdAt: a.createdAt, params: a.params, seeds: a.seeds },
    after: { label: b.label, createdAt: b.createdAt, params: b.params, seeds: b.seeds },
    warnings, paramDiff, policies, rows,
    unreached: { before: a.metrics.endingsMeta.unreached, after: b.metrics.endingsMeta.unreached },
    dominance: { before: { top: a.metrics.dominance.top, dominant: a.metrics.dominance.dominant }, after: { top: b.metrics.dominance.top, dominant: b.metrics.dominance.dominant } },
    series: Object.fromEntries(policies.map(p => [p, {
      before: { change: a.metrics.pacing[p].changeRateByTurn, stagnant: a.metrics.pacing[p].stagnantByTurn, primary: a.metrics.progress[p][a.metrics.config.primary] },
      after: { change: b.metrics.pacing[p].changeRateByTurn, stagnant: b.metrics.pacing[p].stagnantByTurn, primary: b.metrics.progress[p][b.metrics.config.primary] }
    }])),
    primary: b.metrics.config.primary
  };
}

const fmtBy = (kind, v) => (kind === 'pct' ? fmtPct(v) : fmtNum(v));
const signed = (kind, v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${kind === 'pct' ? (v * 100).toFixed(1) + 'pp' : fmtNum(v)}`);

export function compareMarkdown(c) {
  const L = [];
  L.push(`# Compare: ${c.game.name || c.game.id} — ${c.labels.before} → ${c.labels.after}`, '');
  if (c.warnings.length) { L.push('**Warnings**', ''); for (const w of c.warnings) L.push(`- ${w}`); L.push(''); }
  if (Object.keys(c.paramDiff).length) L.push(`Params changed: ${Object.entries(c.paramDiff).map(([k, v]) => `\`${k}\` ${JSON.stringify(v.before)} → ${JSON.stringify(v.after)}`).join(', ')}`, '');
  L.push(`| metric | ${c.policies.map(p => `${p} (${c.labels.before} → ${c.labels.after}, Δ)`).join(' | ')} |`);
  L.push(`|---|${c.policies.map(() => '---').join('|')}|`);
  for (const [k, label, kind] of KEYS) {
    L.push(`| ${label} | ${c.policies.map(p => { const r = c.rows[p][k]; return `${fmtBy(kind, r.before)} → ${fmtBy(kind, r.after)} (${signed(kind, r.delta)})`; }).join(' | ')} |`);
  }
  L.push('', `Dominance: ${c.dominance.before.top}${c.dominance.before.dominant ? ' (dominant)' : ''} → ${c.dominance.after.top}${c.dominance.after.dominant ? ' (dominant)' : ''}`);
  L.push(`Unreached endings: ${c.unreached.before.length} → ${c.unreached.after.length}`, '');
  L.push('_Metric changes are candidate causes, not a claim that the game became more fun._');
  return L.join('\n') + '\n';
}

export function renderCompareHtml(c) {
  const P = c.policies, slot = slotOf(P);
  let b = `<h1>${esc(c.game.name || c.game.id)} — ${esc(c.labels.before)} vs ${esc(c.labels.after)}</h1>
<p class="muted">${esc(c.labels.before)}: ${seedText(c.before.seeds)} · ${esc(c.before.createdAt)}<br>${esc(c.labels.after)}: ${seedText(c.after.seeds)} · ${esc(c.after.createdAt)}</p>`;
  if (c.warnings.length) b += `<div class="card"><span class="warn">Warnings</span><ul>${c.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
  if (Object.keys(c.paramDiff).length) b += `<p>Params changed: ${Object.entries(c.paramDiff).map(([k, v]) => `<code>${esc(k)}</code> ${esc(JSON.stringify(v.before))} → ${esc(JSON.stringify(v.after))}`).join(', ')}</p>`;
  b += `<h2>Deltas</h2><div class="card scroll"><table><thead><tr><th>metric</th>${P.map(p => `<th><i class="sw" style="--c:var(--s${slot[p]})"></i>${esc(p)}</th>`).join('')}</tr></thead><tbody>`;
  for (const [k, label, kind] of KEYS) b += `<tr><td>${esc(label)}</td>${P.map(p => { const r = c.rows[p][k]; return `<td>${fmtBy(kind, r.before)} → <b>${fmtBy(kind, r.after)}</b> <span class="muted">${signed(kind, r.delta)}</span></td>`; }).join('')}</tr>`;
  b += `</tbody></table></div>`;
  b += `<p>Dominance: <b>${esc(c.dominance.before.top)}</b>${c.dominance.before.dominant ? ' (dominant)' : ''} → <b>${esc(c.dominance.after.top)}</b>${c.dominance.after.dominant ? ' (dominant)' : ''}. Unreached endings: ${c.unreached.before.length} → ${c.unreached.after.length}.</p>`;
  b += `<h2>By turn</h2><p class="muted">Solid = ${esc(c.labels.after)}, dashed = ${esc(c.labels.before)}. Color follows the policy.</p><div class="grid2">`;
  const both = (key, f = r => r.value) => P.flatMap(p => [
    { name: `${p} · ${c.labels.before}`, slot: slot[p], dashed: true, points: c.series[p].before[key].map(r => ({ x: r.turn, y: f(r) })) },
    { name: `${p} · ${c.labels.after}`, slot: slot[p], points: c.series[p].after[key].map(r => ({ x: r.turn, y: f(r) })) }]);
  b += lineChart({ title: 'Decision change rate', yFormat: 'pct', yMin: 0, yMax: 1, series: both('change') });
  b += lineChart({ title: 'Stagnant-turn ratio', yFormat: 'pct', yMin: 0, yMax: 1, series: both('stagnant') });
  b += lineChart({ title: `${c.primary} (median)`, series: both('primary', r => r.p50) });
  b += `</div><h2>Endings</h2><div class="card scroll"><table><thead><tr><th>ending</th>${P.map(p => `<th>${esc(p)}</th>`).join('')}</tr></thead><tbody>`;
  const ends = [...new Set(P.flatMap(p => Object.keys(c.rows[p].endings)))];
  for (const id of ends) b += `<tr><td>${esc(id)}</td>${P.map(p => { const e = c.rows[p].endings[id]; return `<td>${e ? `${fmtPct(e.before)} → <b>${fmtPct(e.after)}</b>` : '–'}</td>`; }).join('')}</tr>`;
  b += `</tbody></table></div><p class="muted">Metric changes are candidate causes, not proof of more or less fun. Record the designer's own playtest judgment next to this report.</p>`;
  return page(`${c.game.id} compare`, b);
}
