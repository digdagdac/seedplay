# Sim Protocol v0

`protocol: "seedplay/v0"`. JSON Schema: [`src/protocol/sim-protocol-v0.schema.json`](../src/protocol/sim-protocol-v0.schema.json).

SeedPlay drives a game through an **adapter**: a JS module (ESM, CommonJS or UMD) that wraps the
game's real rule code. The harness never sees rendering, input or storage; it only sees the
values below.

```ts
interface SimAdapter {
  describe(): GameSpec;
  reset(seed: string, params: Params, scenario?: Scenario): State;
  decision(state: State): Decision | null;          // null → terminal
  step(state: State, actionId: string): StepResult;  // { state, events?, terminal?, outcome? }
  observe(state: State): Observation;                // { stats: {k: number}, tags?: string[] }
  outcome?(state: State): Outcome | null;            // used when decision() returns null
}
interface Decision { stage: string; turn: number; actions: Action[]; defaultActionId?: string; prompt?: string }
interface Action   { id: string; label: string; macro?: boolean; tags?: string[] }
interface StepResult { state: State; events?: GameEvent[]; terminal?: boolean; outcome?: Outcome }
interface GameEvent { id: string; kind?: string; text?: string }
interface Outcome  { id: string; failed?: boolean; cause?: string; score?: number; label?: string }
```

The module may export the adapter as `default`, as `module.exports`, as `adapter`, or as a factory
(`createAdapter(options)` or a default function) that receives `adapterOptions` from the config.

## Rules

| Rule | Why | Checked by |
|---|---|---|
| `reset`, `decision`, `step`, `observe` are **deterministic** functions of their inputs (seed, params, scenario, actions). No `Math.random`, `Date`, I/O, or module-level mutable state | Same seed ⇒ same trace | `doctor` determinism (same seeds twice: a fresh worker in forward order, then fresh worker(s) in reverse order) |
| `decision` and `step` **never mutate** the input state; `step` returns a new state | Greedy branching reuses states without copying; agents can rewind | `doctor` immutability (fingerprint before/after) |
| `actions.length ≤ maxActions` (spec, default and hard cap **64**), and `≤ stage.maxActions` when set | Bounded branching for bots and LLM agents | every run (episode error) and `doctor` |
| `label ≤ 80` chars, action ids unique within a decision, `defaultActionId` ∈ actions | Small, unambiguous MCP responses | `doctor` |
| A turn has at most `maxDecisionsPerTurn` (default 64) decisions | Catches loops such as buy/sell or hire/fire in a shop stage | every run and `doctor` termination |
| `turn` never decreases; the **first decision with a higher turn** marks the end of the previous turn | Per-turn metrics; greedy rollouts are evaluated after the turn advances | every run |
| Episodes end (terminal `step` or `decision() === null`) within `maxStepsPerEpisode` | Runaway protection | every run; worker timeout kills hung code |

## Staged decisions

A turn is split into **stages** (decision points). The adapter keeps a draft of the in-progress
turn **inside the state** (immutably) and only calls the game's commit function once the draft is
complete. Example (Lantern Market): `shop* → plan → menu → event? → settle`.

- **Macro actions** (`macro: true`) fill several choices at once, e.g. the game's own
  "policy presets". Greedy evaluates macros first (implicit `macro` tag), `greedy:macro` evaluates
  only macros, MCP `play_step` lists macros first.
- **Shop-like stages** must terminate: offer a `done` action, cap purchases per turn, and never
  offer an action that undoes one taken in the same turn (no hire→fire→hire).
- **Mini-games / real-time parts** are replaced by a discrete model (e.g. skill bands
  `perform:low|mid|high`, or `delegate`).

## GameSpec

```jsonc
{
  "protocol": "seedplay/v0", "id": "lantern-market", "name": "…", "version": "1.0.0",
  "maxActions": 64, "maxTurns": 60, "maxDecisionsPerTurn": 8, "maxStepsPerEpisode": 100000,
  "stages": [{ "id": "plan", "label": "…", "perTurn": true, "maxActions": 41 }],
  "stats":  [{ "id": "rep", "primary": true }, { "id": "cash" }],          // observe().stats keys
  "endings": [{ "id": "bankrupt", "failure": true }, { "id": "famous" }],   // for unreached-ending reports
  "paramsSchema":   { "type": "object", "properties": { … } },             // JSON Schema; defaults applied
  "scenarioSchema": { "type": "object", … },                              // optional
  "metrics": { "primary": "rep", "score": "rep", "stagnantDelta": 0.02, "changeStages": ["plan", "menu"], "window": 4 },
  "greedy":  { "objective": { "rep": 1, "cash": 0.05 }, "tagPriority": ["macro", "sell"], "maxBranch": 16 }
}
```

- `params` passed to `reset` are resolved the same way by every entry point (`run`, `sweep`,
  `doctor`, MCP `run_batch`/`sweep`/`play_start`): `paramsSchema` defaults < the project's
  `seedplay.config.json` `defaults.params` < per-call overrides (`--param`, tool `params`), merged per
  top-level key, then validated against `paramsSchema`.
- `metrics.score`: a stat id or `"outcome.score"`. Used for dominance and score distributions.
- `metrics.changeStages`: stages whose per-turn choice is compared turn-to-turn (decision change
  rate). Defaults to stages with `perTurn: true`.
- `metrics.stagnantDelta`: a turn is *stagnant* when the primary stat grows less than this
  fraction (relative) during it.
- `greedy.objective`: weighted sum of stats evaluated on the state after the turn advances.

## Greedy policy

For each candidate at a decision point: `step` it, then roll out with each later decision's
`defaultActionId` (or its first action) until the **first decision of the next turn** (or a
terminal), and evaluate `objective` there. Failure endings score `-1e12 + objective`.
At most `maxBranch` candidates (default `16`, configurable up to `64`) are evaluated; when more are
offered, actions are ranked by the
smallest index of any of their tags in `tagPriority` (`macro` is implicit for macro actions),
untagged last, ties in adapter order; the default action is always included. Fully deterministic.

## Trust boundary

SeedPlay executes the adapter, scripted policies and game code with the same permissions as
`npm test`. `worker_threads` give parallelism and a hard stop (`worker.terminate()`) for hung
episodes, plus a heap limit (`resourceLimits`) — they are **not a sandbox**. Do not run untrusted
repositories or fork PRs. All config paths are resolved with `realpath` and must stay inside
`--project`; output is written only under `<project>/.seedplay/`.
