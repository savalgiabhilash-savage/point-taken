import Link from "next/link";
import { ArrowRight, ChevronDown, Info, LineChart, ScanLine, Wand2 } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { WalkthroughButtons } from "@/components/walkthrough";
import { SECTIONS, inkMix, tint } from "@/lib/sections";
// Static in-app guide: short and scannable. Start in 3 steps, one card per tab (one line per page), a legend for
// every number and colour, and fold-outs for the details. Kept in sync by hand with players-table.tsx, fixtures,
// the model and lib/pricing.ts.

export const metadata = pageMeta("/guide", "How to Use Point Taken: FPL Guide", "How to use Point Taken for Fantasy Premier League: the tabs, what every number, colour and chip means, the transfer plan, chips and credits.");

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-xl sm:text-2xl">{children}</h2>;
}

/** A fold-out: the title is one line, the detail only when asked for. */
function More({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="space-y-1.5 px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{children}</ul>
    </details>
  );
}

// A small colour swatch + label, reusing the exact classes from the live UI.
function Chip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${cls}`}>
      {children}
    </span>
  );
}
function Dot({ cls }: { cls: string }) {
  return <span className={`inline-block size-2.5 rounded-full ${cls}`} />;
}
const B = ({ children }: { children: React.ReactNode }) => <li>• {children}</li>;

// One line per page, keyed by href (pages come from lib/sections.ts, so new pages show up with a fallback).
const WHAT: Record<string, string> = {
  "/team": "Your squad on a pitch with its total for last week and next, live points and league ranks",
  "/news": "Every injury, return and article about your players, with what each article says",
  "/optimizer": "Your transfer plan: who to buy and sell, when to take a hit (Pro: several weeks ahead, the Planner, lock / ban)",
  "/chips": "The best week for each chip and the full case for it: fixtures targeted, every week compared, risks, and the moves it needs",
  "/leagues": "Your mini-leagues side by side (tick them in Settings, goal Beat my mini-league) and who helps or hurts you; how to move up past any manager (and Chase a rival: your plan aims to finish above them), projected points and rank this week, rivals' captains and chips, your chance to win",
  "/experts": "20 FPL experts ranked by our priority (sort by rank, record, squad strength, reach), and any FPL manager you follow (the overall top 50, or search by team name or ID): their squad and captain, and a gap check of each difference from your team, what our model thinks it's worth and its hit; plan the ones you like; tap a name for their pitch and what they're saying for the coming weeks. Top 1,000: what the overall top 1,000 (or the experts) own, captain, buy and sell, with our verdict. Scoreboard: actual points for you, the experts, the top 1,000 and our Best XI (goal Follow top managers and FPL experts)",
  "/rate": "A score out of 100 for any team, its 3 weakest spots, and why each suggested move helps",
  "/review": "After each gameweek: your choices against the app's plan, in real points",
  "/players": "Every player, four ways: Projected points (tap one for why), Ceiling (who can score the most in any gameweek, or the next 3, 5, 7 or 8), In form (club by club) and Differentials (low-owned players we rate highly)",
  "/fixtures": "How easy each club's next 1–8 games are, and xG scored and conceded over the last and next 3",
  "/compare": "2 or 3 players side by side",
  "/lineups": "Every club's likely starting XI",
  "/set-pieces": "Who takes penalties, corners and free kicks",
  "/market": "Price rises and falls (FPL's own predictor) and the most bought and sold",
  "/stats": "Each gameweek's average, top scores, captain, chips and Dream Team; season leaders",
  "/best": "The best team this week (your own Free Hit team first, if one is active) and the top captain picks",
  "/preview": "This gameweek: a short write-up before each deadline",
  "/accuracy": "Your plan vs the average manager, week by week; then how our Best XI, top picks and captain really scored, week by week, against the average manager, the top 1,000 and the best possible",
  "/lab": "Build your own model, set how you plan, compare plans and test them on last season (Pro)",
  "/more": "Every feature in the app with a search box, and the Model Lab up front",
  "/guide": "This page",
  "/pricing": "Free vs Pro, and AI credits",
};

const CHIPS: { label: string; cls: string; meaning: string }[] = [
  { label: "injury", cls: "bg-rose-500/15 text-rose-600 ring-rose-500/30 dark:text-rose-400", meaning: "Flagged by FPL, with injury news: real risk of missing out" },
  { label: "fitness news", cls: "bg-amber-500/15 text-amber-600 ring-amber-500/30 dark:text-amber-400", meaning: "A headline about his fitness, but FPL lists him as available" },
  { label: "susp.", cls: "bg-rose-500/15 text-rose-600 ring-rose-500/30 dark:text-rose-400", meaning: "Flagged by FPL, with suspension news: likely unavailable (amber \"ban news\" if not flagged)" },
  { label: "rotation", cls: "bg-amber-500/15 text-amber-600 ring-amber-500/30 dark:text-amber-400", meaning: "Squad-depth or benching risk: may not start" },
  { label: "return", cls: "bg-sky-500/15 text-sky-600 ring-sky-500/30 dark:text-sky-400", meaning: "Coming back from injury: minutes trending up" },
  { label: "buzz", cls: "bg-emerald-500/15 text-emerald-600 ring-emerald-500/30 dark:text-emerald-400", meaning: "Positive form or hype around the player" },
  { label: "transfer", cls: "bg-violet-500/15 text-violet-600 ring-violet-500/30 dark:text-violet-400", meaning: "Move rumours: creates uncertainty" },
  { label: "news", cls: "bg-zinc-500/15 text-zinc-600 ring-zinc-500/30 dark:text-zinc-400", meaning: "Other relevant news worth a glance" },
];

const FDR: { label: string; cls: string }[] = [
  { label: "very easy", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  { label: "easy", cls: "bg-lime-500/15 text-lime-700 dark:text-lime-400" },
  { label: "average", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  { label: "hard", cls: "bg-orange-500/15 text-orange-700 dark:text-orange-400" },
  { label: "very hard", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-400" },
];

const COMPONENTS: { label: string; cls: string; note: string }[] = [
  { label: "Appearance", cls: "bg-zinc-400", note: "Points for playing (1) and for 60+ minutes (1)" },
  { label: "Goals", cls: "bg-emerald-500", note: "Expected goals × the position's goal value (GK/DEF 6, MID 5, FWD 4)" },
  { label: "Assists", cls: "bg-sky-500", note: "Expected assists × 3" },
  { label: "Clean sheet", cls: "bg-teal-500", note: "Chance of a clean sheet × CS value, weighted by chance of 60+ minutes" },
  { label: "Bonus", cls: "bg-violet-500", note: "Estimate from goal and assist involvement (rough)" },
  { label: "DefCon", cls: "bg-amber-500", note: "Chance of reaching the defensive-contribution threshold × 2, from his own rate" },
  { label: "Saves", cls: "bg-cyan-500", note: "Goalkeeper save points from the opponent's expected goals" },
  { label: "Deductions", cls: "bg-rose-500", note: "Goals conceded (GK/DEF) and card risk, subtracted" },
];

const STATUS: { cls: string; label: string }[] = [
  { cls: "bg-emerald-500", label: "Available" },
  { cls: "bg-amber-500", label: "Doubtful" },
  { cls: "bg-red-500", label: "Injured / Suspended" },
  { cls: "bg-zinc-400", label: "Unavailable / not in squad" },
];

export default function GuidePage() {
  const steps = [
    { icon: ScanLine, t: "Connect your team", d: "Settings → FPL team: type your team name or your name and pick it, or paste your team ID or Points page link (\"How do I find my team ID?\" under the box shows where). Squad, bank, transfers and chips sync every 2 hours.", href: "/settings" },
    { icon: LineChart, t: "Check the projections", d: "Players → All players: points for every player and week. Tap the i on anyone to see why.", href: "/players" },
    { icon: Wand2, t: "Follow your plan", d: "Plan → Transfers: your moves, captain and chips, each with a reason and a risk.", href: "/optimizer" },
  ];
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="How to use Point Taken">
        <ul>
          <B>Projected points for every FPL player, and a plan for your transfers, captain and chips</B>
          <B>Independent, not affiliated with the Premier League</B>
        </ul>
      </PageHeader>

      <div className="mt-6 space-y-10">
        {/* 1. Start */}
        <section id="tour" className="scroll-mt-24 space-y-3">
          <H>Start in 3 steps</H>
          <div className="grid gap-3 md:grid-cols-3">
            {steps.map((st, k) => (
              <Link key={st.t} href={st.href} className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-brand/60">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-full bg-brand/15 text-xs font-bold text-brand">{k + 1}</span>
                  <st.icon className="size-4 text-brand" />
                  <ArrowRight className="ml-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
                <p className="mt-2 font-semibold">{st.t}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{st.d}</p>
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
            <span className="text-sm text-muted-foreground">Prefer to be shown? A guided tour of every page, or just what&apos;s new:</span>
            <WalkthroughButtons />
            <span className="w-full text-sm text-muted-foreground">For one page: tap the i by its title, then &quot;Show me this page&quot; (My Team, Transfers, Chips, All players, Fixtures, Rivals).</span>
          </div>
        </section>

        {/* 2. Where things are */}
        <section className="space-y-3">
          <H>Where everything is</H>
          <p className="text-sm text-muted-foreground">
            Four tabs: the bottom bar on a phone, the left side on a computer. Each tab has buttons for its pages. Search
            anything with the magnifier or Ctrl+K; ask anything with the chat button.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {SECTIONS.map((s) => (
              <div key={s.key} className="rounded-xl border bg-card p-4" style={{ borderColor: tint(s.color, 0.35) }}>
                <p className="flex items-center gap-2 font-display text-lg" style={{ color: inkMix(s.color) }}>
                  <s.Icon className="size-5" /> {s.label}
                </p>
                <ul className="mt-2 divide-y divide-border/60">
                  {s.pages.filter((p) => !p.owner).map((p) => (
                    <li key={p.href}>
                      <Link href={p.href} className="group flex items-baseline gap-3 py-2 text-sm">
                        <span className="w-24 shrink-0 font-semibold group-hover:text-brand">{p.label}</span>
                        <span className="text-muted-foreground">{WHAT[p.href] ?? ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Reading the numbers */}
        <section className="space-y-3">
          <H>What the numbers and colours mean</H>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="font-semibold">xPts = projected points</p>
              <p className="mt-0.5 text-sm text-muted-foreground">The sum of these parts, each scaled by his chance of starting and his minutes:</p>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                {COMPONENTS.map((c) => (
                  <li key={c.label} className="flex items-center gap-2" title={c.note}>
                    <span className={`size-2.5 shrink-0 rounded-full ${c.cls}`} /> {c.label}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="font-semibold">Fixture difficulty</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Our own 1–5, from each team&apos;s expected goals, not FPL&apos;s rating.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FDR.map((f) => (
                  <span key={f.label} className={`rounded-md px-2 py-1 text-xs font-medium ${f.cls}`}>{f.label}</span>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="font-semibold">Player status</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                {STATUS.map((st) => (
                  <span key={st.label} className="inline-flex items-center gap-1.5"><Dot cls={st.cls} /> {st.label}</span>
                ))}
              </div>
              <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
                <span>Positions:</span>
                <Chip cls="bg-amber-400/15 text-amber-600 ring-amber-400/30 dark:text-amber-400">GK</Chip>
                <Chip cls="bg-emerald-400/15 text-emerald-600 ring-emerald-400/30 dark:text-emerald-400">DEF</Chip>
                <Chip cls="bg-sky-400/15 text-sky-600 ring-sky-400/30 dark:text-sky-400">MID</Chip>
                <Chip cls="bg-rose-400/15 text-rose-600 ring-rose-400/30 dark:text-rose-400">FWD</Chip>
              </p>
              <p className="mt-2 text-sm text-muted-foreground">A purple <b className="text-foreground">D</b> marks a differential (under 10% owned).</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="font-semibold">News tags</p>
              <div className="mt-2 grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                {CHIPS.map((c) => (
                  <span key={c.label} className="flex items-center gap-2" title={c.meaning}>
                    <Chip cls={c.cls}>{c.label}</Chip>
                    <span className="truncate text-muted-foreground">{c.meaning.split(":")[0]}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
          <p className="flex items-center gap-2 rounded-xl border border-brand/30 bg-brand/5 px-4 py-3 text-sm">
            <Info className="size-4 shrink-0 text-brand" />
            Tap the <b>i</b> on any player or move for his news this gameweek, then the reason behind it: minutes, form, fixture, points breakdown, price and risk.
          </p>
        </section>

        {/* 4. Details, folded */}
        <section className="space-y-3">
          <H>More detail</H>
          <div className="grid gap-2">
            <More title="Free, Pro and credits">
              <B>Free: every research page, plus your best free transfer and captain each week</B>
              <B>Pro ($3.99 a month or $19.99 for the season): the multi-week plan, chip timing, the Planner, lock / ban, the rivals deep-dive, plan-change alerts and the Lab</B>
              <B>Every Pro feature is free for 7 days when you first connect your team, no card needed</B>
              <B>AI credits: Ask AI 1, screenshot import 2, Optimize my squad 1. Free gets 20 a month, Pro 80; top-ups never expire</B>
              <B>Invite friends (Settings): you both get 20 credits when they connect a team</B>
              <B>Got an access code? Enter it in Settings → Plan &amp; credits to unlock Pro</B>
            </More>
            <More title="Your own model (the Lab)">
              <B><b>My model</b>: set how much each part of a projection counts, or start from a ready-made model</B>
              <B><b>Decisions</b>: how many weeks ahead to plan, the price of a hit, captain style, bank and chip rules</B>
              <B><b>Side by side</b>: your plan next to ours for the same squad</B>
              <B><b>Replay</b>: your decisions over last season, scored on real points</B>
              <B>Press <b>Plan with this model</b> and every screen shows <b>Planning with</b> your model</B>
            </More>
            <More title="How the model works">
              {COMPONENTS.map((c) => <B key={c.label}><b>{c.label}</b>: {c.note}</B>)}
              <B><b>Minutes first</b>: his last 8 gameweeks, recent ones weighted most, plus injury flags and news</B>
              <B><b>Fixtures</b>: each team&apos;s expected goals for and against, from recent form blended with bookmaker odds</B>
              <B><b>News</b>: headlines read by Claude twice a day lower a player&apos;s chance of starting, fading over two weeks</B>
              <B><b>Tested</b>: every change is replayed on three past seasons before it ships</B>
            </More>
            <More title="Install it on your phone">
              <B><b>iPhone</b>: Share → <b>Add to Home Screen</b> → Add (log in once inside the installed app)</B>
              <B><b>Android</b>: tap <b>Install</b> when offered, or ⋮ → <b>Add to Home screen</b></B>
              <B><b>Computer</b>: the install icon in the address bar (Chrome or Edge); Safari on a Mac: File → Add to Dock</B>
              <B>The app lives at <b>app.pointtakenfpl.com</b>; install it from there. Old bookmarks and pointtakenfpl.com links forward to it</B>
            </More>
            <More title="Finding your way around a player">
              <B><b>The i on each shirt</b>: tap it for the short answer first: his expected points, his chance of starting, and how his week could go (2 pts or less, 3&ndash;9, or 10+); then up to 3 reasons, 5&ndash;8 key facts about him (green helps, amber is a watch-out), his latest news, and the full method folded away. Captain options also say how far each pick is behind the best, and call it a close call when the top two are under 0.5 pts apart. Facts starting &ldquo;Note:&rdquo; are things the model doesn&apos;t count because they didn&apos;t hold up on past seasons: a player in his first 4 games back from injury (his start chance may be understated) and a club scoring 20%+ above or below our projections lately</B>
              <B><b>Not in predicted XI</b>: a red NOT IN XI tag on a shirt means journalists&apos; predicted line-ups leave him out this gameweek; the Line-up risk box under the squad (My Team and Transfers) lists every starter and planned buy left out, with the source. Before line-ups are out (about a day before the deadline) it says so, and you get a notification when one of your players is left out</B>
              <B><b>Final hour</b>: 60, 30 and 15 minutes before the deadline the app checks again for late news, flags and predicted line-ups. If anything changed for your squad or this week&apos;s buys you get one alert with what changed, why and your plan now; if nothing changed, you hear nothing</B>
              <B><b>Notifications</b>: the bell at the top shows your latest 5 alerts; More opens the full list. Tap one for what it was about, why (for a plan change: whose projection moved and what the new moves are worth), and the numbers</B>
              <B><b>Benching risk</b>: an amber RISK tag on a shirt means he may not start this week; tap the i on the shirt for the reason (e.g. taken off after 58 min last game) and keep a playing sub ready. At-risk starters also appear in My Team&apos;s Deadline check</B>
              <B><b>Ask AI</b>: type a question in the box at the top of My Team (or tap the chat button on any page); it answers from your squad, plan and our numbers, 1 credit a question</B>
              <B>Tap any player&apos;s card or name to open his full page; tap the i for why he&apos;s picked</B>
              <B>At the bottom of a player&apos;s page, <b>Should he be in your team?</b> checks him against your own squad: the best swap, your budget and the 3-per-club rule, or what your plan already does with him</B>
              <B>On the pitch: amber name = doubtful, red = out, D = owned by under 10%, dark box = points scored, green = projected</B>
              <B>All times are in your own time zone</B>
            </More>
            <More title="Why that chip, why that week?">
              <B>Plan → Chips: each chip opens with its main reasons and main risk; tap a week to see that week&apos;s case</B>
              <B>Open the sections below it for the fixtures targeted, where the gain comes from and what would change the call</B>
              <B>Transfers, This week and Best XI show the short version, with a link to the full case; Ask AI answers from the same facts</B>
              <B>Each chip box gives a verdict, then the week behind it: &quot;Save it for GW28&quot; = the best week before it expires; &quot;Keep for later&quot; = the best week so far isn&apos;t worth it yet; &quot;No week worth it&quot; = nothing beats playing normally by at least 1 point</B>
              <B>A Wildcard is judged on the weeks after it: the fixtures it buys for, week by week, and the chips it sets up</B>
              <B>Chips come in two sets, GW1–19 and GW20–38; the next set shows early, checked in every week to GW38</B>
            </More>
            <More title="Want to play a chip this week?">
              <B>Plan → Transfers → Chip for GW: pick one and the plan, pitch and captain are built around it; tap it again to take it off. When the plan plays a chip this week, &quot;Not this week&quot; keeps it for a later week (Pro)</B>
              <B>If the plan advises against that chip, it says why and what it&apos;s expected to cost first; the choice stays yours</B>
              <B>Picking it here changes nothing in FPL: play it there before the deadline</B>
            </More>
            <More title="Settings, alerts and your account">
              <B>Settings: the gear on your account card (your avatar on a phone)</B>
              <B>Before the deadline: make the changes in FPL, then tap &quot;Yes, done in FPL&quot; under My Team → This week. With deadline reminders on, we ask in the last hour until you confirm</B>
              <B>Alerts: deadline reminders; injury and news alerts within ~20 minutes for your squad, your Free Hit team and the players your plan buys; and whenever an update changes your transfers, captain, chip, Free Hit team or line-up (Pro)</B>
              <B>My Team → News keeps every alert and article about your players, by gameweek, with how each changed his projected points; All players shows everyone&apos;s. Tapping an alert opens that player&apos;s news</B>
              <B>Play style: Safe, Balanced or Bold changes how much risk your plan takes; fine-tune its four dials (captain, hits, upside, template) in Settings</B>
              <B>Goals: pick as many as you like; they set your shortcuts on My Team</B>
              <B>My tabs (Settings): the interview asks what you want to see and shows only that. Answer again with &quot;Choose my tabs again&quot;, or turn any page on or off. What you turn off stays in search and under More</B>
              <B>Recommended style: Transfers, Settings and the interview show which style scored most in season replays, and switching always asks first, because it re-makes your plan</B>
              <B>Points first: a style only decides close calls. If it would give up more than 0.5 expected points a gameweek, the plan goes by expected points alone and says so. Transfers then shows your style&apos;s own picks next to Balanced&apos;s, with each player&apos;s chance of a haul (10+) and ownership, and &quot;Use my style this week&quot; keeps it for that deadline only</B>
              <B>Any style but Balanced shows what it costs in expected points and which of your answers caused it; tap a transfer&apos;s ⓘ for each player&apos;s likely range (floor to ceiling)</B>
              <B>Dark, Light or Match device; Delete account at the bottom removes everything</B>
            </More>
            <More title="How fresh is the data?">
              <B>Injury and availability news: checked every 20 minutes; any change re-makes projections and plans straight away</B>
              <B>Prices, projections, your team and your plan: every 2 hours (My Team and Players show when news was last checked)</B>
              <B>News: twice a day. Line-ups and your plan again about 100 minutes before each deadline</B>
            </More>
          </div>
        </section>
      </div>
    </main>
  );
}
