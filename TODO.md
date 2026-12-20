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
| PT-19 | Used chips shown as still available (bug) | Optimizer | P1 | ¼ session |
| PT-20 | Full case for every chip call | Optimizer · web | P1 | 1–2 sessions |
| PT-21 | Show the next set of chips (GW20–38) | Optimizer · web | P1 | 1 session |
| PT-22 | Five tabs by job | Web | P1 | 1 session |
| PT-23 | One All players page with four views | Web | P1 | 1 session |
| PT-24 | More page | Web | P1 | ½ session |
| PT-25 | Same chip case on every screen | Web | P2 | ½ session |
| PT-26 | First-time setup: team, interview, tour | Web | P2 | ½ session |
| PT-27 | Guided tour through the real tabs | Web | P2 | 1–2 sessions |
| PT-28 | "Show me this page" | Web | P2 | ½ session |
| PT-29 | Interview: several goals + how much detail | Web | P3 | ½ session |
| PT-30 | Tabs that fit each user + Settings → My tabs | Web | P3 | 1 session |


## Model accuracy plan (LLM council, 2026-12-15)

Verdict: go, with changes. Measure first, then target decisions (captain, top picks, transfers) rather than overall
accuracy. Every step still passes the four gates (RMSE, ranking/top-20/captain, season replay, live shadow mode).

Kill criteria: if steps 1–3 bring nothing that passes the paired test (90% confidence, gain of at least 1 pt per GW),
stop model work for the season and keep rules-v9. Reject any change that raises week-to-week pick churn by more than
20% for no points gain.

- [x] **PT-1 · Fix the measurement** (1 session): paired per-GW backtest comparison (new − old) with bootstrap confidence
      intervals for points, RMSE and captain points; measure the replay's noise band by re-running it with small
      changes to the projections; report "gain ± noise" for every change. Then re-check the hit guard and the
      "tested · off" phases (1, 4, 5) under it.
      Done 2026-12-17: `worker/fpl_worker/compare.py` (paired per-GW bootstrap); replay noise band ±35 pts a season, so ~100 pts over 3 seasons before a difference counts. Not re-run on the tested-off phases 1, 4, 5 (no candidate to revisit).
- [x] **PT-2 · Decision metrics** (½ session): captain points vs the most-captained player, Best XI points, 3-GW gain from
      each recommended transfer, week-to-week pick churn. These become the main gates; RMSE stays a safety check.
      Done 2026-12-17: captain vs crowd, best XI, top-20, churn in compare.py; `gain3_per_transfer` in the season replay.
- [x] **PT-3 · More history** (1 session): check vaastav 2019–22 for which fields exist; use only seasons with Understat xG
      via the crosswalk, and mark the others as minutes/bonus-only. Train on earlier seasons, test on later ones.
      Done 2026-12-17: pre-2022/23 seasons use goals/assists/conceded as stand-ins (prior only). 2022/23 out of sample: RMSE 2.145, top-20 5.21, captain 7.27; weak GW1–20 (bias −0.5), GW21–38 in line with tuned seasons.
- [x] **PT-4 · Haul probability** (1 session): P(10+ pts) per player and fixture (Poisson goals from goal/assist rates, plus
      bonus and clean-sheet chances). Captain = expected points plus a small upside bonus, tuned on captain points.
      Show "chance of a haul" in the UI. Gate: captain points up in the paired test, replay not worse.
      Tested 2026-12-17, not shipped: captain + k × 10 × P(10+) gave −0.03 / 0 / −0.27 captain pts a GW (k 0.5 / 1 / 2), within noise. Haul % already in the Captain call.
- [x] **PT-5 · ML correction, Phase 7** (1–2 sessions): LightGBM on rules-v9 residuals. Features: the components, minutes
      history, price, ownership, transfers, opponent strength, rest days, home/away. Monotone limits, shallow trees,
      correction capped at ±1.5 pts, trained on earlier seasons and tested on later ones. Shown as its own
      "Correction" line in each breakdown. If it passes all gates it ships as ml-v1; otherwise switch it off and log it.
      Tested 2026-12-17, off: RMSE 2.004 → 1.972 but captain −0.55, best XI −1.5 a GW (pulled toward the crowd). Fails the picks gate; model stays rules-v9.
- [x] **PT-6 · Minutes from late team news** (1 session): tighter line-up prediction in the pre-deadline run
      (press-conference news, carrying injury-flag impact forward). Gate: P(start) Brier score better, fewer
      top-20 picks who don't play.
      Done 2026-12-17: line-up factor already learned live (weight 0.54, start Brier 0.098 vs 0.110). FPL flag now logged with each snapshot (migration 0038) to check flagged players' start chances next.
