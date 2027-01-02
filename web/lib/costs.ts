// Control room: the cost and capacity model (reviewed 2026-12-03). Plan limits from the providers' pricing pages
// on that date; per-user usage are estimates from this app's own pages and logs (see each note). Change the
// numbers here when a plan, the app's usage or a measurement changes, and update the blueprint's Costs section.

export const REVIEWED = "2026-12-03";

// What one ACTIVE user does in a month (signed in, ~2 visits a week).
export const PER_USER = {
  pageViews: 60, // ~7 pages a visit, ~9 visits
  supabaseMbPerView: 0.25, // server reads (Players / Planner pull ~3-5k projection rows); Supabase egress
  vercelMbPerView: 0.4, // HTML + RSC payload; JS is cached by the browser
  functionCallsPerView: 1.5, // the page render plus API calls (live points, sync, optimize, push)
  cpuSecPerView: 0.08, // active CPU per render (I/O waiting isn't billed)
  aiQuestions: 10, // Ask AI questions
  aiUsdPerQuestion: 0.019, // measured 2026-12-17: 10 real questions on Claude Sonnet 5.5 at low effort, $0.0191 avg (Haiku 4.5 was $0.0062)
  dbMbPerSeason: 0.12, // optimizer run ~50 KB (replaced each run) + team state ~1.6 KB a GW + planner + logs
  optimizeSecPerRun: 35, // chips planned with transfers (2026-12-08): ~72 s for 2 users incl. setup, 12-140 s a user
};

// Free plans in use. Hobby is for personal, non-commercial use: charging or ads needs Vercel Pro.
export type Limit = { service: string; what: string; free: number; unit: string; perUser: number; note: string; next: string };
export const LIMITS: Limit[] = [
  { service: "Supabase", what: "Egress (uncached)", free: 5000, unit: "MB / month", perUser: PER_USER.pageViews * PER_USER.supabaseMbPerView, note: "Data read from the database by the app", next: "Pro $25/mo: 250 GB; or cache shared reads (players, projections) on Vercel" },
  { service: "Supabase", what: "Database size", free: 500, unit: "MB", perUser: PER_USER.dbMbPerSeason, note: "Live size is shown above; shared data (players, projections, fixtures) is most of it", next: "Pro $25/mo: 8 GB" },
  { service: "Supabase", what: "Monthly active users", free: 50000, unit: "MAU", perUser: 1, note: "Sign-ins", next: "Pro: 100k" },
  { service: "Vercel", what: "Active CPU", free: 4 * 3600, unit: "CPU-sec / month", perUser: PER_USER.pageViews * PER_USER.cpuSecPerView, note: "Server rendering and API routes", next: "Pro $20/mo (also needed for commercial use)" },
  { service: "Vercel", what: "Fast data transfer", free: 100000, unit: "MB / month", perUser: PER_USER.pageViews * PER_USER.vercelMbPerView, note: "Pages sent to browsers", next: "Pro: 1 TB" },
  { service: "Vercel", what: "Function invocations", free: 1_000_000, unit: "/ month", perUser: PER_USER.pageViews * PER_USER.functionCallsPerView, note: "Renders + API calls", next: "Pro: pay as you go" },
  { service: "GitHub Actions", what: "Optimizer time per refresh", free: 6000, unit: "sec (100 min target)", perUser: PER_USER.optimizeSecPerRun, note: "Public repo: minutes are free; the limit is how long one refresh may take (each user's plan is solved in turn)", next: "Split users across parallel jobs (still free)" },
];
export const usersFor = (l: Limit) => Math.floor(l.free / l.perUser);

