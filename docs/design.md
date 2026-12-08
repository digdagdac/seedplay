# SeedPlay design (v0.1)

Technical design of SeedPlay: scope, protocol, architecture, metrics, trust boundary and roadmap.
The wire-level contract is in [protocol.md](protocol.md); this document explains why it looks the way it does.

## 1. Problem

Long-horizon sims (management, raising, tycoon, roguelite meta-loops) are made of dozens of turns and
hundreds of path-dependent decisions. Designers usually balance them by playing, by hand-made
spreadsheets, or in a separate model (Machinations-style diagrams) that drifts away from the code that
actually ships. Questions like "does every run end the same way?", "is there one right build?" or
"why does the late game feel repetitive?" need many complete runs of the **real rules**, from
reproducible seeds, summarised in designer terms.

## 2. Scope

**SeedPlay** runs a turn-based game's real rule code headlessly, thousands of times from fixed seeds,
and reports balance, pacing and dominant strategies. AI agents can run the same experiments, and play
single sessions step by step, over MCP.

v0.1 contains:

| Part | Content |
|---|---|
| Sim Protocol v0 | Spec and JSON Schema; staged decisions with bounded action lists (§3) |
| JS SDK (in-process) | `seedplay` and `seedplay/sdk` entry points, typed (`types/*.d.ts`) |
| CLI | `run`, `sweep` (grid and seeded random samples), `compare a.json b.json` (two stored results), `doctor`, `describe`, `report`, `mcp` |
| Policies | `random`, `greedy` (+ `greedy:macro`), scripted policies/personas (§4) |
| Metrics and reports | Six metric families (§5); result JSON, single-file HTML (inline SVG), Markdown |
| MCP (stdio) | `describe_game`, `run_batch`, `sweep`, `compare_results`, `get_report`, `play_start` / `play_step` / `play_end` |
| Examples | MIT toy game `examples/toy-market`; the VTuber management game as a real-world case study |

Out of scope for v0.1: real-time/action genres, non-JS adapters, comparing git refs, a hosted service.

## 3. Sim Protocol v0 and the action explosion

A whole turn of a management game, expressed as one action, explodes combinatorially. In the VTuber
case study one quarter combines a 4-slot schedule (35 multisets) × 3 topics × 6 concepts × options ×
shop purchases × yearly goals: thousands of joint actions, too many for bots or an LLM.

Design rules:

1. **Staged decisions.** A turn is split into decision points (`stage`), each a short list of actions.
2. **Action cap.** Every decision has `actions.length ≤ maxActions` (≤ 64). `doctor` checks this with
   random play and fails on violations.
3. **Macro actions.** One action may fill several stages (e.g. the game's own "operating policy"
   presets); choosing a macro skips the stages it covers. Agents see macros first.
4. **Immutable state.** `step(state, id)` returns a new state; branching (greedy lookahead) only
   costs a copy. `doctor` fingerprints states before and after each call.
5. **Determinism.** All randomness comes from the seed. `doctor` replays the same seeds in two fresh
   worker threads, in opposite order, and compares trace hashes.

```ts
interface SimAdapter<S> {
  describe(): GameSpec;                              // stages, stats, endings, paramsSchema, caps
  reset(seed: string, params: Params, scenario?: unknown): S;
  decision(state: S): Decision | null;               // null → terminal
  step(state: S, actionId: string): StepResult<S>;   // { state, events?, terminal?, outcome? }
  observe(state: S): Observation;                    // numeric stats (+ tags)
  outcome?(state: S): Outcome | null;
}
```

Params come from the game's `paramsSchema` (JSON Schema). Every entry point resolves them the same
way: schema defaults < the project's `defaults.params` < per-call overrides, then validation.

In the VTuber game a quarter runs through 6–9 decision points (goal, followup, shop, schedule, theme,
concept, options, event, production, live) and no decision has more than 41 actions.

## 4. Policies

- `random`: uniform, seeded per (seed, policy).
- `greedy`: for each action at the current decision (at most `maxBranch` branches, default `16`,
  configurable up to `64`, sampled by tag priority, the default action always included), copy the
  state, roll out to the end of the turn with default actions, and score the configured objective on
  the **next** turn's first decision (after the turn has settled). `greedy:macro` evaluates macros
  only.
- Scripted: a JS module exporting `choose(ctx)` or `createPolicy(params)`. Personas are scripted
  policies with parameters in `seedplay.config.json`.

## 5. Metrics

| Metric | Definition | Designer question |
|---|---|---|
| Progress | p10/p50/p90 of every stat per turn | How fast do players grow, where do they get stuck? |
| Endings | ending share per policy, endings no policy reached | Do runs end differently? |
| Failure | failure rate, causes, turn of failure | Are there difficulty cliffs? |
| Choice diversity | per-stage entropy, same-choice repeat rate, windowed entropy by turn | "Do I pick the same thing every time?" |
| Dominance | score gap between policies/personas, per-seed win share (flag at ≥ 60%) | Is there one right build? |
| Pacing | per-turn decision change rate, stagnant-turn ratio (early vs late half), new-event intervals | "Does the late game feel repetitive?" |

Metric changes are reported as **candidate causes**, never as proof that a game became more fun; the
designer's own playtest judgment goes next to the numbers.

Reports: result JSON (versioned; params, policies, seed range, per-episode outcomes), a single-file
HTML report with inline SVG and no external requests, and a Markdown summary. `compare` warns when the
two results used different seeds or policies.

## 6. Architecture

