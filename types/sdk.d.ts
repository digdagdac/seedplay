// Type declarations for `seedplay/sdk` (adapter authoring) and the Sim Protocol v0 shapes.
// Runtime: src/sdk/index.js. Protocol reference: docs/protocol.md.
// test/types.test.js checks that every runtime export is declared here and vice versa.

export type State = unknown;
export type Params = Record<string, unknown>;

export interface Action { id: string; label: string; macro?: boolean; tags?: string[] }
export interface Decision { stage: string; turn: number; actions: Action[]; defaultActionId?: string; prompt?: string }
export interface GameEvent { id: string; kind?: string; text?: string }
export interface Outcome { id: string; failed?: boolean; cause?: string; score?: number; label?: string }
export interface StepResult<S = State> { state: S; events?: GameEvent[]; terminal?: boolean; outcome?: Outcome }
export interface Observation { stats: Record<string, number>; tags?: string[] }

export interface StageSpec { id: string; label?: string; maxActions?: number; perTurn?: boolean }
export interface StatSpec { id: string; label?: string; primary?: boolean }
export interface EndingSpec { id: string; label?: string; failure?: boolean }
export interface MetricsConfig { primary?: string; score?: string; stagnantDelta?: number; changeStages?: string[]; window?: number }
export interface GreedyConfig { objective?: Record<string, number>; tagPriority?: string[]; maxBranch?: number }

/** What an adapter's describe() returns. */
export interface GameSpec {
  protocol: 'seedplay/v0';
  id: string; name?: string; version: string;
  maxActions?: number; maxTurns?: number; maxDecisionsPerTurn?: number; maxStepsPerEpisode?: number;
  stages: StageSpec[];
  stats: StatSpec[];
  endings?: EndingSpec[];
  paramsSchema?: object; scenarioSchema?: object;
  metrics?: MetricsConfig;
  greedy?: GreedyConfig;
}

/** A spec after normalizeSpec(): defaults filled in. */
export interface NormalizedSpec extends GameSpec {
  maxActions: number; maxDecisionsPerTurn: number; maxStepsPerEpisode: number;
  endings: EndingSpec[];
  paramsSchema: object;
  metrics: Required<Pick<MetricsConfig, 'primary' | 'score' | 'stagnantDelta' | 'changeStages' | 'window'>>;
  greedy: Required<GreedyConfig>;
}

export interface SimAdapter<S = State> {
  describe(): GameSpec;
  reset(seed: string, params: Params, scenario?: unknown): S;
  decision(state: S): Decision | null;
  step(state: S, actionId: string): StepResult<S>;
  observe(state: S): Observation;
  outcome?(state: S): Outcome | null;
}

export interface Rng { next(): number; int(n: number): number; pick<T>(xs: readonly T[]): T }

/** Argument of a policy's choose(); scripted policies also get their config `params`. */
export interface PolicyContext<S = State> {
  decision: Decision; state: S; adapter: SimAdapter<S>; spec: NormalizedSpec; seed: string;
  rng: Rng; params: Record<string, unknown>; observe(): Observation;
}

export interface ValidationError { path: string; message: string }

export const PROTOCOL: 'seedplay/v0';
export const MAX_ACTIONS_LIMIT: 64;
export const LABEL_MAX: 80;

export class ProtocolError extends Error {
  constructor(message: string, details?: unknown);
  details: unknown;
}

/** Validate and fill defaults of a describe() result. Throws ProtocolError. */
export function normalizeSpec(raw: unknown): NormalizedSpec;
/** Every protocol problem with one decision (doctor's strict check). Empty = valid. */
export function strictDecisionErrors(decision: unknown, spec: NormalizedSpec): string[];
/** Validate a value against the JSON Schema subset SeedPlay supports. Empty = valid. */
export function validate(schema: object, value: unknown, opts?: { root?: object; maxErrors?: number }): ValidationError[];
/** Copy of `value` with schema `default`s filled in. */
export function applyDefaults<T = unknown>(schema: object, value: T): T;

export function defineAdapter<S>(adapter: SimAdapter<S>): SimAdapter<S>;
export function multisets<K extends string>(items: K[], k: number): Record<K, number>[];
export function label(s: unknown, max?: number): string;
export function deepFreeze<T>(v: T): T;
