# Demo: "작은 방송국" (VTuber management game) — 40-quarter repetition, before/after

First SeedPlay case study. The game is [digdagdac/vtuber-management-prototype](https://github.com/digdagdac/vtuber-management-prototype)
(vanilla JS, MIT code). It now ships its own adapter (`tools/seedplay-adapter.cjs`, params injected via
`VT.withParams`); running SeedPlay against the game repository reproduces the numbers below exactly
(re-checked 2026-12-06: same p50/means/failure rates for all three policies on seeds `STUDIO-1..1000`).

This folder keeps the earlier **probe** setup (`probe-adapter.cjs`), which loads the game's rule modules
read-only from a checkout and applies params by overwriting exported objects. It is used by an optional
test (`SEEDPLAY_VTUBER_ROOT`). New work should use the game repository's own adapter
(`<seedplay>` is a SeedPlay clone; with the npm package, write `npx seedplay` instead of
`node <seedplay>/bin/seedplay.js`):

```sh
git clone https://github.com/digdagdac/vtuber-management-prototype vt && cd vt
node <seedplay>/bin/seedplay.js doctor --project . --seeds 1000 --decisions 10000
node <seedplay>/bin/seedplay.js run --project . --policies careful,trend,random --seeds 1000 --out before-1000
node <seedplay>/bin/seedplay.js run --project . --policies careful,trend,random --seeds 1000 \
  --param tierCeilingScale=1.5 --param tierNeedScale=0.7 --out after-1000
node <seedplay>/bin/seedplay.js compare .seedplay/results/before-1000.json .seedplay/results/after-1000.json --project .
```
## Reproduce with the probe (this folder)

```sh
export SEEDPLAY_VTUBER_ROOT=/path/to/vtuber-management-prototype   # PowerShell: $env:SEEDPLAY_VTUBER_ROOT="..."
node bin/seedplay.js doctor --project demo/vtuber --seeds 10 --decisions 3000
node bin/seedplay.js run --project demo/vtuber --seeds 1000 --policies careful,trend,random --out before-1000
node bin/seedplay.js run --project demo/vtuber --seeds 1000 --policies careful,trend,random \
  --param tierCeilingScale=1.5 --param tierNeedScale=0.7 --out after-1000
node bin/seedplay.js compare demo/vtuber/.seedplay/results/before-1000.json demo/vtuber/.seedplay/results/after-1000.json --project demo/vtuber
```

Measured on Windows 11, Node 26, 8 workers (2026-12-06): `doctor` all checks pass (determinism
across threads, immutability, ≤ 41 actions per decision, ≤ 13 decisions per quarter);
**careful × 1,000 seeds × 40 quarters: 35.4 s on 8 workers** (target 60 s);
3,000 episodes (3 policies) in 73 s; greedy ≈ 15 s/episode (≤ 16 branches, avg 5.5).

## Policies

| policy | what it does |
|---|---|
| `careful` | the game's own test bot (`verify-core.cjs`): game topic, base plan, rest when health < 45, first event option |
| `trend` | follows the market trend topic with a best-fit concept, invests in gear/staff, takes leap stages |
| `random` | uniform random (seeded) |
| `greedy` | one-quarter lookahead on fans + cash + 5·trust + 3·health (50 seeds; slow) |

## Before (default constants), 1,000 seeds — [report](reports/before-1000.html)

| | careful | trend | random |
|---|---|---|---|
| final fans p50 (all 1,000 runs) | 8,172 | 73,720 | 777 |
| fans p50 at Q40 (runs reaching Q40) | 8,172 (n=1,000) | 73,722 (n=999) | 17,307 (n=105) |
| failure | 0% | 0.1% | 89.6% (mostly bankrupt) |
| decision change early → late half | 50.0% → 56.6% | 84.2% → 86.3% | 99.1% → 99.2% |
| **stagnant quarters (< 2% fan growth), early → late half** | **1.2% → 21.6%** | **7.0% → 23.3%** | 28.9% → 39.7% |
| stagnant at Q31 (runs with Q31 data) | 97.6% (n=1,000) | 87.8% (n=999) | 26.0% (n=146) |
| top ending | moka 100% | moka 99.9% | bankrupt 75.8% |

Candidate causes for "40분기 반복감" visible in the data:

1. **Late-game stagnation.** Quarters with relative fan growth `< 2%` (which includes small positive
   growth, not just drops or flat turns) increase in the second half for every bot; the tier ceiling
   (`TIERS[*].ceiling`, room factor floor 0.08) caps growth for players that do not leap (`careful`
   stays tier 0 all game).
2. **Quarter 31 spike:** among runs with data at Q31, `97.6%` of `careful` (n=1,000) and `87.8%` of
   `trend` (n=999) record a stagnant Q31 (relative fan growth `< 2%`; Q30 was `18.3%` and `10.8%`) —
   worth checking whether a fixed Q30 story beat or the Q30→Q31 transition causes the spike.
3. **Ending collapse:** both scripted bots reach the same special ending (`moka`) in ≥ 99.7% of
   seeds; 10 of 20 endings are never reached by any policy (all tier-3 "legend" endings, `comedy`).
   With first-option event choices the Moka storyline always resolves the same way.
4. **A "right answer" schedule:** greedy picks `stream 2 / rest 2` in 61% of quarters; greedy
   wins 100% of shared seeds against careful (dominance flag).

## After (candidate change: `tierCeilingScale=1.5`, `tierNeedScale=0.7`) — [compare](reports/demo-compare-1000.html)

| | careful | trend | random |
|---|---|---|---|
| final fans p50 (all 1,000 runs) | 8,172 → 9,596.5 | 73,720 → 132,023 | 777 → 782.5 |
| fans p50 at Q40 (runs reaching Q40) | 8,172 → 9,596.5 (n=1,000 → 1,000) | 73,722 → 132,131 (n=999 → 997) | 17,307 → 22,076 (n=105 → 93) |
| stagnant quarters (< 2% fan growth), late half | 21.6% → **27.1% (+5.4pp)** | 23.3% → **18.5% (−4.8pp)** | 39.7% → 39.4% |
| stagnant at Q31 (runs with Q31 data) | 97.6% → 97.6% | 87.8% → 84.4% | 26.0% → 21.8% |
| decision change, late half | 56.6% → 56.6% | 86.3% → 86.2% | 99.2% → 99.3% |
| failure | 0% → 0% | 0.1% → 0.3% | 89.6% → 90.9% |
| ending collapse (moka share) | 100% → 100% | 99.9% → 99.7% | – |

Greedy, 50 seeds ([compare](reports/demo-compare-greedy-50.html)): fans mean 112k → 202k, stagnant
late half 5.8% → 7.8%, still dominant. Sweep over both params: [sweep-ceiling](reports/sweep-ceiling.html).

**Reading:** raising tier ceilings and lowering leap requirements reduces late stagnation for a
player who climbs tiers (`trend`) but *increases* it for one who never leaps (`careful`), and barely
moves the ending collapse or the Q31 spike (`97.6%` / `84.4%`). So this two-parameter change alone
does not resolve late repetition across personas; investigating the storyline/ending structure, the
Q30→Q31 transition, and additional parameter hypotheses are stronger next steps. These are
candidate causes, not claims about fun — the designer's own playtest judgment goes here:

> Designer playtest notes: _(to be added by the game's author)_