```
 AI agent (Claude Code / Codex / Gemini CLI / Cursor / Grok Build)
        │ MCP stdio (JSON-RPC 2.0, MCP 2025-06-18)
        ▼
 ┌──────────────────────────── seedplay (Node ≥ 22, no runtime deps) ────────────────────────────┐
 │ MCP server │ CLI: run · sweep · compare · doctor · describe · report                          │
 │ Runner: seeds × policies × params → worker_threads pool (parallelism + per-episode timeout)   │
 │ Isolated worker for describe() and doctor's strict play (stall timeout)                      │
 │ Policies: random · greedy · scripted ;  play_* sessions (one worker each)                   │
 │ Metrics (6) → JSON · HTML (inline SVG) · Markdown                                           │
 └───────────────────────────────────┬──────────────────────────────────────────────────────────┘
                                     │ in-process JS adapter (ESM, CommonJS or UMD)
                                     ▼
                     your game's rule modules (pure, deterministic)
```

MCP tool result text is truncated to an 18,000-byte JSON-escaped budget so tool-call results stay
under 20,000 bytes (Grok Build's default tool-result cap) with headroom for the JSON-RPC wrapper:
`play_step` pages actions 20 at a time, and reports are fetched by section. The MCP server is
hand-written to keep zero runtime dependencies (fast local Node startup without installing runtime
packages); conformance is tested in CI with the official `@modelcontextprotocol/sdk` client over real
stdio.

## 7. Trust boundary and security

SeedPlay **executes your project's code** (adapter, scripted policies, game rules) with your
permissions — the same trust level as running `npm test`.

| Area | Rule |
|---|---|
| Untrusted code | Do not run SeedPlay on untrusted repositories or fork PRs. If you must, use a throwaway container/VM without secrets or network. CI here only runs this repository's code and the MIT toy game. |
| Config and paths | Config is read only from the `--project` root. Every path (adapter, policies, outputs) is resolved with realpath and must stay inside the project; `..`, absolute paths and link escapes are refused. Output directories are checked level by level before anything is created. |
| Writes | Only under `<project>/.seedplay/`. |
| MCP | Only adapters/policies registered in the config run. MCP cannot change config, paths, commands or plugins. Params and scenarios are validated against the game's JSON Schema. Game text in responses is data, length-limited. |
| worker_threads | Used for parallelism and to hard-stop hung code (`terminate()`), with memory limits. They are **not a sandbox**. `--workers 0` runs in-process without hang protection. |
| `play_*` sessions | 4 open, 30-minute idle TTL, 5,000 steps each, 100 per server; a hung call terminates the session's worker. |
| Network | The core makes no network requests. |

## 8. Prior art

| Project | What it does | Difference |
|---|---|---|
| [Machinations](https://machinations.io) | Commercial resource-flow diagrams | A separate model that can drift from the shipped code |
| [Kalivra](https://github.com/DevBawky/Kalivra) | Turn-based combat balance GUI, Monte Carlo over stats/curves | Data/formula model, combat-focused; does not run game code |
| [SimPy](https://gitlab.com/team-simpy/simpy), [Mesa](https://github.com/mesa/mesa) | General discrete-event / agent-based simulation | General libraries; the game must be re-modelled in Python; no designer metrics |
| [ML-Agents](https://github.com/Unity-Technologies/ml-agents), [Gymnasium](https://github.com/Farama-Foundation/Gymnasium), [OpenSpiel](https://github.com/google-deepmind/open_spiel) | RL environments | Built to train agents, not to report balance to designers (the protocol borrows Gymnasium's shape) |
| [OpenGame](https://github.com/nexu-io/opengame) | All-in-one game-creation agent with templates | A creation platform; SeedPlay attaches to an existing game's rules |
| Unity Editor MCP servers, [playcaller](https://github.com/takashicompany/playcaller) | Drive a running editor / UI input | UI-level playtesting, not long-horizon rule balance |

Research background: RuleSmith ([arXiv 2602.06232](https://arxiv.org/abs/2602.06232)),
The Sims Mobile agent-based balancing ([arXiv 1811.06962](https://arxiv.org/abs/1811.06962)).

## 9. Roadmap

| Version | Content |
|---|---|
| v0.2 | Language-neutral stdio JSON-RPC adapter host; C#/.NET adapter SDK (pure C# logic from Unity projects); comparing git refs (refs resolved to SHAs, no hooks); CI balance-diff Action; beam-search policy; Jupyter/pandas example |
| `@seedplay/assets` | Optional package in this repo for consistent generated art: style guide, reference sheets, prompt packets, provenance sidecars, coverage/palette checks, contact sheets. No paid APIs; manifests are parsed, never executed |
| v0.3 | Unity batchmode adapter (experimental), Optuna-based tuning, Gymnasium wrapper, Playwright UI-check MCP wrapper |

## 10. Validation (v0.1)

| Check | Method | Result |
|---|---|---|
| Determinism | `doctor` on the toy game (200 seeds) and the VTuber game (50–1,000 seeds) | 0 trace mismatches |
| Action cap | `doctor` random play, 10,000 decisions | VTuber ≤ 41 actions per decision |
| Speed | VTuber game, 1,000 seeds × 40 quarters × 3 policies | ≈ 60 s on 8 workers (Windows 11, Node 26) |
| Metric validity | Toy game with a planted dominant strategy (`--param exploit=true`) | The planted persona is ranked first and flagged |
| MCP | Official SDK client over stdio, MCP Inspector CLI, response-size test on a wide game | Pass |
| Security | Configs pointing outside the project, junction escapes, schema-invalid params, infinite loops in describe/reset/step, session limits | Refused or terminated with an error |
