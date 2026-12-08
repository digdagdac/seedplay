// Single-file HTML report (inline SVG + CSS + a tiny hover script; no external requests).
import { esc, lineChart, barChart, heatTable, fmtNum, fmtPct, HOVER_SCRIPT } from './svg.js';

// Reference palette (validated categorical order, light + dark steps) — see dataviz skill palette.md.
const CSS = `
:root{color-scheme:light;--surface:#ffffff;--page:#f9f9f9;--ink:#191919;--ink2:#666666;--grid:#e7e7e7;--axis:#c2c2c2;--border:rgba(11,11,11,.10);--seq:#2370cd;--warn:#b25d00;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--s6:#008a17;--s7:#6a4ce2;--s8:#ec4647}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--surface:#191919;--page:#0b0b0b;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.10);--seq:#338ced;--warn:#f1a24a;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--s6:#0aac23;--s7:#9887ef;--s8:#eb6263}}
:root[data-theme="dark"]{color-scheme:dark;--surface:#191919;--page:#0b0b0b;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,.10);--seq:#338ced;--warn:#f1a24a;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--s6:#0aac23;--s7:#9887ef;--s8:#eb6263}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1040px;margin:0 auto;padding:24px 16px 64px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px;padding-top:8px;border-top:1px solid var(--border)}
h3{font-size:14px;margin:16px 0 6px}.muted{color:var(--ink2)}.card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin:10px 0}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:12px}
figure.chart.bars svg{max-width:900px}figure.chart{margin:0;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:10px 12px}figure.chart svg{width:100%;height:auto;display:block}
figcaption{margin-bottom:4px}.legend{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--ink2);font-size:12px;margin-bottom:4px}
i.sw{display:inline-block;width:14px;height:3px;border-radius:2px;background:var(--c);vertical-align:middle;margin-right:5px}i.sw.dash{background:repeating-linear-gradient(90deg,var(--c) 0 4px,transparent 4px 7px)}
.grid{stroke:var(--grid);stroke-width:1}.axis{stroke:var(--axis);stroke-width:1}.tick{fill:var(--ink2);font-size:11px;font-variant-numeric:tabular-nums}
.line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.line.dashed{stroke-dasharray:5 4;opacity:.85}.band{opacity:.13;stroke:none}
.xhair{stroke:var(--ink2);stroke-width:1;stroke-dasharray:2 3}.hit{fill:transparent;cursor:crosshair}.lbl,.val{fill:var(--ink);font-size:12px}.val{fill:var(--ink2)}
table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}th,td{padding:5px 8px;border-bottom:1px solid var(--border);text-align:right}
th:first-child,td:first-child{text-align:left}thead th{color:var(--ink2);font-weight:600}caption{text-align:left;color:var(--ink2);padding:4px 0}
.scroll{overflow-x:auto}.warn{color:var(--warn);font-weight:600}.tip{position:fixed;display:none;pointer-events:none;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:6px 9px;font-size:12px;box-shadow:0 4px 16px rgba(0,0,0,.15);z-index:9}
code{font-size:12px}details{margin:8px 0}`;

export function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main><script>${HOVER_SCRIPT}</script></body></html>\n`;
}

export const slotOf = (policies) => Object.fromEntries(policies.map((p, i) => [p, (i % 8) + 1]));

const kv = obj => Object.entries(obj || {}).map(([k, v]) => `<code>${esc(k)}=${esc(JSON.stringify(v))}</code>`).join(' ') || '<span class="muted">defaults</span>';
export const seedText = s => (s.list ? `${s.list.length} listed seeds` : `${s.count} seeds (${esc(s.prefix)}${s.from}…${esc(s.prefix)}${s.from + s.count - 1})`);

/** HTML report for one result JSON. */
export function renderResultHtml(result) {
  const m = result.metrics;
  const P = result.policies, slot = slotOf(P);
  const labels = m.endingsMeta.labels;
  let b = `<h1>${esc(result.game.name)} — balance report</h1>
