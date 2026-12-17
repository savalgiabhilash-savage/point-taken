# To do

Tickets: PT-n. Priority P1 (do next) · P2 (soon) · P3 (when convenient). "You" = needs the owner (dashboard, stores).

## Summary

| Ticket | Title | Area | Priority | Effort |
|---|---|---|---|---|
| PT-1 | Paired, noise-aware backtest | Model | P1 | 1 session |
| PT-2 | Decision metrics as gates | Model | P1 | ½ session |
| PT-3 | More seasons of history | Model | P2 | 1 session |
| PT-4 | Haul probability for captaincy | Model | P2 | 1 session |
| PT-5 | ML correction on residuals (Phase 7) | Model | P2 | 1–2 sessions |
| PT-6 | Minutes from late team news | Model | P2 | 1 session |
| PT-7 | Show decision accuracy to users | Web | P3 | ½ session |
| PT-8 | Turn off auto-confirm for emails (H7) — parked | Security · you | P3 | 5 min |
| PT-9 | Owner gate by user id, not email | Security | P2 | ½ session |
| PT-10 | Order Dodo subscription events by time | Payments | P2 | ½ session |
| PT-11 | Atomic projection writes | Pipeline | P3 | ½ session |
| PT-12 | Double "Optimize my squad" click charges 2 credits | Billing | P3 | ¼ session |
| PT-13 | Fair Safe/Bold "cost vs Balanced" | Optimizer | P3 | ½ session |
| PT-14 | Returning-player factor still at weight 0 | Model | P3 | review only |
| PT-15 | Out-of-sample season replay | Model | P2 | folds into PT-1/PT-3 |
| PT-16 | Phone audit of signed-in screens | Web | P2 | ½ session |
| PT-17 | iOS / Android store submission (on hold) | Mobile · you | P3 | — |
| PT-18 | Unused planned sources (PhysioRoom injury look-ahead) | Data | P3 | 1 session |
| PS-1 | Quiz answers become dials | Play style | P1 | 1 session |
| PS-2 | Goal changes the maths (rival-relative value) | Play style | P1 | 1–2 sessions |
| PS-3 | Captain by ceiling and rivals | Play style | P2 | 1 session |
| PS-4 | App-recommended style + "Let the app decide" | Play style | P2 | 1 session |
| PS-5 | Show the why and the cost | Web | P2 | 1 session |
| PS-6 | Rival-beating-rate test (simulated leagues) | Play style | P1 | 1 session |


## Model accuracy plan (LLM council, 2026-12-15)

Verdict: go, with changes. Measure first, then target decisions (captain, top picks, transfers) rather than overall
accuracy. Every step still passes the four gates (RMSE, ranking/top-20/captain, season replay, live shadow mode).

Kill criteria: if steps 1–3 bring nothing that passes the paired test (90% confidence, gain of at least 1 pt per GW),
stop model work for the season and keep rules-v9. Reject any change that raises week-to-week pick churn by more than
20% for no points gain.

- [ ] **PT-1 · Fix the measurement** (1 session): paired per-GW backtest comparison (new − old) with bootstrap confidence
      intervals for points, RMSE and captain points; measure the replay's noise band by re-running it with small
      changes to the projections; report "gain ± noise" for every change. Then re-check the hit guard and the
      "tested · off" phases (1, 4, 5) under it.
- [ ] **PT-2 · Decision metrics** (½ session): captain points vs the most-captained player, Best XI points, 3-GW gain from
      each recommended transfer, week-to-week pick churn. These become the main gates; RMSE stays a safety check.
- [ ] **PT-3 · More history** (1 session): check vaastav 2019–22 for which fields exist; use only seasons with Understat xG
      via the crosswalk, and mark the others as minutes/bonus-only. Train on earlier seasons, test on later ones.
- [ ] **PT-4 · Haul probability** (1 session): P(10+ pts) per player and fixture (Poisson goals from goal/assist rates, plus
      bonus and clean-sheet chances). Captain = expected points plus a small upside bonus, tuned on captain points.
      Show "chance of a haul" in the UI. Gate: captain points up in the paired test, replay not worse.
- [ ] **PT-5 · ML correction, Phase 7** (1–2 sessions): LightGBM on rules-v9 residuals. Features: the components, minutes
      history, price, ownership, transfers, opponent strength, rest days, home/away. Monotone limits, shallow trees,
      correction capped at ±1.5 pts, trained on earlier seasons and tested on later ones. Shown as its own
      "Correction" line in each breakdown. If it passes all gates it ships as ml-v1; otherwise switch it off and log it.
- [ ] **PT-6 · Minutes from late team news** (1 session): tighter line-up prediction in the pre-deadline run
      (press-conference news, carrying injury-flag impact forward). Gate: P(start) Brier score better, fewer
      top-20 picks who don't play.
- [ ] **PT-7 · Show it to users** (½ session, only alongside a model change that passed): Accuracy page leads with decision
      results ("captain beat the crowd X of Y weeks", "picks scored 2× the average"); haul % on player cards; update
      the blueprint, Guide and search index.

Order: 1–2 together first; 4 and 5 in parallel after that; 6 before the January deadlines. About 6–7 sessions in all,
with no new running costs.