// Monthly costs that don't depend on users (estimates; the Anthropic console has the exact bill).
export const FIXED = [
  { item: "Hosting: Vercel Pro (needed to charge; from 2026-12-13), Supabase Free, GitHub Actions (public repo)", usd: 20 },
  { item: "News sentiment: ~180 Claude Haiku 4.5 reads a run (~900 tokens in, ~120 out, ≈$0.0015 each), 2 runs a day + deadline runs", usd: 18 },
  { item: "News articles: Claude Haiku 5.5 reads up to 3 new articles per player for the feed, 2 runs a day", usd: 2 },
  { item: "Expert tips: Claude Haiku 4.5 reads each new video title + description from 9 YouTube creators (~20 a day, ~1.5k tokens in, ~300 out, ≈$0.003 each), 2 runs a day", usd: 2 },
  { item: "Gameweek preview: one Claude Opus 5 call a gameweek (~6k tokens in, ~1.5k out, ~$0.10; a second call only if a number fails the check)", usd: 1 },
  { item: "Line-up checks: one Claude Opus 5 call with web search about a day before each deadline (early read, for the NOT IN XI markers), one ~100 min before it and one more for the 60-min final-hour check (~$0.30–1 each)", usd: 6 },
  { item: "Gameweek preview refresh in the pre-deadline run: one more Claude Opus 5 call a gameweek (~$0.10)", usd: 0.5 },
  { item: "Deadline reminder emails (opt-in): Resend free plan, 3,000 emails a month and 100 a day (one email per opted-in user a gameweek; past ~100 opted-in users needs Resend Pro, $20/mo)", usd: 0 },
  { item: "App stores: Apple Developer Program $99 a year (~$8.25 a month); Google Play $25 once; Expo builds and push on the free plan; RevenueCat free under $2.5k a month of in-app revenue", usd: 8.25 },
  { item: "Goalscorer + assist odds: The Odds API free plan (500 credits a month; ~300 used at ~3 pulls of 10 matches x 2 markets a GW)", usd: 0 },
];
export const FIXED_USD = FIXED.reduce((s, f) => s + f.usd, 0);
export const AI_PER_USER_USD = PER_USER.aiQuestions * PER_USER.aiUsdPerQuestion;

export const SCENARIOS = [
  { users: 10, setup: "Free plans", usd: FIXED_USD + 10 * AI_PER_USER_USD },
  { users: 100, setup: "Free plans", usd: FIXED_USD + 100 * AI_PER_USER_USD },
  { users: 1000, setup: "Supabase Pro $25; optimizer split over parallel jobs", usd: FIXED_USD + 25 + 1000 * AI_PER_USER_USD },
  { users: 10000, setup: "Pro plans + ~$50 usage (CPU, a bigger database)", usd: FIXED_USD + 75 + 10000 * AI_PER_USER_USD },
];

export const LEVERS = [
  "Biggest cost now is news sentiment, paid whatever the user count: a cheaper model (e.g. Claude Haiku 5.5, if it reads the news as well), the Batch API (half price) or fewer players a run would cut most of it",
  "First limit you'd hit: Supabase egress (~330 active users). Caching the shared reads (players, projections, fixtures) on Vercel for an hour would lift it several times over",
  "Per-user AI is ~$0.19 a month at 10 questions (Ask AI on Claude Sonnet 5.5 from 2026-12-17, ~$0.019 an answer); a daily question cap per user would bound it",
  "Payments are live (Dodo Payments, merchant of record) on Vercel Pro ($20; the Hobby plan is non-commercial): ~6 Pro subscribers cover it",
  "In-app purchases (iPhone / Android apps): the stores keep 15% (Apple Small Business Program, Google Play's first $1M) and RevenueCat is free under $2.5k a month, so a Pro month bought in the app nets ~$3.39 before tax (prices include VAT/GST in many countries) vs ~$3.35 on the website through Dodo",
  "Referral credits: a friend who signs up through an invite link and connects a team earns 20 credits for each side (inviters capped at 10 friends), so at most ~$0.76 of AI per friend (40 Ask AI questions on Sonnet 5.5)",
  "Paywall (from 2026-12-14): Pro features (full plan, chips, Planner, lock / ban, rivals deep-dive, plan alerts) need Pro ($3.99/mo) or the Pro season pass ($19.99 to 31 July, ~$18.40 net through Dodo); 7-day free trial on the first connected team. Trials keep the free 20 credits, so a trial costs no extra AI. The worker still solves the full plan for free users (for the paywall's +X pts), so optimizer compute is unchanged. Model Lab computes in the browser (no AI, no server cost); a plan on a user model adds one projections read per worker run (cached across users) and a second (baseline) solve for the side-by-side, ~doubling that user's plan time (seconds). Lab replays (from 2026-12-15) run on GitHub Actions (lab-replay.yml, ~15–30 min each, free on the public repo), capped at 1 running and 3 a day per user; the 2025/26 projection cube (~14 MB) sits in the private Supabase Storage bucket 'replay'",
  "Per-user AI is paid for by credits (Free 20 a month is at most ~$0.38; Pro 80 is ~$1.52 of a ~$3.35 net at Sonnet 5.5 prices; Pro was 200 until 2026-12-17, which could cost ~$3.80), so free users' allowance is the only AI cost that grows with users",
  "Free plans pause nothing here: the cron keeps Supabase active, so the free project isn't paused for inactivity",
  "Data for the model (from 2027-01-02): the top-10,000 ownership read runs once per GW in the refresh (~10,200 FPL calls, ~10-15 Actions minutes, free on the public repo; one ~30 KB row a GW in Supabase); club Elo downloads two small football-data.co.uk CSVs (cached, refreshed every 12 h). No AI cost; the ml-v2 shadow log adds about a minute to the deadline run",
];

