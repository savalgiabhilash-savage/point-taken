# FPL Player Selector — Project Context

## What this is
A personal-first (productizable later) FPL decision tool: pulls FPL + xG + fixtures + odds +
injuries + news, scores players with a transparent, own-built expected-points model, and optimizes
a 15-man squad, transfer path, captain, and chip timing for MY real team. Ships with a
news/sentiment layer and a data-grounded AI assistant.

Current status: **Phases 0–9 complete and deployed** on Vercel. Data pipeline (FPL + Understat →
Supabase), transparent rules-based xPts model with empirical-Bayes calibration, custom FDR, full
HiGHS MILP optimizer (multi-week transfer path + fixture-aware chip timing, user-selectable horizon),
best-XI predictions + accuracy tracking, Google-News/Claude sentiment, a grounded Claude assistant,
and multi-user auth (Supabase Auth + RLS) with screenshot team import and on-demand re-optimize.
Refreshed every 2h by GitHub Actions. See `../FPL-Selector-Plan.md` for the original spec/roadmap.

## Architecture
- Frontend: **Next.js 16 (App Router) + TypeScript + Tailwind v4 + shadcn/ui**, on Vercel (`web/`).
  NOTE: this is Next.js 16 / React 19 — conventions differ from older versions; check
  `web/node_modules/next/dist/docs/` before writing framework code.
- Data store: **Supabase** (Postgres + Auth + RLS). Schema in `supabase/migrations/`.
- Model/ETL + optimizer: **Python** (`worker/`, managed by `uv`) — `httpx`, `supabase`, later
  `soccerdata`/`pandas`/`highspy`. Runs as a CLI + GitHub Actions cron. The frontend NEVER calls
  the FPL API directly (it is CORS-blocked).
- LLM: Claude API for news-sentiment classification + a data-grounded assistant (later phases).
- All services on free tiers.

## Non-negotiable principles
- Transparency: every xPts number must be explainable by its components in the UI.
- Minutes first: all xPts scale by P(start) × expected minutes.
- Fixture-adjust all underlying stats; recency-weight but blend with base rates + odds.
- Personalization: always reason about MY team state (bank, free transfers, chips, rank).
- Sentiment is advisory until backtested; always cite news sources.
- Own model: build rules-based first (transparent), add ML only after it's validated.

## Data sources (all free)
FPL API (bootstrap-static, fixtures, element-summary, entry, event/live) · soccerdata
(Understat/FBref) · The Odds API (free tier) · PhysioRoom · olbauday + vaastav datasets.

## Conventions
- TypeScript strict; shadcn/ui; TanStack Table for grids; Recharts for charts.
- Python: type hints, `uv` for env/deps. Store model_version on every projection.
- Explain modeling code in comments (owner is learning the model).
- Never hardcode secrets; use env vars (`worker/.env`, `web/.env.local` — both gitignored).
  Service-role key is server-side only. Enable RLS before any multi-user work.

## Blueprint doc (keep current — required)
`web/content/architecture.html` documents the whole app (architecture, pipeline, xPts model, optimizer,
chips, parameters, known issues, history). It is served at `/docs` (owner-only:
savalgiabhilash@gmail.com, gate in `web/lib/current-user.ts`) and published as the Claude artifact
https://claude.ai/artifact/MrVLaHc9qV1Ck19fXY58EA.
- Any change to behaviour in `worker/`, `web/`, `mobile/`, `supabase/` or `.github/workflows/` must update
  the affected sections in the same commit (formulas, parameters, steps, tables, routes, known issues).
