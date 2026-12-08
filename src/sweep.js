// Parameter sweeps: full grid or seeded random samples over ranges. Each point is a full batch
// on the same seeds, reduced to headline numbers.
import { runBatch } from './core/runner.js';
import { createEngine } from './core/engine.js';
import { loadSpecIsolated } from './core/isolated.js';
import { buildResult } from './core/result.js';
import { computeMetrics, headline } from './metrics/index.js';
import { createRng } from './util/rng.js';
import { esc, lineChart, fmtNum, fmtPct } from './report/svg.js';
import { page, slotOf, seedText } from './report/html.js';

export const MAX_POINTS = 256;

/** grid: {k: [v...]} → list of param objects (cartesian product). */
export function gridPoints(grid) {
  let pts = [{}];
  for (const [k, vals] of Object.entries(grid)) {
    if (!Array.isArray(vals) || !vals.length) throw new Error(`grid ${k}: needs at least one value`);
    pts = pts.flatMap(p => vals.map(v => ({ ...p, [k]: v })));
  }
  return pts;
}

/** ranges: {k: {min, max, int?}} → n seeded random points. */
export function samplePoints(ranges, n, seed = 'sweep') {
  const rng = createRng(`sweep\u0000${seed}`);
  return Array.from({ length: n }, () => Object.fromEntries(Object.entries(ranges).map(([k, r]) => {
    const v = r.min + rng.next() * (r.max - r.min);
    return [k, r.int ? Math.round(v) : Math.round(v * 1e4) / 1e4];
  })));
}

/**
 * @param {any} project
 * @param {{ grid?: Record<string, any[]>, ranges?: Record<string, {min:number,max:number,int?:boolean}>, samples?: number, sampleSeed?: string, params?: any, policies?: string[], seeds?: any, workers?: number, onPoint?: (i:number, n:number) => void }} opts
 */
export async function sweep(project, opts) {
  const points = opts.grid && Object.keys(opts.grid).length ? gridPoints(opts.grid) : opts.ranges ? samplePoints(opts.ranges, opts.samples || 8, opts.sampleSeed) : null;
  if (!points) throw new Error('sweep needs a grid or ranges');
  if (points.length > MAX_POINTS) throw new Error(`sweep has ${points.length} points; limit is ${MAX_POINTS}`);
  // Load once: in-process engine for workers: 0, otherwise only the spec from an isolated worker.
  const shared = opts.workers === 0
    ? { engine: await createEngine({ adapterPath: project.adapterPath, adapterOptions: project.adapterOptions, policyDefs: project.policies }) }
    : { spec: await loadSpecIsolated(project) };
  const t0 = performance.now();
  const rows = [];
  let base = null;
  for (let i = 0; i < points.length; i++) {
    const params = { ...(opts.params || {}), ...points[i] };
    const batch = await runBatch(project, { ...shared, policies: opts.policies, seeds: opts.seeds, params, workers: opts.workers });
    const result = buildResult(batch, { extra: { metrics: computeMetrics(batch.records, batch.spec, batch.policies) } });
    base ||= result;
    rows.push({ point: points[i], params: result.params, headline: headline(result), dominance: { top: result.metrics.dominance.top, dominant: result.metrics.dominance.dominant }, unreached: result.metrics.endingsMeta.unreached.length });
    if (opts.onPoint) opts.onPoint(i + 1, points.length);
  }
  return {
    seedplay: { format: 1, kind: 'sweep' },
    createdAt: new Date().toISOString(),
    game: base.game, policies: base.policies, seeds: base.seeds,
    swept: Object.keys(points[0]), mode: opts.grid ? 'grid' : 'sample',
    timing: { ms: Math.round(performance.now() - t0), points: points.length },
    rows
  };
}

export function renderSweepHtml(sw) {
  const P = sw.policies, slot = slotOf(P);
  let b = `<h1>${esc(sw.game.name)} — sweep</h1><p class="muted">${sw.mode} over [${sw.swept.map(esc).join(', ')}] · ${sw.rows.length} points · ${seedText(sw.seeds)} each · ${(sw.timing.ms / 1000).toFixed(1)} s</p>`;
  const numeric = sw.swept.length === 1 && sw.rows.every(r => typeof r.point[sw.swept[0]] === 'number');
  if (numeric) {
    const k = sw.swept[0], sorted = [...sw.rows].sort((a, c) => a.point[k] - c.point[k]);
    const s = f => P.map(p => ({ name: p, slot: slot[p], points: sorted.map(r => ({ x: r.point[k], y: f(r.headline[p]) })) }));
    b += `<div class="grid2">${lineChart({ title: 'Score mean', xLabel: k, series: s(h => h.scoreMean) })}${lineChart({ title: 'Failure rate', xLabel: k, yFormat: 'pct', yMin: 0, series: s(h => h.failureRate) })}${lineChart({ title: 'Decision change · late half', xLabel: k, yFormat: 'pct', yMin: 0, yMax: 1, series: s(h => h.changeRateLate) })}${lineChart({ title: 'Stagnant turns · late half', xLabel: k, yFormat: 'pct', yMin: 0, yMax: 1, series: s(h => h.stagnantLate) })}</div>`;
  }
  b += `<h2>Points</h2><div class="card scroll"><table><thead><tr>${sw.swept.map(k => `<th>${esc(k)}</th>`).join('')}${P.map(p => `<th><i class="sw" style="--c:var(--s${slot[p]})"></i>${esc(p)}<br><span class="muted">score · fail · change late · stagnant late</span></th>`).join('')}<th>top policy</th></tr></thead><tbody>`;
  for (const r of sw.rows) {
    b += `<tr>${sw.swept.map(k => `<td>${esc(JSON.stringify(r.point[k]))}</td>`).join('')}${P.map(p => { const h = r.headline[p]; return `<td>${fmtNum(h.scoreMean)} · ${fmtPct(h.failureRate)} · ${fmtPct(h.changeRateLate)} · ${fmtPct(h.stagnantLate)}${h.errors ? ` <span class="warn">${h.errors} err</span>` : ''}</td>`; }).join('')}<td>${esc(r.dominance.top)}${r.dominance.dominant ? ' <span class="warn">dominant</span>' : ''}</td></tr>`;
  }
  b += `</tbody></table></div>`;
  return page(`${sw.game.id} sweep`, b);
}