## Play style & upside plan (LLM council, 2026-12-16)

Found: the quiz keeps only the sum of Q2–Q5 (≤ −2 Safe, ≥ +2 Bold, else Balanced = plain xPts); the goal only changes
shortcut links on My Team, never the plan. Owner's profile: Balanced + "Beat my mini-league".
Verdict: go with changes — make the goal change the objective (points gained on rivals), each answer a dial, captaincy
first. Decisions (owner, 2026-12-16): all my leagues; risk changes are suggested only; follow the goal and show its
points cost; quiz + dials. Kill: mini-league goal doesn't raise the rival-beating rate in simulated leagues, or Balanced
users lose points beyond the PT-1 noise band. Order: PS-1 → PS-6 → PS-2/PS-3 → PS-4/PS-5 (PS-3 needs PT-4).

- [x] **PS-1 · Quiz answers become dials** (built 2026-12-16, migration 0034) — store Q2–Q5 individually (migration); each sets one dial in risk.py: captain
      upside (Q2), hit cost (Q3), rotation tolerance / ceiling weight (Q4), ownership tilt (Q5). Dials editable in
      Settings → Play style; Safe/Balanced/Bold becomes a summary label.
- [ ] **PS-2 · Goal changes the maths** — mini-league: value = xP − w × rival ownership × xP, rival ownership from current
      squads across all the user's private classic leagues (weighted by size, capped; skip system leagues; top 50 + managers
      around the user in big leagues). Rank: global ownership. Best this GW: 1-week focus. Long-term: longer horizon.
      Chips: upside weighted for Bench Boost / Triple Captain. Plain-xPts cost shown as today.
- [ ] **PS-3 · Captain by ceiling and rivals** — captain on P(haul) (PT-4) and rivals' captaincy share: points gained on
      rivals, not raw points.
- [ ] **PS-4 · App-recommended style + "Let the app decide"** — one control: Style = Let the app decide · Choose my own
      (quiz + dials). The app's recommendation is always shown next to the user's own, with one reason. Recommendation =
      formula: gap to close vs. how much scores swing over the GWs left (about 15 × √GWs left), per league (all the user's
      private leagues, weighted), plus chips held; output = dials. Logged weekly in shadow mode; stays Balanced ("too early
      to change") until PS-6 shows it beats a fixed Balanced on the rival-beating rate. A visible log of past calls.
      (LLM council, 2026-12-16.)
- [ ] **PS-5 · Show the why and the cost** — floor / typical / ceiling on picks, "because you said…" lines, the plain-xPts
      cost line on the Optimizer; Guide, search index, blueprint.
- [x] **PS-6 · Rival-beating-rate test** — built 2026-12-17 (`worker/fpl_worker/league_sim.py`, blueprint §Play style).
      Finding: beat rate follows season points; no fixed style wins every season (Safe 23/24, Bold 24/25 + 26/27 so far,
      Balanced 25/26), so Balanced stays the default. Still needed for PS-4: a replay that switches style mid-season, and
      the PT-1 noise band before any difference counts.

## Other open tickets

- [ ] **PT-8 · Turn off auto-confirm for emails (H7)** — parked 2026-12-16 (was P1), you. `mailer_autoconfirm` is on, so anyone can register any
      address. Supabase dashboard → Authentication → Email: turn on "Confirm email". Blueprint Known issues H7.
- [ ] **PT-9 · Owner gate by user id** — the owner check matches the email address; switch to the owner's user id
      (web `lib/current-user.ts`, SQL `has_access`, `billing_is_owner`, `admin_*`).
- [ ] **PT-10 · Order Dodo subscription events** — a retried old "active" event could follow "cancelled" and turn Pro
      back on. Ignore events older than the last one applied per subscription (`api/billing/webhook`).
- [ ] **PT-11 · Atomic projection writes** — projections are rewritten delete-then-insert; an on-demand optimize at that
      moment can read a partial set. Write to a new run id, then switch.
- [ ] **PT-12 · Double "Optimize my squad" click** — two quick clicks cost 2 credits while the first run is cancelled.
      Refund the cancelled run, or block a second charge while one is pending.
- [ ] **PT-13 · Fair Safe/Bold comparison** — "cost vs Balanced" compares against a Balanced plan without chips or
      look-ahead; compare like with like.
- [ ] **PT-14 · Returning-player factor** — a player back from injury restarts from his recent zeros; the return factor
      is still at weight 0 (learning live). Check what it has learned so far and whether it can be switched on.
- [ ] **PT-15 · Out-of-sample season replay** — tuned settings were fitted on the same 2023–26 seasons the replay
      reports. Hold out a season (covered by PT-1 and PT-3).
- [ ] **PT-16 · Phone audit of signed-in screens** — Team, Transfers, Chips, Settings and Lab were only checked signed
      out at 375 px. Needs a signed-in preview session.
- [ ] **PT-17 · App store submission** (on hold) — `mobile/` native shell is built (2026-12-13); submit to the App Store
      and Google Play when you restart it.
- [ ] **PT-18 · PhysioRoom injury look-ahead** — planned in the original spec, not yet used. Note: availability by GW
      can't be backtested (no past flags in the datasets), so it would run in shadow mode first.