- [x] **PT-7 · Show it to users** (done 2026-12-19 without a model change, at the owner's request) (½ session, only alongside a model change that passed): Accuracy page leads with decision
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
- [x] **PS-2 · Goal changes the maths** — mini-league: value = xP − w × rival ownership × xP, rival ownership from current
      squads across all the user's private classic leagues (weighted by size, capped; skip system leagues; top 50 + managers
      around the user in big leagues). Rank: global ownership. Best this GW: 1-week focus. Long-term: longer horizon.
      Chips: upside weighted for Bench Boost / Triple Captain. Plain-xPts cost shown as today.
      Tested 2026-12-17, not built: w 0.15 −49, w 0.3 +35 season pts over 4 seasons vs Balanced, inside the noise band.
- [x] **PS-3 · Captain by ceiling and rivals** — captain on P(haul) (PT-4) and rivals' captaincy share: points gained on
      rivals, not raw points.
      Tested 2026-12-17, not built: ceiling captain +40, differential −79 over 4 seasons, inside noise.
- [x] **PS-4 · App-recommended style + "Let the app decide"** — one control: Style = Let the app decide · Choose my own
      (quiz + dials). The app's recommendation is always shown next to the user's own, with one reason. Recommendation =
      formula: gap to close vs. how much scores swing over the GWs left (about 15 × √GWs left), per league (all the user's
      private leagues, weighted), plus chips held; output = dials. Logged weekly in shadow mode; stays Balanced ("too early
      to change") until PS-6 shows it beats a fixed Balanced on the rival-beating rate. A visible log of past calls.
      (LLM council, 2026-12-16.)
      Tested 2026-12-17, not built: the formula left Balanced ~30 of 38 weeks and tracked whichever style won (+4.2, +3.7, −8.2 pp beat rate). Recommendation stays Balanced.
- [x] **PS-5 · Show the why and the cost** — floor / typical / ceiling on picks, "because you said…" lines, the plain-xPts
      cost line on the Optimizer; Guide, search index, blueprint.
      Done 2026-12-17: Optimizer "because you chose…" line; floor / typical / ceiling in each transfer's why; cost line vs a fair Balanced plan (PT-13).
- [x] **PS-6 · Rival-beating-rate test** — built 2026-12-17 (`worker/fpl_worker/league_sim.py`, blueprint §Play style).
      Finding: beat rate follows season points; no fixed style wins every season (Safe 23/24, Bold 24/25 + 26/27 so far,
      Balanced 25/26), so Balanced stays the default. Still needed for PS-4: a replay that switches style mid-season, and
      the PT-1 noise band before any difference counts.

## Chip detail, navigation and tour plan (LLM council, 2026-12-20)

Verdict: go, with changes. Chips: a case built from the optimizer's own numbers (never AI-written), short answer first
and the detail one tap away, equally full for "hold". Navigation: regroup for everyone first, then the tour, then hiding
pages per user. Owner's choices (2026-12-20): tabs by job; irrelevant pages leave the tabs but stay findable; goals +
how much detail; short tour + page tips. Listed in the order to build. Page addresses never change.

- [x] **PT-19 · Used chips shown as still available** — when every chip of the half is used, `chips_available` is `[]` and
      `_chip_plan` reads that as "all available" (optimize.py, `set(x) if x else None`). With all four used, Chips still
      says "hold" for each. The transfer plan is not affected (`held` handles `[]`). Same call in the season replay:
      check it. Also fix the "+-4.0" wording. Done when: `[]` gives four "used" chips, None still gives all available.
- [x] **PT-20 · Full case for every chip call** — Free Hit, Wildcard, Bench Boost, Triple Captain; play or hold:
      1. Verdict, gain, and how close the call is against the model's usual error.
      2. Fixtures targeted: clubs and opponents, their expected goals and clean-sheet chance; fixture swings before/after.
      3. Where the gain comes from, adding up to the total: by player, captain, bench, hits saved.
      4. Why this gameweek: every candidate week side by side, with what is better or worse in each.
      5. Why these players: nearest alternative for each key pick, and the points given up.
      6. What it costs: the value of keeping it, and its effect on later transfers and other chips.
      7. Risks (flags, rotation, unconfirmed doubles/blanks) and what would change the call.
      Done when: parts add up to the gain shown and each number matches the saved projections. Explains the plan; doesn't
      change it.
- [x] **PT-21 · Show the next set of chips** — GW20–38 chips are planned for but hidden until the half starts. Show them as
      "from GW20" with early candidate weeks, marked as early while few weeks are in view. Aim: before the GW20 deadline
      (2027-01-05 18:00 UTC).
- [x] **PT-22 · Five tabs by job** — My Team (Squad, News, Rivals, Review) · Plan (Transfers, Chips, Best XI, Rate) ·
      Players (All players, Compare, Set pieces, Prices) · Gameweek (Preview, Fixtures, Line-ups, Stats) · More. Sign-in and
      logo open My Team. New names in search, Guide, page headers and the phone app's tab list.
- [x] **PT-23 · One All players page** — switch: Projected, Ceiling, In form, Differentials. Nothing removed from any view;
      the four old addresses still open their view.
- [x] **PT-24 · More page** — every feature grouped with a one-line description and a search box; large Model Lab card;
      Accuracy, Guide, Pricing, Settings, Take the tour.
- [x] **PT-25 · Same chip case on every screen** — short version + link on Transfers, This week and Best XI; Ask AI answers
      from the same facts. Needs PT-20.
- [x] **PT-26 · First-time setup** — connect team, interview, tour; each can be skipped. Replaces the nine-card popup.
- [x] **PT-27 · Guided tour** — every sub-tab in turn on the real page, the key part lit up with a popup; Back, Next, jump to a
      tab, Look around, Close; resumes. Start from setup, More, Guide, search. Left out: example data when no team is connected.
- [x] **PT-28 · "Show me this page"** — a short tour of the main pages, behind the page's i. Needs PT-27.
- [x] **PT-29 · Interview** — several goals, the 4 risk questions, then "Keep it simple" or "Show me everything".
- [x] **PT-30 · Tabs that fit each user** — pages follow the interview's page questions; Settings → My tabs switches any page on or off; turned-off
      pages stay in search and on More with one-tap Turn on. Existing accounts and skipped interviews keep everything on.

## Other open tickets

- [x] **PT-8 · Turn off auto-confirm for emails (H7)** — done 2026-12-19: "Confirm email" is on in Supabase. Sign-up emails go
      through Resend (noreply@pointtakenfpl.com) with the template in `supabase/templates/confirm-signup.html`.
- [x] **PT-9 · Owner gate by user id** — the owner check matches the email address; switch to the owner's user id
      (web `lib/current-user.ts`, SQL `has_access`, `billing_is_owner`, `admin_*`).
      Done 2026-12-17 (migration 0035): `OWNER_ID` / `isOwnerUser` in the web, `owner_uid()` in the database.
- [x] **PT-10 · Order Dodo subscription events** — a retried old "active" event could follow "cancelled" and turn Pro
      back on. Ignore events older than the last one applied per subscription (`api/billing/webhook`).
      Done 2026-12-17 (migration 0036): `billing.sub_event_at`; older subscription events ignored as stale.
- [x] **PT-11 · Atomic projection writes** — projections are rewritten delete-then-insert; an on-demand optimize at that
      moment can read a partial set. Write to a new run id, then switch.
      Done 2026-12-17: upsert first, then delete leftover players per GW.
- [x] **PT-12 · Double "Optimize my squad" click** — two quick clicks cost 2 credits while the first run is cancelled.
      Refund the cancelled run, or block a second charge while one is pending.
      Done 2026-12-17 (migration 0037): `billing.optimize_paid_at`; a second click while a paid run is pending gets 409, no charge.
- [x] **PT-13 · Fair Safe/Bold comparison** — "cost vs Balanced" compares against a Balanced plan without chips or
      look-ahead; compare like with like.
      Done 2026-12-17: Balanced solved with the same chips and look-ahead; Bold now +0.3 this GW / +1.1 over the plan (was −3.2 / +1.9).
- [x] **PT-14 · Returning-player factor** — a player back from injury restarts from his recent zeros; the return factor
      is still at weight 0 (learning live). Check what it has learned so far and whether it can be switched on.
      Reviewed 2026-12-17: best fit 0 on 146 cases over 10 GWs; flagged returners started 19% vs 25% predicted, so pushing them up would hurt. Stays learning live.
- [x] **PT-15 · Out-of-sample season replay** — tuned settings were fitted on the same 2023–26 seasons the replay
      reports. Hold out a season (covered by PT-1 and PT-3).
      Done 2026-12-17 for xPts (2022/23 out of sample, see PT-3); a 2022/23 season replay is still to do.
- [x] **PT-16 · Phone audit of signed-in screens** — Team, Transfers, Chips, Settings and Lab were only checked signed
      out at 375 px. Needs a signed-in preview session.
      Done 2026-12-17: 16 signed-in pages at 375 px, no sideways overflow (overflow check, not a visual review).
- [ ] **PT-17 · App store submission** (on hold) — `mobile/` native shell is built (2026-12-13); submit to the App Store
      and Google Play when you restart it.
- [x] **PT-18 · PhysioRoom injury look-ahead** — planned in the original spec, not yet used. Note: availability by GW
      can't be backtested (no past flags in the datasets), so it would run in shadow mode first.
      Closed 2026-12-17: PhysioRoom's Premier League injury table was last updated March 2026 (2025/26 season) and
      only lists injury type, no return dates, so there is nothing to add over FPL's own flags.
