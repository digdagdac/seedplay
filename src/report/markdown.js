// Markdown summary of a result (also used, truncated, by MCP get_report).
import { fmtNum, fmtPct } from './svg.js';

export function resultMarkdown(result) {
  const m = result.metrics, P = result.policies;
  const s = result.seeds;
  const L = [];
  L.push(`# ${result.game.name} — balance summary`, '');
  L.push(`${result.game.id}@${result.game.version} · ${s.list ? `${s.list.length} seeds` : `${s.count} seeds (${s.prefix}${s.from}..)`} × ${P.length} policies · params ${JSON.stringify(result.params)}`, '');
  L.push('| policy | score p50 | win share | failure | change (early→late) | stagnant (early→late) | top ending |', '|---|---|---|---|---|---|---|');
  for (const p of P) {
    const su = result.summary[p], pc = m.pacing[p], d = m.dominance.ranking.find(r => r.policy === p);
    const top = Object.entries(su.endings).sort((a, b) => b[1] - a[1])[0];
    L.push(`| ${p} | ${fmtNum(su.score.p50)} | ${fmtPct(d?.winShare)} | ${fmtPct(su.failureRate)} | ${fmtPct(pc.changeRateHalves.early)} → ${fmtPct(pc.changeRateHalves.late)} | ${fmtPct(pc.stagnantHalves.early)} → ${fmtPct(pc.stagnantHalves.late)} | ${top ? `${top[0]} (${top[1]})` : '–'} |`);
  }
  L.push('');
  L.push(m.dominance.dominant ? `**Dominant candidate:** ${m.dominance.top} wins ${fmtPct(m.dominance.ranking[0].winShare)} of shared seeds.` : `No dominant policy (top: ${m.dominance.top}).`);
  if (m.endingsMeta.unreached.length) L.push(`**Unreached endings:** ${m.endingsMeta.unreached.join(', ')}`);
  L.push('', '## Choice diversity (normalized entropy / repeat rate)', '');
  const stages = [...new Set(P.flatMap(p => Object.keys(m.diversity[p].stages)))];
  L.push(`| stage | ${P.join(' | ')} |`, `|---|${P.map(() => '---').join('|')}|`);
  for (const st of stages) L.push(`| ${st} | ${P.map(p => { const d = m.diversity[p].stages[st]; return d ? `${fmtPct(d.entropyNorm)} / ${fmtPct(d.repeatRate)}` : '–'; }).join(' | ')} |`);
  const errs = P.flatMap(p => result.summary[p].errorSamples.map(e => `- [${p}] ${e}`));
  if (errs.length) L.push('', '## Episode errors', '', ...errs);
  L.push('', '_Metric changes are candidate causes, not proof of more or less fun._');
  return L.join('\n') + '\n';
}