export const LINKS: { group: string; items: { label: string; href: string; note?: string }[] }[] = [
  {
    group: "Code & builds",
    items: [
      { label: "GitHub repo", href: "https://github.com/savalgiabhilash-savage/point-taken" },
      { label: "GitHub Actions runs", href: "https://github.com/savalgiabhilash-savage/point-taken/actions", note: "refresh, news, deadline, optimize, retune" },
      { label: "Vercel project", href: "https://vercel.com/abhilash-savalgi2020-6380s-projects/point-taken", note: "deploys, usage, logs" },
    ],
  },
  {
    group: "Data & AI",
    items: [
      { label: "Supabase dashboard", href: "https://supabase.com/dashboard/projects", note: "tables, auth users, SQL editor, usage" },
      { label: "Anthropic console: usage & billing", href: "https://console.anthropic.com/usage" },
      { label: "Resend dashboard", href: "https://resend.com/emails", note: "deadline reminder emails, domain, sending limits" },
      { label: "Dodo Payments dashboard", href: "https://app.dodopayments.com", note: "payments, subscriptions, payouts, webhooks" },
      { label: "FPL API (bootstrap)", href: "https://fantasy.premierleague.com/api/bootstrap-static/" },
    ],
  },
  {
    group: "Documentation",
    items: [
      { label: "Blueprint (in the app)", href: "/docs" },
      { label: "Blueprint (Claude artifact)", href: "https://claude.ai/artifact/MrVLaHc9qV1Ck19fXY58EA" },
      { label: "Blueprint (Google Doc, in the Point Taken folder)", href: "https://drive.google.com/drive/folders/1blR13EVQqpnwdHQf0xKzOiEDt3WDFV5s" },
      { label: "Plain-language summary (Claude artifact)", href: "https://claude.ai/artifact/3BwQQLgqYEPBRjfsQxch9a", note: "how it predicts and what the app does" },
      { label: "Plain-language summary (Google Doc)", href: "https://docs.google.com/document/d/13pV-kRLBT3uy-JO-O2rmskq1xlGnG4q9sxllL4eYcQs/edit" },
      { label: "How it works, visual (in the app)", href: "/docs/how", note: "summary + diagrams of every part; owner only" },
      { label: "How it works, visual (Claude artifact)", href: "https://claude.ai/artifact/QCmgdkrNbL7GPFVMbxqtoo" },
      { label: "How it works, visual (Drive, HTML file in the Point Taken folder)", href: "https://drive.google.com/drive/folders/1blR13EVQqpnwdHQf0xKzOiEDt3WDFV5s", note: "latest \"How Point Taken works (visual, rev N).html\"" },
      { label: "How it works, visual (GitHub source)", href: "https://github.com/savalgiabhilash-savage/point-taken/blob/master/web/content/how-it-works.html" },
      { label: "User guide", href: "/guide" },
    ],
  },
];

// The tool stack, for the Control room and the blueprint.
export const STACK: { layer: string; tools: string }[] = [
  { layer: "Web app", tools: "Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, shadcn/ui; hosted on Vercel (Pro)" },
  { layer: "Database & sign-in", tools: "Supabase (Postgres, Auth with Google or email + password, row-level security, pg_cron + pg_net for the deadline trigger)" },
  { layer: "Model & optimizer", tools: "Python worker (uv, httpx, soccerdata, rapidfuzz, HiGHS MILP; LightGBM + scikit-learn for the ML shadow test) run by GitHub Actions: refresh every 2 h, news twice a day, deadline run, weekly retune" },
  { layer: "AI", tools: "Claude Sonnet 5.5 (Ask AI); Claude Haiku 4.5 (news sentiment, screenshot import, expert tips); Claude Haiku 5.5 (news articles); Claude Opus 5 with web search (line-up check)" },
  { layer: "Data sources", tools: "FPL API, Understat xG (soccerdata), football-data.co.uk bookmaker odds, The Odds API goalscorer and assist odds, Google News RSS" },
  { layer: "Notifications", tools: "Web Push (VAPID) from the worker; opt-in deadline emails through Resend" },
  { layer: "Docs", tools: "Blueprint (web/content/architecture.html) served at /docs, published as a Claude artifact and mirrored to Google Docs; Guide at /guide" },
];
