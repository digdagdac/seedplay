// SeedPlay CLI.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, intArg, jsonArg, paramsFrom } from './args.js';
import { loadProject } from '../core/project.js';
import { runBatch } from '../core/runner.js';
import { buildResult, SEEDPLAY_VERSION } from '../core/result.js';
import { resolveOutput } from '../core/paths.js';
import { maxOf } from '../metrics/stats.js';
import { doctor, formatDoctor } from '../doctor.js';
import { publicSpec } from '../core/engine.js';
import { loadSpecIsolated } from '../core/isolated.js';
import { commands as extraCommands, helpText as extraHelp, resultExtras, afterRun } from './extra.js';

const HELP = `seedplay ${SEEDPLAY_VERSION} — headless balance & playtest harness for turn-based sims

Usage: seedplay <command> [--project <dir>] [options]

Commands:
  describe                 Print the game spec (stages, stats, params schema)
  run                      Play seeds × policies and write a result JSON
      --policies a,b       Policies (built-in: random, greedy, greedy:macro; plus config)
      --seeds N            Number of seeds (default from config)   --seed-from N   --seed-prefix P
      --param k=v          Game param (repeatable)   --params '{json}'   --scenario '{json}'
      --workers N          worker_threads (0 = in-process, no hang protection)   --timeout MS per episode
      --out NAME           Result name under .seedplay/results/  --json  print result JSON
  doctor                   Determinism, protocol, action caps, immutability, termination
      --seeds N            Determinism seeds (default 20)   --decisions N (default 10000)
      --timeout MS         Stop an episode with no progress after MS (default limits.episodeTimeoutMs)
${extraHelp}
Files are only written under <project>/.seedplay/. SeedPlay runs your project's code with
your permissions (like \`npm test\`); worker_threads are not a sandbox.`;

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

export function writeJson(project, rel, data) {
  const file = resolveOutput(project.root, rel);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  return file;
}

export function seedsFrom(args, project) {
  return {
    prefix: args['seed-prefix'] ?? project.defaults.seedPrefix,
    from: intArg(args['seed-from'], 'seed-from', 0) ?? 1,
    count: intArg(args.seeds, 'seeds', 1) ?? project.defaults.seeds
  };
}

export function formatSummary(result) {
  const rows = [['policy', 'ok', 'score p50', 'score mean', 'fail%', 'turns', 'top ending', 'ms/ep']];
  for (const p of result.policies) {
    const s = result.summary[p];
    const top = Object.entries(s.endings).sort((a, b) => b[1] - a[1])[0];
    rows.push([p, `${s.ok}/${s.episodes}`, fmt(s.score.p50), fmt(s.score.mean), s.failureRate == null ? '-' : (s.failureRate * 100).toFixed(1), fmt(s.turns), top ? `${top[0]} (${top[1]})` : '-', fmt(s.msPerEpisode)]);
  }
  const w = rows[0].map((_, i) => maxOf(rows.map(r => String(r[i]).length), 0));
  const lines = rows.map(r => r.map((c, i) => String(c).padEnd(w[i])).join('  '));
  const errs = result.policies.flatMap(p => result.summary[p].errorSamples.map(e => `  [${p}] ${e}`));
  return [...lines, ...(errs.length ? ['errors:', ...errs] : [])].join('\n');
}
const fmt = v => (v == null ? '-' : Number.isInteger(v) ? String(v) : v.toFixed(2));

const commands = {
  async describe(args) {
    const project = loadProject(args.project || '.');
    const spec = await loadSpecIsolated(project, { timeoutMs: intArg(args.timeout, 'timeout', 100) });
    console.log(JSON.stringify({ spec: publicSpec(spec), policies: Object.fromEntries(Object.entries(project.policies).map(([k, v]) => [k, { type: v.type, description: v.description }])) }, null, 2));
    return 0;
  },

  async run(args) {
    const project = loadProject(args.project || '.');
    const policies = args.policies ? String(args.policies).split(',').map(s => s.trim()).filter(Boolean) : undefined;
    const batch = await runBatch(project, {
      policies, seeds: seedsFrom(args, project), params: paramsFrom(args), scenario: jsonArg(args.scenario, 'scenario'),
      workers: intArg(args.workers, 'workers', 0), timeoutMs: intArg(args.timeout, 'timeout', 100),
      onProgress: args.quiet || args.json ? undefined : progressPrinter()
    });
    const result = buildResult(batch, { label: args.label, extra: await extraFor(batch) });
    const name = args.out || `run-${result.game.id}-${stamp()}`;
    const file = writeJson(project, path.join('results', `${name}.json`), result);
    const outputs = await afterRun(project, result, name, args);
    if (args.json) console.log(JSON.stringify(result));
    else {
      console.log(formatSummary(result));
      console.log(`\n${batch.timing.episodes} episodes in ${(batch.timing.ms / 1000).toFixed(2)} s (${batch.timing.workers} workers)`);
      console.log(`result: ${path.relative(process.cwd(), file)}`);
      for (const o of outputs) console.log(`report: ${path.relative(process.cwd(), o)}`);
    }
    return result.policies.some(p => result.summary[p].errors > 0) ? 2 : 0;
  },

  async doctor(args) {
    const project = loadProject(args.project || '.');
    const rep = await doctor(project, { seeds: intArg(args.seeds, 'seeds', 1), decisions: intArg(args.decisions, 'decisions', 1), params: paramsFrom(args), workers: intArg(args.workers, 'workers', 1), timeoutMs: intArg(args.timeout, 'timeout', 100) });
    console.log(args.json ? JSON.stringify(rep, null, 2) : formatDoctor(rep));
    return rep.ok ? 0 : 1;
  },

  ...extraCommands
};

// Hooks filled by later milestones (metrics, reports).
const extraFor = batch => resultExtras(batch);

function progressPrinter() {
  if (!process.stderr.isTTY) return undefined;
  let last = 0;
  return (done, total) => {
    const now = Date.now();
    if (done === total || now - last > 200) { last = now; process.stderr.write(`\r${done}/${total} episodes`); if (done === total) process.stderr.write('\n'); }
  };
}

export async function main(argv) {
  // Before parseArgs, which would read --version as an option that needs a value.
  if (argv[0] === '--version') { console.log(SEEDPLAY_VERSION); return 0; }
  let args;
  try { args = parseArgs(argv); } catch (e) { console.error(e.message); return 64; }
  const cmd = args._[0];
  if (!cmd || args.help || cmd === 'help') { console.log(HELP); return 0; }
  if (cmd === '--version' || cmd === 'version') { console.log(SEEDPLAY_VERSION); return 0; }
  const fn = commands[cmd];
  if (!fn) { console.error(`unknown command: ${cmd}\n\n${HELP}`); return 64; }
  try {
    return await fn(args);
  } catch (e) {
    console.error(`seedplay ${cmd}: ${e.message}`);
    if (process.env.SEEDPLAY_DEBUG) console.error(e.stack);
    return 1;
  }
}
