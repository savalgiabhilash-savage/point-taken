import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { WalkthroughButtons } from "@/components/walkthrough";
// Static in-app guide: how to use the tool and what every number, colour, and chip means.
// Kept in sync by hand with the real signals in players-table.tsx / fixtures / the model.

export const metadata = pageMeta("/guide", "How to Use Point Taken: FPL Guide", "How to use Point Taken for Fantasy Premier League: the tabs, what every number, colour and chip means, the transfer plan, chips and credits.");

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed">{children}</div>
    </section>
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

const CHIPS: { label: string; cls: string; meaning: string }[] = [
  { label: "injury", cls: "bg-rose-500/15 text-rose-600 ring-rose-500/30 dark:text-rose-400", meaning: "A knock, doubt, or fitness concern: real risk of missing out" },
  { label: "susp.", cls: "bg-rose-500/15 text-rose-600 ring-rose-500/30 dark:text-rose-400", meaning: "Suspension news: likely unavailable" },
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
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="How to use this app">
        <ul>
          <B>Point Taken is a personal FPL assistant for picks, transfers, captaincy and chips; independent, not affiliated with the Premier League</B>
          <B>Every projected number breaks down into named parts; tap the i on any player to see why</B>
        </ul>
      </PageHeader>

      <div className="mt-6 grid gap-4">
        <div id="tour" className="scroll-mt-24 rounded-xl border border-border bg-card p-4">
          <p className="mb-3 text-sm text-muted-foreground">A 60-second walkthrough of the app, or just the latest features (signed in).</p>
          <WalkthroughButtons />
        </div>
        <Card title="The tabs">
          <ul className="space-y-1.5">
            <B>Four tabs (bottom bar on a phone, left side on a computer); each has pill buttons for its pages</B>
            <B><b>My Team</b> → <b>Live &amp; squad</b>: your squad on a pitch, live points and league ranks during a gameweek; upload a screenshot to plan with unsynced transfers</B>
            <B><b>My Team</b> → <b>Transfers</b> → <b>Optimizer plan</b>: a multi-week transfer plan (when to move, roll or take a −4), chip timing, and your 15-man squad for every week of the plan with fixtures</B>
            <B>Every transfer, hit, captain, vice, chip and roll in the Optimizer plan has an <b>i</b>: tap it for <b>Why</b> (points gained, when it pays back, next fixtures) and <b>Risk</b> (High / Med / Low with a %: flags, rotation, blank chance, slow payback)</B>
            <B><b>My Team</b> → <b>Transfers</b> → <b>Planner</b>: plan your own transfers week by week: tap a player to sell, pick a replacement you can afford, set a chip, then <b>Next week</b> for another free transfer; shows free transfers left, hits, bank and projected points, and saves to your account</B>
            <B><b>My Team</b> → <b>Transfers</b> → <b>Lock / ban</b>: search a player and <b>Lock</b> him (he&apos;s kept or bought in every week of the plan) or <b>Ban</b> him (never held; sold now if you own him), then <b>Save &amp; re-plan</b> (free). If they leave no legal squad the plan ignores them and says so</B>
            <B><b>My Team</b> → <b>Rivals</b>: your private mini-leagues up to 50 managers: the gap to each rival, their captain, chips left and chip played, the players that decide the league (rivals have, you don&apos;t: threats; you start, few have: your edges), and everyone&apos;s chance to win from thousands of simulated finishes</B>
            <B><b>My Team</b> → <b>Chips</b>: for each chip, the best week and the exact moves if you play it in any week</B>
            <B><b>My Team</b> → <b>Rate</b>: a score out of 100 for any FPL team ID (no sign-in needed): its best XI&apos;s projected points over the next 5 GWs vs the best XI the same budget could buy, the 3 weakest spots with the best transfer for each, and a link and image to share</B>
            <B><b>Scout</b> → <b>Players</b>: every player ranked by projected points; click a row for the breakdown</B>
            <B><b>Scout</b> → <b>Form</b>: clubs and players in form over the last 6 games, hot picks, and a profile for each club</B>
            <B><b>Scout</b> → <b>Differentials</b>: low-owned players the model rates highly, with the reasons</B>
            <B><b>Scout</b> → <b>Fixtures</b>: how easy each club&apos;s next 1, 3, 5 or 8 fixtures are, from opponents&apos; current form and the model; Attack, Defence or Overall view; colours rank each fixture against the others shown</B>
            <B><b>Scout</b> → <b>Compare</b>: 2 or 3 players side by side, Ultimate Team style: an overall rating, six attributes (form, attack, defence, minutes, fixtures, value); then, for a horizon you pick (next GW, 3, 5 or 8 GWs), the app&apos;s pick with reasons, the likely points range, where the points come from, DefCon and defence, attack and minutes, best in each row marked ▲</B>
            <B><b>Scout</b> → <b>Line-ups</b>: every club&apos;s predicted starting XI for the next gameweek (the same one the model uses), with the source, who&apos;s new and who&apos;s dropped since last week; your players highlighted</B>
            <B><b>Scout</b> → <b>Set pieces</b>: first, second and third choice for penalties, corners and direct free kicks at every club, from the official FPL data</B>
            <B><b>Predict</b> → <b>Best XI</b> and <b>Accuracy</b>: the best squad for this gameweek, then how the predictions scored against actual points</B>
            <B><b>Predict</b> → <b>Preview</b>: a short preview of each gameweek (captains, transfers in, differentials, fixtures, injuries), written by Claude about two days before the deadline from the app&apos;s projections and checked so every number in it matches them. Each section is a one-line verdict and a few bullets next to a chart from the same numbers: captain bars, the best picks per position, ownership meters for differentials, the fixture grid and chance-of-playing badges</B>
            <B><b>Model Lab</b> (Pro): build your own model from the parts of ours (29 dials, 15 ready-made models), compare it player by player, score it on actual points, then press <b>Plan with this model</b> to plan your transfers, captain and chips with it. The <b>Lab</b> tab has four steps: <b>My model</b>, <b>Decisions</b> (weeks ahead, hits, captain style, bank, chip rules; 13 planning styles), <b>Side by side</b> (your plan next to ours) and <b>Replay</b> (your decisions on last season, real points). Transfers, Chips and This week show which model made the plan</B>
            <B><b>We said / it happened</b> (Accuracy → a gameweek): a shareable card per finished gameweek: the Best XI and captain projected vs scored, our top picks&apos; hits and misses, and the best scorer we didn&apos;t rate</B>
            <B><b>Player pages</b>: every player has a public page (search a player, or <b>Full player page</b> in the i panel) with projected points for the next 5 gameweeks and how each is built, each week&apos;s likely range, a picker for his chance of any score (6+, 10+, 15+…), fixtures, the model&apos;s view and the latest news. Best XI also shows a <b>Captain call</b>: the top 3 picks with their range and 10+ chance</B>
            <B><b>Help</b> → <b>Guide</b>: this page</B>
            <B><b>Search</b> (top of the sidebar, the magnifier on a phone, or Ctrl+K): type a feature, player or club and jump straight there</B>
            <B><b>Ask AI</b> (the round chat button, bottom right, when signed in): ask about captains, transfers, hits and chips; it only cites real numbers from the app</B>
            <B>Settings (the gear on your account card, bottom of the sidebar on a computer; your avatar menu, top right, on a phone): FPL team, sync, Plan &amp; credits, play style (Safe, Balanced or Bold, with a short quiz), notifications (deadline reminders, plan-change alerts in the last 48 hours, and injury alerts), Dark / Light / Match device and invite friends, with a section menu to jump between them</B>
            <B><b>Planning with</b>: the chip above your account (top bar on a phone) shows the model every plan is made with, Point Taken&apos;s unless you picked your own in the Lab; tap it to change</B>
            <B><b>Free and Pro</b> (Help → Pricing): every research page and your best free-transfer move and captain each week are free. Pro adds the full multi-week transfer plan, chip timing, the Planner, lock / ban, the rivals deep-dive and plan-change alerts: $3.99 a month or $19.99 for the season (to 31 July). Every Pro feature is free for 7 days when you first connect your team (at least until the next deadline), no card needed</B>
            <B><b>Credits</b>: Ask AI uses 1 credit, a screenshot import 2, Optimize my squad 1 (automatic re-plans are free). Free accounts get 20 credits a month; Pro gets 200; top-ups ($3.99 for 300) never expire; the Own-key pass ($9.99 a season) runs AI on your own Claude API key with no credits. Credits left show in Settings and in the Ask AI panel</B>
            <B><b>Invite friends</b> (Settings → Invite friends): share your link; when a friend signs up with it and connects their FPL team, you both get 20 credits that never expire (up to 10 friends)</B>
            <B><b>Delete account</b> (Settings, at the bottom): removes your account and everything stored for it. A Pro plan bought on the website is cancelled; one bought in the iPhone or Android app is cancelled in that store</B>
            <B><b>Welcome tour</b>: new accounts get a short walkthrough of the app; each release brings a <b>What&apos;s new</b> card with a walkthrough of the new features. Replay either from the top of this page</B>
            <B>Signed out, pointtakenfpl.com opens on a short tour of what the app does; once you&apos;re signed in it goes straight to the app. pointtakenfpl.com/welcome shows the tour any time, with this week&apos;s top player cards, a compare where you pick any two top players, a deadline countdown and a feature tour</B>
          </ul>
        </Card>

        <Card title="Install the app">
          <ul className="space-y-1.5">
            <B>Opens full screen from your home screen, starts on My Team, no browser bars</B>
            <B><b>iPhone, Chrome</b>: tap the Share button at the right of the address bar → <b>Add to Home Screen</b> → <b>Add</b></B>
            <B><b>iPhone, Safari</b>: tap the Share button (square with an arrow) in the toolbar → <b>Add to Home Screen</b> → <b>Add</b></B>
            <B><b>Android, Chrome</b>: tap <b>Install</b> when offered, or the ⋮ menu → <b>Add to Home screen</b> → <b>Install</b></B>
            <B><b>Computer, Chrome or Edge</b>: the install icon at the right of the address bar, or the menu → <b>Install Point Taken</b>; Safari on a Mac: <b>File → Add to Dock</b></B>
            <B>On iPhone the installed app keeps its own sign-in, so log in once inside it</B>
          </ul>
        </Card>

        <Card title="The i button">
          <ul className="space-y-1.5">
            <B>On every recommended player: pitch cards, transfers, chip squads, differentials, the Players table</B>
            <B>&ldquo;Why this pick&rdquo;: the reason for that spot (captain, transfer in, chip squad…)</B>
            <B>Then the model&apos;s factors: minutes and availability, news, form, fixture, points breakdown, price and ownership</B>
            <B>A purple <b>D</b> badge marks a differential (under 10% owned)</B>
          </ul>
        </Card>

        <Card title="Reading the Players table">
          <ul className="space-y-1.5">
            <B><b>xPts</b>: projected points next gameweek; greener is higher</B>
            <B><b>Next 5</b>: projected points over the next five gameweeks</B>
            <B><b>Opp</b>: next opponent, &ldquo;v MUN (H)&rdquo; at home or &ldquo;v MUN (A)&rdquo; away, coloured by difficulty</B>
            <B><b>Price</b>, <b>Own %</b> (managers who own him), <b>Last szn</b> (last season&apos;s points)</B>
            <li className="flex flex-wrap items-center gap-1">
              • <b>Pos</b>:
              <Chip cls="bg-amber-400/15 text-amber-600 ring-amber-400/30 dark:text-amber-400">GK</Chip>
              <Chip cls="bg-emerald-400/15 text-emerald-600 ring-emerald-400/30 dark:text-emerald-400">DEF</Chip>
              <Chip cls="bg-sky-400/15 text-sky-600 ring-sky-400/30 dark:text-sky-400">MID</Chip>
              <Chip cls="bg-rose-400/15 text-rose-600 ring-rose-400/30 dark:text-rose-400">FWD</Chip>
            </li>
            <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                • <b>Status dot</b>:
              </span>
              {STATUS.map((st) => (
                <span key={st.label} className="inline-flex items-center gap-1.5">
                  <Dot cls={st.cls} /> {st.label}
                </span>
              ))}
            </li>
          </ul>
        </Card>

        <Card title="The xPts breakdown">
          <ul className="space-y-1.5">
            <B>Each projection is the sum of the parts below</B>
            <B>Each part is scaled by the chance he starts and his expected minutes</B>
            {COMPONENTS.map((c) => (
              <li key={c.label} className="flex items-start gap-2">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${c.cls}`} />
                <span>
                  <b>{c.label}</b>: {c.note}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Fixture difficulty (FDR)">
          <ul className="space-y-1.5">
            <B>A 1–5 difficulty from team expected goals (last season and this season), not FPL&apos;s rating</B>
            <B>Lower is easier; the projections themselves use each fixture&apos;s expected goals directly</B>
          </ul>
          <div className="flex flex-wrap gap-2">
            {FDR.map((f) => (
              <span key={f.label} className={`inline-flex min-w-16 items-center justify-center rounded-md px-2 py-1 text-xs font-medium ${f.cls}`}>
                {f.label}
              </span>
            ))}
          </div>
        </Card>

        <Card title="News signals">
          <ul className="space-y-1.5">
            <B>Headlines for flagged and popular players are read by Claude twice a day</B>
            <B>Injury, suspension, rotation, transfer and off-pitch news lowers a player&apos;s chance of starting</B>
            <B>Fresh news counts fully; it fades out over two weeks as FPL&apos;s own flag catches up</B>
            <B>If FPL&apos;s flag is already lower, the news isn&apos;t counted twice</B>
            <B>How much news counts is re-learned every gameweek from who actually started</B>
            {CHIPS.map((c) => (
              <li key={c.label} className="flex items-center gap-2">
                <Chip cls={c.cls}>{c.label}</Chip>
                <span className="text-muted-foreground">{c.meaning}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="How the model works">
          <ul className="space-y-1.5">
            <B><b>Minutes first</b>: his last 8 gameweeks, recent ones weighted most, plus injury flags and news</B>
            <B><b>Form</b>: expected goals and assists this season, with last season at half weight, pulled toward the position average</B>
            <B><b>Fixtures</b>: each team&apos;s expected goals for and against, from recent team form blended with bookmaker odds</B>
            <B><b>Accuracy</b>: every change is tested on three past seasons before it ships</B>
            <B><b>Limits</b>: bonus is a rough estimate; set pieces and fixture congestion are being added</B>
          </ul>
        </Card>

        <Card title="How fresh is the data?">
          <ul className="space-y-1.5">
            <B>Prices, injuries, projections, your team and the optimizer refresh every 2 hours</B>
            <B>News is refreshed twice a day</B>
          </ul>
        </Card>
      </div>
    </main>
  );
}