<p class="muted">${esc(result.game.id)}@${esc(result.game.version)} · ${seedText(result.seeds)} × ${P.length} policies · ${result.timing.episodes} episodes in ${(result.timing.ms / 1000).toFixed(1)} s · ${esc(result.createdAt)}${result.label ? ` · ${esc(result.label)}` : ''}</p>
<p>params: ${kv(result.params)}</p>`;

  // Key numbers
  b += `<h2>Key numbers</h2><div class="card scroll"><table><thead><tr><th>policy</th><th>score p50</th><th>score mean</th><th>win share</th><th>failure</th><th>decision change</th><th>change late half</th><th>stagnant turns</th><th>stagnant late half</th><th>errors</th></tr></thead><tbody>`;
  for (const p of P) {
    const s = result.summary[p], pc = m.pacing[p], d = m.dominance.ranking.find(r => r.policy === p);
    b += `<tr><td><i class="sw" style="--c:var(--s${slot[p]})"></i>${esc(p)}</td><td>${fmtNum(s.score.p50)}</td><td>${fmtNum(s.score.mean)}</td><td>${fmtPct(d?.winShare)}</td><td>${fmtPct(s.failureRate)}</td><td>${fmtPct(pc.changeRate)}</td><td>${fmtPct(pc.changeRateHalves.late)}</td><td>${fmtPct(pc.stagnantRatio)}</td><td>${fmtPct(pc.stagnantHalves.late)}</td><td>${s.errors ? `<span class="warn">${s.errors}</span>` : 0}</td></tr>`;
  }
  b += `</tbody></table></div>`;
  const errs = P.flatMap(p => result.summary[p].errorSamples.map(e => `[${p}] ${e}`));
  if (errs.length) b += `<div class="card"><span class="warn">Episode errors</span><ul>${errs.map(e => `<li><code>${esc(e)}</code></li>`).join('')}</ul></div>`;

  // 1. progress
  b += `<h2>1 · Progress curves</h2><p class="muted">Median per turn; band = p10–p90 across seeds. Episodes that ended early drop out of later turns.</p><div class="grid2">`;
  const statIds = Object.keys(m.progress[P[0]] || {});
  for (const k of statIds) {
    b += lineChart({ title: k, subtitle: k === m.config.primary ? '(primary)' : '', series: P.map(p => ({ name: p, slot: slot[p], points: m.progress[p][k].map(r => ({ x: r.turn, y: r.p50 })), band: m.progress[p][k].map(r => ({ x: r.turn, lo: r.p10, hi: r.p90 })) })) });
  }
  b += `</div>`;

  // 2. endings
  const endIds = [...new Set([...m.endingsMeta.declared, ...P.flatMap(p => Object.keys(m.endings[p].counts))])];
  b += `<h2>2 · Endings</h2><div class="card scroll">${heatTable({ columns: P, rows: endIds.map(id => ({ name: `${labels[id] || id}${m.endingsMeta.failureIds.includes(id) ? ' (failure)' : ''}`, values: P.map(p => m.endings[p].shares[id] ?? 0) })) })}</div>`;
  b += m.endingsMeta.unreached.length ? `<p><span class="warn">Unreached endings:</span> ${m.endingsMeta.unreached.map(id => esc(labels[id] || id)).join(', ')}</p>` : `<p class="muted">Every declared ending was reached at least once.</p>`;

  // 3. failure
  b += `<h2>3 · Failure</h2>${barChart({ title: 'Failure rate', rows: P.map(p => ({ name: p, slot: slot[p], value: m.failure[p].rate ?? 0, note: Object.entries(m.failure[p].causes).map(([c, n]) => `${c} ${n}`).join(', ') })), format: 'pct' })}`;
  b += `<div class="card scroll"><table><thead><tr><th>policy</th><th>median failure turn</th><th>failures by turn</th></tr></thead><tbody>${P.map(p => `<tr><td>${esc(p)}</td><td>${fmtNum(m.failure[p].medianTurn)}</td><td>${Object.entries(m.failure[p].turnHistogram).map(([t, n]) => `t${esc(t)}:${n}`).join(' ') || '–'}</td></tr>`).join('')}</tbody></table></div>`;

  // 4. diversity
  const stages = [...new Set(P.flatMap(p => Object.keys(m.diversity[p].stages)))];
  b += `<h2>4 · Choice diversity</h2><p class="muted">Normalized entropy (0 = always the same choice, 1 = uniform over the offered actions) and the share of consecutive same-stage choices that repeat the previous one.</p><div class="grid2"><div class="card scroll">${heatTable({ caption: 'Entropy (normalized)', columns: P, rows: stages.map(st => ({ name: st, values: P.map(p => m.diversity[p].stages[st]?.entropyNorm ?? null) })) })}</div><div class="card scroll">${heatTable({ caption: 'Same-choice repeat rate', columns: P, rows: stages.map(st => ({ name: st, values: P.map(p => m.diversity[p].stages[st]?.repeatRate ?? null) })) })}</div></div>`;
  b += `<details><summary>Most-chosen actions per stage</summary><div class="card scroll"><table><thead><tr><th>stage</th><th>policy</th><th>top choices</th></tr></thead><tbody>${stages.flatMap(st => P.map(p => { const d = m.diversity[p].stages[st]; return d ? `<tr><td>${esc(st)}</td><td>${esc(p)}</td><td>${d.top.map(t => `${esc(t.id)} ${fmtPct(t.share)}`).join(' · ')}</td></tr>` : ''; })).join('')}</tbody></table></div></details>`;
  b += `<div class="grid2">${m.config.changeStages.map(st => lineChart({ title: `Windowed entropy · ${st}`, subtitle: `last ${m.config.window} turns`, yFormat: 'pct', yMin: 0, yMax: 1, series: P.map(p => ({ name: p, slot: slot[p], points: (m.diversity[p].windowedEntropy[st] || []).map(r => ({ x: r.turn, y: r.value })) })) })).join('')}</div>`;

  // 5. dominance
  const dom = m.dominance;
  b += `<h2>5 · Dominant strategy</h2>${barChart({ title: `Mean score (${dom.scoreKey})`, subtitle: `${dom.seedsCompared} shared seeds`, rows: dom.ranking.map(r => ({ name: r.policy, slot: slot[r.policy], value: r.meanScore, note: r.winShare != null ? `wins ${fmtPct(r.winShare)}` : '' })) })}`;
  b += `<p>${dom.dominant ? `<span class="warn">Dominant candidate:</span> <b>${esc(dom.top)}</b> has the best score on ${fmtPct(dom.ranking[0].winShare)} of shared seeds (gap ${fmtNum(dom.gap)}).` : `No policy wins on ≥ 60% of shared seeds. Top: <b>${esc(dom.top)}</b>, gap ${fmtNum(dom.gap)}.`}</p>`;

  // 6. pacing
  b += `<h2>6 · Pacing and decision change</h2><p class="muted">Decision change = share of seeds whose per-turn choice in [${m.config.changeStages.map(esc).join(', ')}] differs from the previous turn. Stagnant = ${esc(m.config.primary)} grew less than ${fmtPct(m.config.stagnantDelta)} that turn.</p><div class="grid2">`;
  b += lineChart({ title: 'Decision change rate', yFormat: 'pct', yMin: 0, yMax: 1, series: P.map(p => ({ name: p, slot: slot[p], points: m.pacing[p].changeRateByTurn.map(r => ({ x: r.turn, y: r.value })) })) });
  b += lineChart({ title: 'Stagnant-turn ratio', yFormat: 'pct', yMin: 0, yMax: 1, series: P.map(p => ({ name: p, slot: slot[p], points: m.pacing[p].stagnantByTurn.map(r => ({ x: r.turn, y: r.value })) })) });
  b += lineChart({ title: 'New (first-seen) events per turn', series: P.map(p => ({ name: p, slot: slot[p], points: m.pacing[p].newEventsByTurn.map(r => ({ x: r.turn, y: r.value })) })) });
  b += `</div><div class="card scroll"><table><thead><tr><th>policy</th><th>change early</th><th>change late</th><th>stagnant early</th><th>stagnant late</th><th>new events early</th><th>new events late</th><th>new-event gap (mean / p90)</th><th>distinct events</th></tr></thead><tbody>${P.map(p => { const c = m.pacing[p]; return `<tr><td>${esc(p)}</td><td>${fmtPct(c.changeRateHalves.early)}</td><td>${fmtPct(c.changeRateHalves.late)}</td><td>${fmtPct(c.stagnantHalves.early)}</td><td>${fmtPct(c.stagnantHalves.late)}</td><td>${fmtNum(c.newEventHalves.early)}</td><td>${fmtNum(c.newEventHalves.late)}</td><td>${fmtNum(c.newEventGap.mean)} / ${fmtNum(c.newEventGap.p90)}</td><td>${fmtNum(c.distinctEvents)}</td></tr>`; }).join('')}</tbody></table></div>`;
  b += `<p class="muted">Metric changes are candidate causes, not proof of more or less fun. Pair them with your own playtest notes.</p>`;
  return page(`${result.game.name} report`, b);
}
