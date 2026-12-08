// Strict NodeNext consumer of the public entry points (package self-reference through "exports").
// Compiled by test/types.test.js with the TypeScript compiler (noEmit); never executed.
import { loadProject, runBatch, buildResult, doctor, formatDoctor, createEngine, runEpisode, createRandomPolicy, isResult, SEEDPLAY_VERSION, PathError } from 'seedplay';
import type { Batch, Result, DoctorReport, EpisodeRecord, Project } from 'seedplay';
import { defineAdapter, multisets, label, deepFreeze, normalizeSpec, validate, applyDefaults, ProtocolError, PROTOCOL } from 'seedplay/sdk';
import type { SimAdapter, Decision, GameSpec, PolicyContext } from 'seedplay/sdk';

interface S { seed: string; turn: number; n: number }

const spec: GameSpec = { protocol: PROTOCOL, id: 'consumer', version: '1', stages: [{ id: 'pick', perTurn: true }], stats: [{ id: 'n', primary: true }] };
const adapter: SimAdapter<S> = defineAdapter<S>({
  describe: () => spec,
  reset: (seed) => ({ seed, turn: 1, n: 0 }),
  decision: (s): Decision | null => (s.turn > 3 ? null : { stage: 'pick', turn: s.turn, actions: multisets(['a', 'b'] as const, 2).map((m, i) => ({ id: `m${i}`, label: label(JSON.stringify(m)) })) }),
  step: (s, id) => ({ state: { ...s, turn: s.turn + 1, n: s.n + id.length }, terminal: s.turn >= 3 }),
  observe: (s) => ({ stats: { n: s.n } })
});
deepFreeze(adapter.reset('x', {}));
const norm = normalizeSpec(adapter.describe());
const errs: { path: string; message: string }[] = validate({ type: 'object' }, applyDefaults({ type: 'object' }, {}));
const policy = createRandomPolicy();
const rec: EpisodeRecord = runEpisode({ adapter, spec: norm, seed: 's', params: {}, policy });
const choose = (ctx: PolicyContext<S>): string => ctx.decision.actions[ctx.rng.int(ctx.decision.actions.length)]!.id;

export async function main(): Promise<void> {
  const project: Project = loadProject('.');
  const batch: Batch = await runBatch(project, { workers: 1, seeds: { count: 3 }, params: { turns: 2 } });
  const result: Result = buildResult(batch, { label: 'x' });
  const rep: DoctorReport = await doctor(project, { seeds: 2, timeoutMs: 1000 });
  const engine = await createEngine({ adapterPath: project.adapterPath, policyDefs: project.policies });
  const ok: boolean = isResult(result) && rep.ok && engine.spec.maxActions > 0;
  const text: string = formatDoctor(rep) + SEEDPLAY_VERSION + String(ok) + errs.length + rec.traceHash + choose.name;
  if (text.length < 0) throw new ProtocolError('never') ;
  if (batch.records.length < 0) throw new PathError('never');
}
