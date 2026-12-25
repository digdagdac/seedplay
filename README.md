# SeedPlay

**Run your turn-based sim's real rule code thousands of times from fixed seeds, and get a balance
report — or let an AI agent run the experiments over MCP.**

[한국어 README](https://github.com/digdagdac/seedplay/blob/main/README.ko.md) · [Design](https://github.com/digdagdac/seedplay/blob/main/docs/design.md) · [Protocol](https://github.com/digdagdac/seedplay/blob/main/docs/protocol.md) ·
[Sample report](https://htmlpreview.github.io/?https://github.com/digdagdac/seedplay/blob/main/docs/demo/toy-market-report.html)
([HTML](https://github.com/digdagdac/seedplay/blob/main/docs/demo/toy-market-report.html)) ·
[Contributing](https://github.com/digdagdac/seedplay/blob/main/CONTRIBUTING.md)

![Balance report for the toy game: key numbers per policy and progress curves](https://raw.githubusercontent.com/digdagdac/seedplay/main/docs/demo/toy-market-report.png)

> **Status:** v0.1, early. Node ≥ 22, no runtime dependencies, MIT. On npm as
> [`seedplay`](https://www.npmjs.com/package/seedplay). CI: Linux, macOS, Windows × Node 22 and 24.

## Why

Management, raising, tycoon and roguelite meta-loop games are decided by dozens of turns and
hundreds of path-dependent choices. Balancing them in a spreadsheet or a separate simulation model
means balancing a copy that drifts from the code you ship. SeedPlay runs **the game's own rules**:

- **Real code, not a model.** A small adapter wraps your existing rule functions (the supplied toy
  and VTuber examples are ~230–260 lines).
- **Reproducible.** Every run is a seed; before/after comparisons use the same seeds.
- **Designer metrics.** Progress curves, ending distribution, failure rate, choice diversity,
  dominant strategies, and pacing (decision change rate, stagnant turns) — reported as *candidate
  causes*, not as proof of fun.
- **Agent-ready.** An MCP server lets Claude Code, Codex, Gemini CLI, Cursor or Grok Build run
  sweeps, read reports and play a session step by step, with bounded action lists.

## 60-second quickstart

Requires Node 22 or newer. The package includes the toy game used below.

```sh
mkdir seedplay-demo
cd seedplay-demo
npm init -y
npm install seedplay
npx seedplay doctor --project node_modules/seedplay/examples/toy-market          # determinism, protocol, caps, immutability
npx seedplay run    --project node_modules/seedplay/examples/toy-market --seeds 1000
```

`run` prints a summary and writes `node_modules/seedplay/examples/toy-market/.seedplay/results/<name>.json` plus a
single-file HTML report (inline SVG, no external requests) and a Markdown summary under
`.seedplay/reports/`. 1,000 seeds × 4 policies take about a second on a laptop.

A planted exploit, and a before/after on the same seeds:

```sh
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 1000 --param exploit=true --out rigged   # one persona becomes dominant and is flagged
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 500 --out before
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 500 --param dishFatigue=0.3 --out after
npx seedplay compare node_modules/seedplay/examples/toy-market/.seedplay/results/before.json node_modules/seedplay/examples/toy-market/.seedplay/results/after.json --project node_modules/seedplay/examples/toy-market
npx seedplay sweep --project node_modules/seedplay/examples/toy-market --grid "dishFatigue=0,0.1,0.2,0.3" --seeds 100
```

## Use it on your game

1. **Write an adapter** around your rule code — `describe / reset / decision / step / observe`.
   A turn is split into **stages** with at most 64 actions each (macros allowed), so bots and LLM
   agents can play it. State must be immutable and all randomness must come from the seed.
   See [docs/protocol.md](https://github.com/digdagdac/seedplay/blob/main/docs/protocol.md) and the [worked example](https://github.com/digdagdac/seedplay/blob/main/docs/adapter-vtuber-plan.md).
2. **Add `seedplay.config.json`** at your project root:

   ```json
   {
     "adapter": "tools/seedplay-adapter.cjs",
     "policies": { "careful": { "type": "scripted", "module": "tools/careful.cjs", "params": { "restBelow": 45 } } },
     "defaults": { "policies": ["random", "greedy", "careful"], "seeds": 1000 }
   }
   ```

3. **Install and run** — `npm install --save-dev seedplay` in your game's folder, then
   `npx seedplay doctor --project .`, followed by `run` / `sweep` / `compare`.
   Adapters can be ESM, CommonJS or UMD. Built-in policies: `random`, `greedy` (one-turn lookahead;
   `maxBranch` defaults to 16, configurable up to 64), `greedy:macro`; scripted personas are plain
   JS modules exporting `choose(ctx)`.

| CLI | What it does |
|---|---|
| `doctor` | determinism (same seeds in two fresh workers, opposite order), protocol, action caps, state immutability, termination |
| `run` | seeds × policies → result JSON, HTML and Markdown reports |
| `sweep` | parameter grid (`--grid k=a,b,c`) or seeded samples (`--range k=min:max --samples N`) on the same seeds |
| `compare` | two stored results → deltas per policy, warnings if seeds/policies differ |
| `describe`, `report`, `mcp` | print the game spec, re-render a report, start the MCP server |

## AI agents (MCP)

`npx -y seedplay mcp --project <dir>` is an MCP stdio server (MCP 2025-06-18) with
tools `describe_game`, `run_batch`, `sweep`, `compare_results`, `get_report`, `play_start`,
`play_step`, `play_end`. Tool result text is truncated to an 18,000-byte JSON-escaped budget
(leaving headroom for the JSON-RPC wrapper under 20,000 bytes); `play_step` pages actions 20 at a
time, macros first.

`npx -y` uses the version installed in your game's folder, or downloads SeedPlay on first use. Start the
client from the game's folder; if it starts servers elsewhere, replace `.` with the absolute project
path. On Windows, if the client cannot start `npx`, set the command to `cmd` and put `"/c", "npx"` in
front of the arguments.

**Claude Code** — `.mcp.json` in the project (also read by Grok Build), or
`claude mcp add seedplay -- npx -y seedplay mcp --project .`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "."] } } }
```

**Codex CLI** — `~/.codex/config.toml`

```toml
[mcp_servers.seedplay]
command = "npx"
args = ["-y", "seedplay", "mcp", "--project", "."]
```

**Gemini CLI** — `.gemini/settings.json`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "."] } } }
```

**Cursor** — `.cursor/mcp.json`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "${workspaceFolder}"] } } }
```

**Grok Build** — `.grok/config.toml` (project scope; applies after you trust the folder)

```toml
[mcp_servers.seedplay]
command = "npx"
args = ["-y", "seedplay", "mcp", "--project", "."]
startup_timeout_sec = 120
```

A typical session: *"Run a small sweep over `dishFatigue`, find where the late game stagnates, play
one session with the default actions, propose a constant change, and verify it with
`compare_results` on the same seeds."* The agent edits game constants only through its own editing
tools, with your approval — MCP cannot change config, paths or commands.

## Case study: "작은 방송국" (a 40-quarter VTuber management game)

[digdagdac/vtuber-management-prototype](https://github.com/digdagdac/vtuber-management-prototype) is a
vanilla-JS management game (40 quarters, schedules, staff, projects, events, 20 endings). Its design
notes ask *"does the late game feel repetitive?"*. The game ships a SeedPlay adapter
(`tools/seedplay-adapter.cjs`); each quarter is cut into 6–9 stages and no decision has more than 41
actions. 1,000 seeds × 3 policies (`careful` = the game's own test bot, `trend`, `random`) run in
about 60 s on 8 workers; `doctor` passes with 0 trace mismatches.

![Before/after comparison report for the VTuber game](https://raw.githubusercontent.com/digdagdac/seedplay/main/docs/demo/vtuber-compare-1000.png)

What the **before** run showed ([full case study](https://github.com/digdagdac/seedplay/blob/main/demo/vtuber/README.md)):

- **Late-game stagnation** for every bot: stagnant quarters (relative `fans` growth `< 2%`, which
  includes small positive growth) rise from 1.2% → 21.6% (`careful`) and 7.0% → 23.3% (`trend`)
  between the first and second half; growth is capped by tier ceilings for players who never climb
  tiers.
- **A quarter-31 spike:** among runs with data at Q31, 97.6% of `careful` (n=1,000) and 87.8% of
  `trend` (n=999) record a stagnant Q31 (vs 18.3% and 10.8% at Q30) — a Q30 story beat / Q30→Q31
  transition to check.
- **Ending collapse:** both scripted bots reach the same special ending in ≥ 99.7% of seeds; 10 of 20
  endings are never reached by any policy.

The **after** run tried a candidate two-parameter change (`tierCeilingScale=1.5`, `tierNeedScale=0.7`)
([compare report](https://htmlpreview.github.io/?https://github.com/digdagdac/seedplay/blob/main/docs/demo/vtuber-compare-1000.html),
[HTML](https://github.com/digdagdac/seedplay/blob/main/docs/demo/vtuber-compare-1000.html), [Markdown](https://github.com/digdagdac/seedplay/blob/main/docs/demo/vtuber-compare-1000.md)): late stagnation fell for the tier-climbing `trend`
player (23.3% → 18.5%) but **rose** for `careful` (21.6% → 27.1%), while the ending collapse and the
Q31 spike (97.6% for `careful`, 84.4% for `trend`) barely moved. So this constant change alone did
not resolve late repetition across personas; investigating the storyline/ending structure and testing
more parameter hypotheses are stronger next steps. SeedPlay narrows *where to look*; the designer's
playtest decides.

## Limits (honest)

- **Turn-based, deterministic rules only.** Real-time/action games and rules entangled with an
  engine's frame loop are out of scope. Your rules must be callable as pure functions with seeded
  randomness (`doctor` tells you when they are not).
- **JavaScript adapters only in v0.1.** C#/.NET (pure logic from Unity projects) and a
  language-neutral stdio host are planned for v0.2.
- **Bots are not players.** `greedy` is a one-turn lookahead and can be slow (≈ 15 s per episode on
  the VTuber game); personas are as good as you write them. Metrics flag candidate causes, not fun.
- **Early API** (`0.x`), small project maintained part-time.

## Trust boundary

SeedPlay **executes your project's code** (adapter, scripted policies, game rules) with your
permissions, like `npm test`. Do not run it on untrusted repositories or fork PRs. `worker_threads`
are for parallelism and to hard-stop hung code — **not a sandbox**. Config paths must resolve
(realpath) inside `--project`; files are written only under `<project>/.seedplay/`; the core makes
no network requests. Details: [docs/design.md §7](https://github.com/digdagdac/seedplay/blob/main/docs/design.md#7-trust-boundary-and-security),
[SECURITY.md](https://github.com/digdagdac/seedplay/blob/main/SECURITY.md).

## Prior art

| | Runs your real code | Long-horizon designer metrics | Agent play over MCP |
|---|---|---|---|
| Machinations | no (separate diagram model) | resource flows | no |
| [Kalivra](https://github.com/DevBawky/Kalivra) | no (data/formula model, combat-focused) | combat balance | no |
| SimPy / Mesa | no (re-model in Python) | general simulation | no |
| ML-Agents / Gymnasium / OpenSpiel | yes (as RL environments) | no (agent training) | no |
| Unity Editor MCP servers, playcaller | yes (running editor/UI) | no | UI-level |
| **SeedPlay** | **yes (adapter over rule functions)** | **yes** | **yes, bounded stages** |

More in [docs/design.md §8](https://github.com/digdagdac/seedplay/blob/main/docs/design.md#8-prior-art).

## Roadmap

- **v0.2** — language-neutral stdio adapter host, C#/.NET adapter SDK, comparing git refs, a CI
  balance-diff Action, beam-search policy, Jupyter/pandas example.
- **`@seedplay/assets`** — optional package for consistent generated game art (style guide,
  reference sheets, prompt packets, provenance records, coverage/palette checks).
- **v0.3** — Unity batchmode adapter (experimental), Optuna tuning, Gymnasium wrapper.

## Contributing

Bug reports, adapters for your own games, personas, metrics and docs are welcome — start with
[CONTRIBUTING.md](https://github.com/digdagdac/seedplay/blob/main/CONTRIBUTING.md) ([한국어](https://github.com/digdagdac/seedplay/blob/main/CONTRIBUTING.ko.md)) and
[docs/good-first-issues.md](https://github.com/digdagdac/seedplay/blob/main/docs/good-first-issues.md). Please follow the
[Code of Conduct](https://github.com/digdagdac/seedplay/blob/main/CODE_OF_CONDUCT.md).

```sh
git clone https://github.com/digdagdac/seedplay
cd seedplay
npm ci     # dev dependencies only (official MCP SDK client for conformance tests, TypeScript for type checks)
npm test
```

## License

MIT. The toy game in `examples/` is MIT. The VTuber game is a separate repository (code MIT; its art
is not covered).
