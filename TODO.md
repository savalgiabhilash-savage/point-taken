# To do

## Model accuracy plan (LLM council, 2026-12-15)

Verdict: go, with changes. Measure first, then target decisions (captain, top picks, transfers) rather than overall
accuracy. Every step still passes the four gates (RMSE, ranking/top-20/captain, season replay, live shadow mode).

Kill criteria: if steps 1–3 bring nothing that passes the paired test (90% confidence, gain of at least 1 pt per GW),
stop model work for the season and keep rules-v9. Reject any change that raises week-to-week pick churn by more than
20% for no points gain.

- [ ] **1. Fix the measurement** (1 session): paired per-GW backtest comparison (new − old) with bootstrap confidence
      intervals for points, RMSE and captain points; measure the replay's noise band by re-running it with small
      changes to the projections; report "gain ± noise" for every change. Then re-check the hit guard and the
      "tested · off" phases (1, 4, 5) under it.
- [ ] **2. Decision metrics** (½ session): captain points vs the most-captained player, Best XI points, 3-GW gain from
      each recommended transfer, week-to-week pick churn. These become the main gates; RMSE stays a safety check.
- [ ] **3. More history** (1 session): check vaastav 2019–22 for which fields exist; use only seasons with Understat xG
      via the crosswalk, and mark the others as minutes/bonus-only. Train on earlier seasons, test on later ones.
- [ ] **4. Haul probability** (1 session): P(10+ pts) per player and fixture (Poisson goals from goal/assist rates, plus
      bonus and clean-sheet chances). Captain = expected points plus a small upside bonus, tuned on captain points.
      Show "chance of a haul" in the UI. Gate: captain points up in the paired test, replay not worse.
- [ ] **5. ML correction, Phase 7** (1–2 sessions): LightGBM on rules-v9 residuals. Features: the components, minutes
      history, price, ownership, transfers, opponent strength, rest days, home/away. Monotone limits, shallow trees,
      correction capped at ±1.5 pts, trained on earlier seasons and tested on later ones. Shown as its own
      "Correction" line in each breakdown. If it passes all gates it ships as ml-v1; otherwise switch it off and log it.
- [ ] **6. Minutes from late team news** (1 session): tighter line-up prediction in the pre-deadline run
      (press-conference news, carrying injury-flag impact forward). Gate: P(start) Brier score better, fewer
      top-20 picks who don't play.
- [ ] **7. Show it to users** (½ session, only alongside a model change that passed): Accuracy page leads with decision
      results ("captain beat the crowd X of Y weeks", "picks scored 2× the average"); haul % on player cards; update
      the blueprint, Guide and search index.

Order: 1–2 together first; 4 and 5 in parallel after that; 6 before the January deadlines. About 6–7 sessions in all,
with no new running costs.
