# Compare: 작은 방송국 (probe) — before → after

Params changed: `tierCeilingScale` 1 → 1.5, `tierNeedScale` 1 → 0.7

| metric | greedy (before → after, Δ) | careful (before → after, Δ) |
|---|---|---|
| score mean | 111.9k → 202.5k (+90.6k) | 8318 → 9708 (+1390) |
| score p50 | 105.6k → 157.8k (+52.2k) | 8300 → 9709 (+1409) |
| failure rate | 0.0% → 0.0% (0.0pp) | 0.0% → 0.0% (0.0pp) |
| win share | 100.0% → 100.0% (0.0pp) | 0.0% → 0.0% (0.0pp) |
| decision change | 84.0% → 84.4% (+0.4pp) | 53.3% → 53.3% (0.0pp) |
| decision change · early half | 84.0% → 83.4% (-0.6pp) | 50.2% → 50.2% (0.0pp) |
| decision change · late half | 84.0% → 85.5% (+1.5pp) | 56.6% → 56.6% (0.0pp) |
| stagnant turns | 3.9% → 4.9% (+1.0pp) | 11.3% → 13.5% (+2.3pp) |
| stagnant turns · late half | 5.8% → 7.8% (+2.0pp) | 21.4% → 27.1% (+5.7pp) |
| new events/turn · late half | 0.88 → 0.88 (+0.00) | 0.86 → 0.86 (+0.00) |
| new-event gap (turns) | 1.07 → 1.07 (0.00) | 1.09 → 1.09 (0.00) |

Dominance: greedy (dominant) → greedy (dominant)
Unreached endings: 18 → 18

_Metric changes are candidate causes, not a claim that the game became more fun._
