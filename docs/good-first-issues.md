# Starter tasks (good first issues)

These will become GitHub issues labelled `good first issue` / `help wanted`. Until then, comment on
or open an issue naming the task number before you start, so two people don't build the same thing.
Every task needs a test in `test/` (see [CONTRIBUTING.md](../CONTRIBUTING.md)).

Most tasks only touch one module; the toy game (`examples/toy-market`) is the place to try them.

| # | Level | Area | Task | Where to start |
|---|---|---|---|---|
| 1 | good first | policy | **"Health first" persona** for the toy game: rest whenever stamina is below a threshold, otherwise follow `steady` | `examples/toy-market/policies/persona.js`, config `policies` |
| 2 | good first | policy | **"Max income" persona**: always pick the action with the highest immediate cash | same |
| 3 | good first | policy | **epsilon-greedy** built-in: greedy with probability 1−ε, random otherwise (seeded) | `src/policies/` |
| 4 | good first | policy | **macro-only** policy: choose only `macro: true` actions when any exist, random otherwise | `src/policies/` |
| 5 | good first | metric | **First-failure turn distribution** per policy (histogram + median) in the report | `src/metrics/index.js`, `src/report/html.js` |
| 6 | good first | metric | **Hoarding detector**: turns where a resource only accumulates and is never spent | `src/metrics/` |
| 7 | good first | metric | **Action-cap headroom**: average and max actions per stage vs. the cap | `src/metrics/summary.js` |
| 8 | good first | report | **Print stylesheet** for the HTML report (light colors, no hover elements, page breaks between sections) | `src/report/html.js` |
| 9 | good first | report | **Markdown sparklines** (▁▂▃▅▇) for per-turn series in `.md` reports | `src/report/markdown.js` |
| 10 | good first | cli | **Seed range syntax** `--seeds 1..1000` and `--seeds-file seeds.txt` | `src/cli/args.js`, `src/core/runner.js` (`expandSeeds`) |
| 11 | good first | cli | **CSV export** of per-episode outcomes (`--csv`) | `src/cli/main.js`, `src/core/result.js` |
| 12 | good first | doctor | **Non-determinism hints**: when determinism fails, scan the adapter source for `Math.random`, `Date`, `performance.now` and point at the lines | `src/doctor.js` |
| 13 | good first | doctor | **Better action-cap failures**: show the stage, turn, seed and the first few action ids that exceeded the cap | `src/doctor-play.js` |
| 14 | good first | example | **Mini "café management" example game** (MIT, ≤ 300 lines) with a planted dominant strategy and a test | `examples/` |
| 15 | good first | example | **Mini "farm raising" example game** with seasons and a failure ending | `examples/` |
| 16 | good first | mcp | **Replay a saved `play_*` session trace** with `seedplay replay <trace>` and verify it reproduces | `src/mcp/session-worker.js`, `src/cli/extra.js` |
| 17 | intermediate | policy | **Beam search** policy (width k, depth = rest of the turn), bounded like `greedy` | `src/policies/greedy.js` |
| 18 | intermediate | metric | **Sensitivity analysis** from a `sweep` (tornado chart: which param moves the headline metrics most) | `src/sweep.js`, `src/report/` |
| 19 | intermediate | compare | **Bootstrap confidence intervals** for `compare` deltas, flag changes inside the noise | `src/report/compare.js` |
| 20 | intermediate | sdk | **Adapter template generator** `seedplay init` (writes an annotated adapter + config + doctor run) | `src/cli/`, `src/sdk/` |

Later (open when v0.2 work starts): C#, Python and GDScript adapters over the stdio host;
`@seedplay/assets` check rules and per-tool prompt packet templates. Translations (README, protocol,
reports) are welcome at any time, in batches per language.
