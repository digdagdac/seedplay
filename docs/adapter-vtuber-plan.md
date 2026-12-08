# Worked example: the "작은 방송국" (VTuber management) adapter spec

This is the spec that was used to add params injection and a SeedPlay adapter to
[digdagdac/vtuber-management-prototype](https://github.com/digdagdac/vtuber-management-prototype)
(implemented there: `prototype/params` + `VT.withParams`, `tools/seedplay-adapter.cjs`,
`seedplay.config.json`). It is kept as a worked example of mapping a real management game onto
[Sim Protocol v0](protocol.md): which stages to cut a turn into, how to keep every decision under the
action cap, and what to test on the game side. `demo/vtuber/probe-adapter.cjs` in this repo is the
earlier read-only prototype of the same mapping.

The game's code is MIT; its art is not covered by that license (see the game repository).

## 1. Params injection (game repo)

- Add a params layer so every tunable constant the adapter exposes comes from one object, with
  **defaults identical to today's constants**. Suggested shape: `prototype/params.js` (UMD like the
  other modules) exporting `DEFAULTS` and `merge(overrides)`, and a factory on core, e.g.
  `VT.withParams(params) → api` (same API as `VT`, isolated constants). The browser keeps using the
  default instance; `app.js` must not change behaviour.
- **No module-level mutation.** Two `withParams` instances in one process must not affect each other
  (the probe's global overwrite is exactly what this replaces). SeedPlay runs several episodes per
  worker; greedy branches share states.
- Minimum params (so the demo reproduces):

| param | default | maps to |
|---|---|---|
| `tierCeilingScale` | 1 | `TIERS[*].ceiling` × scale |
| `tierNeedScale` | 1 | `TIERS[*].need` × scale |
| `leapCostScale` | 1 | `TIERS[*].leapCost` × scale |
| `liveFans` | 0.05 | `LIVE.fans` |
| `autoScore` | 0.5 | `AUTO.score` |

  Recommended next (the designer decides): `LIVE.chance`, `AUTO.veteran`, staff salaries, project prices,
  `FIT` / `FIT_Q`, goal thresholds (`goalFans`, `goalCash`), deck weights. Each needs a JSON Schema
  entry with `minimum`/`maximum`/`default` in the adapter's `paramsSchema`.
- `rule checks`: all **73** existing checks (`npm test`: core 45, career 10, production 8,
  workshop 10) must stay green unchanged. Add a check that `withParams({})` deep-equals today's
  constants and that a non-default instance leaves the default instance untouched.
- Licensing chores: add `LICENSE` (MIT, code), update `CREDITS.md` L9 to "code MIT; art not
  covered" (the art wording is the game author's decision).

## 2. Adapter: `tools/seedplay-adapter.cjs` (game repo)

CommonJS. Export the adapter object (or `createAdapter(options)`). Requires `../prototype/core.js`
via `withParams`. Also add `seedplay.config.json` at the game repo root:

```json
{
  "adapter": "tools/seedplay-adapter.cjs",
  "policies": {
    "careful": { "type": "scripted", "module": "tools/seedplay-personas.cjs", "params": { "persona": "careful" } },
    "trend":   { "type": "scripted", "module": "tools/seedplay-personas.cjs", "params": { "persona": "trend" } }
  },
  "defaults": { "policies": ["random", "greedy", "careful", "trend"], "seeds": 1000, "seedPrefix": "STUDIO-" },
  "limits": { "episodeTimeoutMs": 120000 }
}
```

(Paths must stay inside the repo; SeedPlay rejects `..`, absolute paths and link escapes.)
`tools/seedplay-personas.cjs` = port of `demo/vtuber/personas.cjs`.

### GameSpec (must match so demo/report configs carry over)

- `protocol: "seedplay/v0"`, `id: "vtuber-small-station"`, `version: "core-v4-params1"` (bump on rule changes),
  `maxActions: 64`, `maxTurns: 40`, `maxDecisionsPerTurn: 20`.
- `stats` (≤ 10, numeric): `fans` (primary), `cash`, `health`, `trust`, `tier`, `charm`, `talk`, `game`, `song`, `gear`.
- `endings`: all 20 of `VT.endings`; `failure: true` for `bankrupt`, `burnout`, `independent`.
- `metrics: { primary: "fans", score: "fans", stagnantDelta: 0.02, changeStages: ["schedule","theme","concept"], window: 4 }`.
- `greedy: { objective: { fans: 1, cash: 1, trust: 5, health: 3 }, tagPriority: ["macro","stream","trend","fit"], maxBranch: 16 }`.

### State

A wrapper `{ g, draft, shopN, hired[], fired[], followupDone }` where `g` is the core state.
**Never mutate** the input wrapper or `g`; every transition returns new objects (core functions
already clone). `doctor` fingerprints states before/after and fails on mutation.

### Stage mapping (one quarter = one `turn` = `g.q`)

| # | stage | when | actions (ids) | max | transition |
|---|---|---|---|---|---|
| 1 | `goal` | `goalOpen(g)` | `yearGoals(g)` ids | 3 | `setGoal` |
| 2 | `followup` | `followup(g)` non-null and not answered/skipped this quarter | affordable option ids + `skip` | 3 | `respondFollowup(g,id)`; `skip` only sets `followupDone` (core `defer`s on `start`) |
| 3 | `shop` | until `done` or **3 shop actions this quarter** | `done`, `buy_gear`, `hire:<staff>`, `fire:<staff>`, `buy_project:<id>` (only legal+affordable) | ≤ 20 | `upgrade` / `hire` / `fire` / `buyProject`. **No loops:** never offer `fire:x` for staff hired this quarter, nor `hire:x` for staff fired this quarter; after 3 actions only `done`; the stage is skipped when only `done` is possible |
| 4 | `schedule` | draft has no plan | 5 macros `preset:<policy>` (`macro: true`) + 35 `slots:sAtBcCrD` | 40 | draft.plan; a plan with `stream: 0` calls `core.start` immediately with topic `talk`, concept `cozy`, `regular` |
| 5 | `theme` | stream > 0 | `talk`, `game`, `song` (trend tagged `trend`, default) | 3 | draft.topic |
| 6 | `concept` | after theme | 6 concepts (fit ≥ 4 tagged `fit`) | 6 | draft.concept |
| 7 | `options` | after concept | `<program>[+amb][+leap]` for `regular` + unlocked programs of that topic (`programInfo` doesn't throw); `+leap` only when `leapInfo(g).open && cash ≥ cost` | 8 | **`core.start(g, plan, topic, ambitious, leap, concept, program)`** — the only place `start` is called; emit event `event:<pending.event.id>` |
| 8 | `event` | `phase === 'event'` | option ids, plus `<id>@archive` when stream and `archiveTarget(g)` | ≤ 8 | stream: `beginProduction(g, id, effort)`; no stream: `goLive(g, id)` (settles) |
| 9 | `production` | `phase === 'production'` and workshop step 3 without a choice | affordable `workChoices` | 4 | `chooseProduction`; ticks before/after are automatic (`productionTick` until step 6, then `launchProduction`) |
| 10 | `live` | `phase === 'live'` | `delegate` (only if `staffFor(g, kind)`), `perform:low|mid|high`, `cue` (only if workshop `cue && !cueUsed`), `skip` | 5 | `perform:*` → `finishLive(g, bandInput)`; `delegate` → `finishLive(g, {auto:true})`; `skip` → `finishLive(g, null)`; **`cue` → `usePreparedCue(g)` and stay in `live`** (once) |

After every step, run automatic phases: production ticks/launch, and **`phase === 'result'` →
`advance(g)` inside the same step** (reset draft/shop counters). So the next decision already
belongs to the next quarter; SeedPlay's greedy evaluates its rollout there (after advance), and
per-turn metrics read the post-settlement state. When `g.ending` is set, return
`{ terminal: true, outcome: { id: ending.id, failed: !!ending.cause, cause, score: g.fans } }`.

`bandInput(live, f)` (f = 0.3 / 0.6 / 0.9): `assist` → `{hits: round(f·cues)}`; `sing` →
`{perfect: round(0.6·f·n), good: round(0.4·f·n)}`; round kinds → the first `round(f·n)` target
round ids as `hits` (`aim`: enemy rounds only); `chat` → block the first `round(f·toxic)` toxic ids,
mention the first `round(f·min(3, good))` good ids. Deterministic; no `Math.random`.

Labels: Korean game text is fine; keep ≤ 80 chars (`seedplay/sdk` `label()` helper). Prompts ≤ 300.

### Optional: parity mode

The existing test bot (`verify-core.cjs` `play()`) settles with `resolve(s, choice)` (mini-game
skipped, no production). Add `adapterOptions.flow: "resolve"` so `event` calls `resolve(g, id)`
directly; then a `careful` persona run must reproduce `trace(seed, …, careful)` from the tests for
the same seeds (final `fans`, `cash`, ending id). This is the "careful vs scripted
policy" check.

## 3. Acceptance (run in the game repo, SeedPlay from this repo)

```sh
npm test                                                         # 73 checks green
node <seedplay>/bin/seedplay.js doctor --project . --seeds 1000 --decisions 10000   # all PASS
node <seedplay>/bin/seedplay.js run --project . --policies careful --seeds 1000      # < 60 s; report time
node <seedplay>/bin/seedplay.js run --project . --policies careful,trend,random --seeds 1000 --out before-1000
node <seedplay>/bin/seedplay.js run --project . --policies careful,trend,random --seeds 1000 \
     --param tierCeilingScale=1.5 --param tierNeedScale=0.7 --out after-1000
node <seedplay>/bin/seedplay.js compare .seedplay/results/before-1000.json .seedplay/results/after-1000.json --project .
```

Must hold: doctor PASS (determinism 0 mismatches, ≤ 41 actions per decision, termination,
immutability); `before-1000` numbers match the probe demo in
`demo/vtuber/README.md` (same seeds, same default constants → identical metrics, modulo the
version string); `.seedplay/` is git-ignored in the game repo. Add a node:test in the game repo that
runs the adapter for a few seeds and checks `shop` never exceeds 3 actions per quarter and that
`hire:x`/`fire:x` never both happen for the same staff in one quarter.

Watchlist items covered by SeedPlay itself (no game work needed): greedy `maxBranch` (default 16,
configurable up to 64) + tag priority + after-advance evaluation; Windows-safe path containment;
worker termination of hung adapters; MCP tool result text bounded to an 18,000-byte JSON-escaped
budget (under 20,000 bytes with wrapper). `art.js` parsing is out of v0.1 scope.