- Bump "doc rev" + date in its header and add a History entry.
- Then republish: Artifact tool, publish that file with `url` = the artifact URL above.
- Then refresh the Google Doc mirror: upload the same file to the Google Drive folder "Point Taken"
  (https://drive.google.com/drive/folders/1blR13EVQqpnwdHQf0xKzOiEDt3WDFV5s) as a Google Doc named
  "Point Taken blueprint (rev N)" and move the previous revision to the bin.
- Visual explainer (keep current — required): `web/content/how-it-works.html` (summary of 200–300 words, then every part
  as diagrams, charts and animation; owner-only at `/docs/how`, linked from the Control room). Any change that updates the
  blueprint also updates the matching part here, then re-upload it to the Claude artifact
  https://claude.ai/artifact/QCmgdkrNbL7GPFVMbxqtoo and replace the HTML file in the Drive folder "Point Taken"
  as "How Point Taken works (visual, rev N).html" (text/html, conversion off; Drive can't overwrite content, so
  upload new and bin the previous copy; the Control room links to the folder).
- Release Notes (required on every release): add an entry at the top of the explainer's "Release Notes" section
  (`REL` array in `web/content/how-it-works.html`): date, rev, feature, what it does for the user and the app, its
  effect on accuracy (backtest/replay numbers, or "no change"), and any cost increase or saving.
- New user-facing features: add a row to the app search index (`web/lib/command.ts` FEATURES) and a line in the
  Guide (`web/app/guide/page.tsx`). Cost, usage or plan-limit changes: update `web/lib/costs.ts` (shown in the
  owner-only Control room, `/control`) and the blueprint's "Control room, costs & capacity" section.

## Run it
- Worker: `uv run --directory worker python -m fpl_worker.refresh --refresh`
  (dry run: add `--dry-run`; offline from cache: `--dry-run --from-cache`).
- Web: `cd web && npm run dev` → http://localhost:3000/players
- Pre-deadline run: `.github/workflows/deadline.yml`, started by Supabase ~100 min before each deadline
  (migration 0011, repo URL updated in 0012 after the rename to `point-taken`; pg_cron + pg_net; needs the `github_dispatch_token` vault secret). Deadlines come from
  `gw_deadlines`, which the worker refresh keeps current, so nothing needs regenerating.
- Backtest: `uv run --directory worker python -m fpl_worker.backtest` (~10 min; replays 2023/24–2025/26 plus the season in progress — add
  `--refresh-current` to rebuild it from the FPL API first;
  reports to `worker/reports/`). Any change to model.py / form_model.py / team_model.py / context_model.py
  must be backtested before shipping and beat the current version on RMSE (not MAE — MAE rewards simply
  predicting lower), without hurting top-20 points or ranking; update the blueprint table (section 17).
  Live-only factors (news, penalties, set pieces, return, line-ups) learn their weights in predict.py.

## Knowledge base: subject input for building this app
Abhilash keeps a knowledge base of ~3,500 saved posts (Instagram, LinkedIn, YouTube, articles). Use it as product and subject input:
- Before designing or changing a feature, read `docs/KNOWLEDGE_BRIEF.md`: what the saved posts say about this app's subject, its users, feature ideas and pitfalls, each linked to its source.
- For the specific topic you're working on, search: `py -3.12 "C:/Users/Abhilash/Desktop/Claude Workspace/Claude Code/Knowledgebase app/knowledge-app/scripts/kb.py" search "<topic>"` (add `--limit 15` for more, `post <id> --full` for a post's full text).
- Use what genuinely applies and say which posts shaped a decision. Skip loosely related results; the posts are general advice, not facts about this codebase.
- To show subject knowledge to users at runtime, use `web/lib/knowledge.ts` (server-side only; key in `KB_API_KEY`).
- Production readiness: before a launch, and whenever you change auth, payments, data access, uploads or AI features, check the work against `docs/PRODUCTION_READINESS_FOR_VIBE_CODED_APPS.md` (security, legal, pre-launch, reliability, monitoring; compiled from the knowledge base). If asked for a full audit, follow the "How to use this" steps at its top. New advice from saved posts is added to that doc automatically and queued in `docs/PRODUCTION_TODO.md`: at the start of any session that will change code, check that file for `[ ]` pending items, tell the user what each would mean for this app, build only the ones the user approves in the chat, then mark them `[x]` (with date and commit) or `[-]` (with the reason).
