// Type declarations for `seedplay` (in-process JS API). Runtime: src/index.js.
// Re-exports everything from `seedplay/sdk`. test/types.test.js checks that every runtime export is
// declared and that a strict NodeNext TypeScript consumer compiles against both entry points.
import type { SimAdapter, NormalizedSpec, GameSpec, Decision, PolicyContext, Outcome, Params } from './sdk.js';
export * from './sdk.js';

export const SEEDPLAY_VERSION: string;
export const CONFIG_FILE: 'seedplay.config.json';

// ---- project -------------------------------------------------------------------------------
export interface PolicyDef {
  type: 'random' | 'greedy' | 'scripted';
  name: string;
  module?: string; modulePath?: string;
  params?: Record<string, unknown>;
  variant?: 'all' | 'macro';
  objective?: Record<string, number>;
  maxBranch?: number;
  description?: string;
}
export interface ProjectLimits { episodeTimeoutMs: number; maxOldGenerationSizeMb: number; maxSeeds: number; maxSteps?: number }
export interface ProjectDefaults { policies: string[]; seeds: number; seedPrefix: string; params: Params }
export interface Project {
  root: string; configPath: string; config: Record<string, unknown>;
  adapterPath: string; adapterOptions: Record<string, unknown>;
  policies: Record<string, PolicyDef>;
  limits: ProjectLimits;
  defaults: ProjectDefaults;
}
export const BUILTIN_POLICIES: Record<'random' | 'greedy' | 'greedy:macro', Omit<PolicyDef, 'name'> & { name?: string }>;
/** Read and validate `<dir>/seedplay.config.json`. Every path must stay inside `dir`. */
export function loadProject(dir?: string): Project;

// ---- paths ---------------------------------------------------------------------------------
export class PathError extends Error {}
export function isInside(root: string, target: string): boolean;
export function projectRoot(dir: string): string;
export function resolveExisting(root: string, p: string, what?: string): string;
/** A writable path inside `<root>/.seedplay/` (parents created; links leaving it are refused). */
export function resolveOutput(root: string, name: string, what?: string): string;

// ---- policies & engine -----------------------------------------------------------------------
export interface Policy<S = unknown> {
  name: string;
  choose(ctx: PolicyContext<S>): string;
  startEpisode?(ctx: Omit<PolicyContext<S>, 'decision'>): void;
}
export interface Engine {
  adapter: SimAdapter<any>;
  spec: NormalizedSpec;
  policyDefs: Record<string, PolicyDef>;
  policy(name: string): Promise<Policy<any>>;
}
/** Loads the adapter IN THIS THREAD (no hang protection). runBatch/doctor use worker threads. */
export function createEngine(o: { adapterPath: string; adapterOptions?: Record<string, unknown>; policyDefs: Record<string, PolicyDef> }): Promise<Engine>;
export function publicSpec(spec: NormalizedSpec): GameSpec;
export function createPolicy(def: PolicyDef, o: { adapter: SimAdapter<any>; spec: NormalizedSpec }): Promise<Policy<any>>;
export function createRandomPolicy(name?: string): Policy<any>;
export function createGreedyPolicy(opts: { adapter: SimAdapter<any>; spec: NormalizedSpec; objective?: Record<string, number>; maxBranch?: number; variant?: 'all' | 'macro'; name?: string; maxRolloutSteps?: number }): Policy<any>;
export function selectCandidates(decision: Decision, opts?: { maxBranch?: number; tagPriority?: string[]; variant?: 'all' | 'macro' }): Decision['actions'];

