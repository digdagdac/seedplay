// Milestone 2 commands and report outputs: metrics in results, HTML/Markdown reports, sweep, compare, report.
import fs from 'node:fs';
import path from 'node:path';
import { loadProject } from '../core/project.js';
import { resolveOutput } from '../core/paths.js';
import { isResult } from '../core/result.js';
import { computeMetrics } from '../metrics/index.js';
import { renderResultHtml } from '../report/html.js';
import { resultMarkdown } from '../report/markdown.js';
import { compareResults, compareMarkdown, renderCompareHtml } from '../report/compare.js';
import { sweep, renderSweepHtml } from '../sweep.js';
import { parseScalar, paramsFrom, intArg } from './args.js';

export const helpText = `  sweep                    Run the batch for every point of a parameter grid or random sample
      --grid k=a,b,c       Grid values (repeatable; cartesian product)
      --range k=min:max[:int] --samples N --sample-seed S   Seeded random sample
      (also --policies, --seeds, --param, --workers, --out)
  compare A.json B.json    Compare two saved result files (before → after)
      --labels before,after   --out NAME   --project DIR (where reports are written)
  report RESULT.json       Re-render HTML/Markdown for a saved result
  mcp                      MCP stdio server for --project (tools: describe_game, run_batch, sweep,
                           compare_results, get_report, play_start, play_step, play_end)
`;

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

export async function resultExtras(batch) {
  return { metrics: computeMetrics(batch.records, batch.spec, batch.policies) };
}

function writeText(project, rel, text) {
  const f = resolveOutput(project.root, rel);
  fs.writeFileSync(f, text);
  return f;
}

/** Write <name>.html and <name>.md under .seedplay/reports/. */
export async function afterRun(project, result, name, args = {}) {
  if (args['no-html']) return [];
  return [
    writeText(project, path.join('reports', `${name}.html`), renderResultHtml(result)),
    writeText(project, path.join('reports', `${name}.md`), resultMarkdown(result))
  ];
}

function readResult(file) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`cannot read ${file}: ${e.message}`); }
  if (!isResult(data)) throw new Error(`${file} is not a SeedPlay result JSON`);
  return data;
}

function parseGrid(list = []) {
  const grid = {};
  for (const g of list) {
    const i = g.indexOf('=');
    if (i <= 0) throw new Error(`--grid expects k=v1,v2 (got ${g})`);
    grid[g.slice(0, i)] = g.slice(i + 1).split(',').map(parseScalar);
  }
  return grid;
}
function parseRanges(list = []) {
  const ranges = {};
  for (const r of list) {
    const m = /^([^=]+)=(-?[\d.]+):(-?[\d.]+)(:int)?$/.exec(r);
    if (!m) throw new Error(`--range expects k=min:max[:int] (got ${r})`);
    ranges[m[1]] = { min: Number(m[2]), max: Number(m[3]), int: !!m[4] };
  }
  return ranges;
}

export const commands = {
  async sweep(args) {
    const { seedsFrom, writeJson } = await import('./main.js');
    const project = loadProject(args.project || '.');
    const grid = parseGrid(args.grid), ranges = parseRanges(args.range);
    const sw = await sweep(project, {
      grid: Object.keys(grid).length ? grid : undefined, ranges: Object.keys(ranges).length ? ranges : undefined,
      samples: intArg(args.samples, 'samples', 1), sampleSeed: args['sample-seed'],
      params: paramsFrom(args), policies: args.policies ? String(args.policies).split(',') : undefined,
      seeds: seedsFrom(args, project), workers: intArg(args.workers, 'workers', 0),
      onPoint: args.json ? undefined : (i, n) => process.stderr.write(`point ${i}/${n}\n`)
    });
    const name = args.out || `sweep-${sw.game.id}-${stamp()}`;
    const file = writeJson(project, path.join('results', `${name}.json`), sw);
    const html = writeText(project, path.join('reports', `${name}.html`), renderSweepHtml(sw));
    if (args.json) console.log(JSON.stringify(sw));
    else {
      for (const r of sw.rows) console.log(`${JSON.stringify(r.point)}  ${sw.policies.map(p => `${p}: score ${r.headline[p].scoreMean} fail ${r.headline[p].failureRate}`).join(' | ')}`);
      console.log(`sweep: ${path.relative(process.cwd(), file)}\nreport: ${path.relative(process.cwd(), html)}`);
    }
    return 0;
  },

  async compare(args) {
    const [fa, fb] = args._.slice(1);
    if (!fa || !fb) throw new Error('usage: seedplay compare A.json B.json');
    const [la, lb] = (args.labels || 'before,after').split(',');
    const c = compareResults(readResult(fa), readResult(fb), { labelA: la, labelB: lb || 'after' });
    const md = compareMarkdown(c);
    if (args.json) console.log(JSON.stringify(c));
    else console.log(md);
    // Reports are written only when a project is given (writes stay under <project>/.seedplay/).
    if (args.project) {
      const project = loadProject(args.project);
      const name = args.out || `compare-${stamp()}`;
      const outs = [
        writeText(project, path.join('reports', `${name}.html`), renderCompareHtml(c)),
        writeText(project, path.join('reports', `${name}.md`), md),
        writeText(project, path.join('results', `${name}.json`), JSON.stringify(c, null, 2) + '\n')
      ];
      if (!args.json) for (const o of outs) console.log(`wrote ${path.relative(process.cwd(), o)}`);
    }
    return 0;
  },

  async report(args) {
    const f = args._[1];
    if (!f) throw new Error('usage: seedplay report RESULT.json --project DIR');
    const result = readResult(f);
    if (!result.metrics) throw new Error('result has no metrics');
    const project = loadProject(args.project || '.');
    const name = args.out || path.basename(f, '.json');
    for (const o of await afterRun(project, result, name)) console.log(`wrote ${path.relative(process.cwd(), o)}`);
    return 0;
  },

  async mcp(args) {
    const { startMcpServer } = await import('../mcp/server.js');
    await startMcpServer(loadProject(args.project || '.'));
    return new Promise(() => {}); // runs until stdin closes
  }
};