// ---- episodes & batches ------------------------------------------------------------------------
export interface EpisodeRecord {
  seed: string; policy: string; ok: boolean; error?: string;
  outcome: Outcome | null; score: number | null;
  steps: number; decisions: number; turns: number;
  turnStats: { turn: number; stats: Record<string, number> }[];
  /** [turn, stage, actionId, actionsOffered] */
  choices: [number, string, string, number][];
  /** [turn, eventId] */
  events: [number, string][];
  finalStats: Record<string, number> | null;
  traceHash: string; maxActions: number; maxDecisionsInTurn: number;
  policyStats?: { decisions: number; branches: number; maxBranchUsed: number; rolloutSteps: number };
  trace?: unknown[];
  ms?: number;
}
export function runEpisode(o: { adapter: SimAdapter<any>; spec: NormalizedSpec; seed: string; params: Params; scenario?: unknown; policy: Policy<any>; maxSteps?: number; trace?: boolean }): EpisodeRecord;

export type SeedSpec = string[] | { prefix?: string; from?: number; count?: number };
export interface SeedDesc { list?: string[]; prefix?: string; from?: number; count?: number }
export function expandSeeds(seeds: SeedSpec | undefined, defaults?: { seeds?: number; seedPrefix?: string }): { list: string[]; desc: SeedDesc };

export interface RunBatchOptions {
  policies?: string[];
  seeds?: SeedSpec;
  /** Merged over the config's defaults.params (per key), then schema defaults; validated. */
  params?: Params;
  scenario?: unknown;
  /** worker_threads; 0 = in-process (fast, but no protection against hanging adapter code). */
  workers?: number;
  /** Per-episode timeout (also bounds describe() when workers > 0). */
  timeoutMs?: number;
  maxSteps?: number;
  trace?: boolean;
  /** Reuse an in-process engine (workers: 0) or an already loaded spec (workers > 0). */
  engine?: Engine;
  spec?: NormalizedSpec;
  onProgress?: (done: number, total: number) => void;
}
export interface Batch {
  spec: NormalizedSpec; params: Params; scenario: unknown; policies: string[]; seeds: SeedDesc;
  records: EpisodeRecord[];
  timing: { ms: number; workers: number; episodes: number };
}
export function runBatch(project: Project, opts?: RunBatchOptions): Promise<Batch>;

// ---- results ---------------------------------------------------------------------------------
export interface PolicySummary {
  episodes: number; ok: number; errors: number; errorSamples: string[];
  endings: Record<string, number>; failureRate: number | null; failures: Record<string, number>;
  score: { mean: number | null; p10: number | null; p50: number | null; p90: number | null };
  turns: number | null; steps: number | null; maxActionsSeen: number; maxDecisionsInTurn: number;
  greedy?: { maxBranchUsed: number; avgBranch: number; rolloutStepsPerEpisode: number };
  msPerEpisode: number | null;
}
export interface Result {
  seedplay: { version: string; format: 1; kind: 'run' };
  label: string | null; createdAt: string;
  game: { id: string; name: string; version: string; protocol: string };
  params: Params; scenario: unknown; policies: string[]; seeds: SeedDesc;
  timing: Batch['timing'];
  summary: Record<string, PolicySummary>;
  /** Present when built with `extra: { metrics }` (CLI and MCP always do). */
  metrics?: unknown;
  episodes: { seed: string; policy: string; ok: boolean; error?: string; outcome: Outcome | null; score: number | null; turns: number; steps: number; traceHash: string }[];
  [extra: string]: unknown;
}
export function buildResult(batch: Batch, opts?: { label?: string; extra?: Record<string, unknown> }): Result;
export function isResult(x: unknown): x is Result;

// ---- doctor ----------------------------------------------------------------------------------
export interface DoctorCheck { id: string; ok: boolean; detail: string | string[] }
export interface DoctorReport {
  ok: boolean; game?: string; checks: DoctorCheck[];
  stats: { decisions?: number; episodes?: number; maxActionsByStage?: Record<string, number>; maxDecisionsInTurn?: number; determinismSeeds?: number };
}
export function doctor(project: Project, opts?: { seeds?: number; decisions?: number; immutabilitySteps?: number; params?: Params; workers?: number; timeoutMs?: number }): Promise<DoctorReport>;
export function formatDoctor(rep: DoctorReport): string;
