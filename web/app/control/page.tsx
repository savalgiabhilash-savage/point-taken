import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { notFound } from "next/navigation";
import { isOwner } from "@/lib/current-user";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminClient } from "@/lib/billing";
import { OWN_ACCOUNT_IDS } from "@/lib/owner";
import { PageHeader } from "@/components/shell";
import { PRO_NET_USD } from "@/lib/pricing";
import { AI_PER_USER_USD, FIXED, FIXED_USD, LEVERS, LIMITS, LINKS, PER_USER, REVIEWED, SCENARIOS, STACK, usersFor } from "@/lib/costs";

export const dynamic = "force-dynamic";

// Owner-only admin page (404 for anyone else): live numbers from admin_stats() (migration 0020), the cost and
// capacity model (lib/costs.ts), the tool stack and links to every service.

type Stats = {
  users: number; active_7d: number; active_30d: number; with_team: number; planners: number; push: number;
  ai_uses_month: number; ai_usd_month: number; ai_usd_all: number; db_bytes: number;
  last_projection: string | null; last_optimize: string | null; optimizer_runs: number;
  pro_users?: number; own_key_users?: number; keys_saved?: number; // migration 0021
};

type Funnel = {
  cohorts: { week: string; signups: number; connected: number; returned: number }[];
  weekly_active: { week: string; users: number }[];
  totals: { signups: number; connected: number; returned: number; email_optin: number };
};

type SiteWeek = { week: string; visitors: number; clickers: number; signups: number; team_id: number; paid: number };
type SiteFunnel = {
  weeks: SiteWeek[];
  sources: { source: string; visitors: number; clickers: number }[];
  tracking_since: string | null;
  totals: { signups: number; team_id: number; paid: number };
};

/** Visit → click → sign-up → Team ID → paid (migration 0048, site_funnel). Service role, owner-only page. */
async function loadSiteFunnel(): Promise<SiteFunnel | null> {
  try {
    const { data, error } = await adminClient().rpc("site_funnel");
    return error ? null : (data as SiteFunnel);
  } catch {
    return null;
  }
}

type PageUse = { path: string; users: number; days: number; hits: number };

/** Which pages signed-in people open, last 28 days, your own accounts left out (migration 0050, page_views).
 * Service role, owner-only page. Null before the migration runs. */
async function loadPageViews(): Promise<{ rows: PageUse[]; people: number } | null> {
  try {
    const since = new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10);
    const all: { user_id: string; path: string; hits: number }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await adminClient().from("page_views").select("user_id, path, hits").gte("day", since).range(from, from + 999);
      if (error) return null;
      all.push(...(data as typeof all));
      if (data.length < 1000) break;
    }
    const by = new Map<string, { users: Set<string>; days: number; hits: number }>();
    const people = new Set<string>();
    for (const r of all) {
      if (OWN_ACCOUNT_IDS.includes(r.user_id)) continue;
      people.add(r.user_id);
      const e = by.get(r.path) ?? { users: new Set(), days: 0, hits: 0 };
      e.users.add(r.user_id); e.days += 1; e.hits += r.hits;
      by.set(r.path, e);
    }
    const rows = [...by].map(([path, e]) => ({ path, users: e.users.size, days: e.days, hits: e.hits }))
      .sort((a, b) => b.users - a.users || b.days - a.days || b.hits - a.hits);
    return { rows, people: people.size };
  } catch {
    return null;
  }
}

type Kind = "real" | "code" | "own";
type Account = { id: string; email: string; joined: string; team: boolean; paid: boolean; kind: Kind };

/** Every account sorted into real users, access-code (free season) users and the owner's own accounts, so the
 * counts and the funnel only show real users. Service role, owner-only page. */
async function loadAccounts(): Promise<Account[] | null> {
  try {
    const ad = adminClient();
    const [au, pr, bi, cu] = await Promise.all([
      ad.auth.admin.listUsers({ perPage: 1000 }),
      ad.from("profiles").select("id, fpl_entry_id"),
      ad.from("billing").select("user_id").not("pay_customer_id", "is", null),
      ad.from("access_code_uses").select("user_id"),
    ]);
    if (au.error || pr.error || bi.error || cu.error) return null;
    const team = new Set(pr.data.filter((r) => r.fpl_entry_id != null).map((r) => r.id as string));
    const paid = new Set(bi.data.map((r) => r.user_id as string));
    const coded = new Set(cu.data.map((r) => r.user_id as string));
    return au.data.users.map((u) => ({
      id: u.id, email: (u.email ?? "").toLowerCase(), joined: u.created_at, team: team.has(u.id), paid: paid.has(u.id),
      kind: OWN_ACCOUNT_IDS.includes(u.id) ? "own" : coded.has(u.id) ? "code" : "real",
    }));
  } catch {
    return null;
  }
}

// Monday (UTC) of a timestamp's week, as YYYY-MM-DD: matches site_funnel's date_trunc('week').
const weekOf = (iso: string) => {
  const d = new Date(iso);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const TABS = [
  { id: "today", label: "Today", q: "Is anything wrong?" },
  { id: "growth", label: "Growth", q: "Are people coming, signing up and paying?" },
  { id: "model", label: "Model", q: "Are the predictions getting better?" },
  { id: "money", label: "Money & setup", q: "What it costs, how far it scales, where everything lives" },
] as const;
type TabId = (typeof TABS)[number]["id"];

type UserRow = { email: string | null; name: string | null; team_id: number | null; joined: string; last_active: string | null };

// Active within the last hour (admin_users' last_active is accurate to about an hour).
const isLive = (iso: string | null) => iso != null && Date.now() - Date.parse(iso) < 60 * 60 * 1000;

const stale = (iso: string | null | undefined) => iso != null && Date.now() - Date.parse(iso) > 3 * 60 * 60 * 1000;
const fmtN = (n: number) => n.toLocaleString("en-GB");
const pctOf = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const ago = (iso: string | null) => {
  if (!iso) return "—";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

type CodeRow = {
  code: string; max_uses: number; pro_until: string; note: string | null; active: boolean;
  uses: { user_id: string; used_at: string; email: string | null; name: string | null }[];
};

/** Access codes (migration 0033) and who redeemed them. Service role: this page is owner-only (checked first). */
async function loadCodes(): Promise<CodeRow[] | null> {
  try {
    const ad = adminClient();
    const [c, u] = await Promise.all([
      ad.from("access_codes").select("code, max_uses, pro_until, note, active").order("created_at"),
      ad.from("access_code_uses").select("code, user_id, used_at").order("used_at"),
    ]);
    if (c.error || u.error) return null;
    const ids = [...new Set(u.data.map((x) => x.user_id as string))];
    const people = new Map(await Promise.all(ids.map(async (id) => {
      const { data } = await ad.auth.admin.getUserById(id);
      const m = (data.user?.user_metadata ?? {}) as { full_name?: string; name?: string };
      return [id, { email: data.user?.email ?? null, name: m.full_name ?? m.name ?? null }] as const;
    })));
    return c.data.map((k) => ({
      ...(k as Omit<CodeRow, "uses">),
      uses: u.data.filter((x) => x.code === k.code).map((x) => ({
        user_id: x.user_id as string, used_at: x.used_at as string, ...(people.get(x.user_id as string) ?? { email: null, name: null }),
      })),
    }));
  } catch {
    return null;
  }
}

type Learner = { gws: number; helped: number; worse?: number; verdict: string };
type Card = {
  gw: number; status: "ok" | "missing" | "invalid"; reason?: string; n?: number; rmse?: number; rmse_raw?: number | null;
  bias?: number | null; minutes?: { rmse: number; bias: number }; top20?: { avg: number; best_possible: number };
  top_pick?: { pred: number; actual: number }; parts?: Record<string, { rmse: number; share: number; pred: number; actual: number }>;
  surprises?: Surprises;
};
// Surprise audit (worker scorecard.py surprises): the week's biggest misses, each player with a cause.
type Surprises = {
  players: { player_id: number; name: string | null; team: string | null; position: string; pred: number; actual: number; minutes: number; cause: string; detail: string }[];
  teams: { team: string; pred_goals: number; goals: number; cs_chance: number | null; clean_sheet: boolean | null }[];
  causes: Record<string, number>;
};
const CAUSE_NOTE: Record<string, string> = {
  finishing: "luck: returns far from his own match xG/xA",
  chances: "we misjudged his involvement (form, role, team phase): a model gap",
  minutes: "played much more or less than expected",
  "clean sheet": "a clean sheet we didn't expect, or one we did that didn't come",
  bonus: "bonus points", defcon: "defensive contributions", saves: "saves", deductions: "cards, own goals, goals conceded",
  returns: "returns, roughly in line with his chances",
};
type Season = {
  missing: number[]; invalid: number[]; gws_ok: number[]; rmse: number | null; biggest_part: string | null;
  parts_share: Record<string, number>; learners: Record<string, Learner>; next_hypothesis: string | null;
  cause_share?: Record<string, number>;
  live_vs_core?: { gws: number; live: { top20: number; captain: number }; core: { top20: number; captain: number };
    top20_diff: number; captain_diff: number; verdict: string } | null;
};
type Hypo = { id: string; claim: string; test: string; bar: string; status: string; result: string | null };

/** Prediction scorecard + hypothesis ledger (migration 0047; worker scorecard.py). Service role, owner-only page. */
async function loadScorecard(): Promise<{ cards: Card[]; season: Season | null; hypos: Hypo[] } | null> {
  try {
    const ad = adminClient();
    const [sc, hy] = await Promise.all([
      ad.from("scorecard").select("gw, data").order("gw"),
      ad.from("hypotheses").select("id, claim, test, bar, status, result").order("sort"),
    ]);
    if (sc.error || hy.error) return null;
    const rows = sc.data as { gw: number; data: unknown }[];
    return {
      cards: rows.filter((r) => r.gw > 0).map((r) => r.data as Card),
      season: (rows.find((r) => r.gw === 0)?.data as Season) ?? null,
      hypos: hy.data as Hypo[],
    };
  } catch {
    return null;
  }
}

export default async function ControlPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (!(await isOwner())) notFound();
  const want = (await searchParams).tab;
  const tab: TabId = TABS.some((t) => t.id === want) ? (want as TabId) : "today";
  const sb = await createServerSupabase();
  const [sr, fun, ur, codes, score, siteRaw, accounts, pages] = await Promise.all([
    sb.rpc("admin_stats"), sb.rpc("admin_funnel"), sb.rpc("admin_users"), loadCodes(), loadScorecard(), loadSiteFunnel(), loadAccounts(), loadPageViews(),
  ]);
  // Account steps of the funnel (accounts, Team ID, paid) count real users only: not the owner's own accounts and
  // not access-code users (their season is free). Recomputed here from the accounts list.
  const real = (accounts ?? []).filter((a) => a.kind === "real");
  const site: SiteFunnel | null = siteRaw && accounts ? {
    ...siteRaw,
    weeks: siteRaw.weeks.map((w) => {
      const wk = real.filter((a) => weekOf(a.joined) === String(w.week).slice(0, 10));
      return { ...w, signups: wk.length, team_id: wk.filter((a) => a.team).length, paid: wk.filter((a) => a.paid).length };
    }),
    totals: { signups: real.length, team_id: real.filter((a) => a.team).length, paid: real.filter((a) => a.paid).length },
  } : siteRaw;
  const st = (sr.error ? null : sr.data) as Stats | null;
  const fn = (fun.error ? null : fun.data) as Funnel | null;
  const users = (ur.error ? null : ur.data) as UserRow[] | null;
  const kindOf = new Map((accounts ?? []).map((a) => [a.email, a.kind]));
  const group = (k: Kind) => (users ?? []).filter((u) => (kindOf.get((u.email ?? "").toLowerCase()) ?? "real") === k);
  const realUsers = group("real");
  const online = realUsers.filter((u) => isLive(u.last_active)).length;
  const dbMb = st ? st.db_bytes / 1e6 : null;
  // Database capacity uses the live size: room left / per-user growth.
  const limits = LIMITS.map((l) =>
    l.what === "Database size" && dbMb != null ? { ...l, users: Math.max(0, Math.floor((l.free - dbMb) / l.perUser)) } : { ...l, users: usersFor(l) },
  );
  const tightest = [...limits].filter((l) => l.service !== "Supabase" || l.what !== "Monthly active users").sort((a, b) => a.users - b.users)[0];

  // Today's attention list, worst first. Refreshes run every 2 h, so 3 h without one means a run failed.
  const attention: { level: "bad" | "warn"; text: string; tab?: TabId }[] = [];
  if (!st) attention.push({ level: "bad", text: "Live numbers aren't loading (admin_stats)" });
  else {
    if (stale(st.last_projection)) attention.push({ level: "bad", text: `No new projections for ${ago(st.last_projection).replace(" ago", "")}: check the refresh workflow on GitHub` });
    if (stale(st.last_optimize)) attention.push({ level: "bad", text: `No new plans for ${ago(st.last_optimize).replace(" ago", "")}: check the optimize workflow` });
    if (dbMb != null && dbMb > 400) attention.push({ level: "warn", text: `Database at ${dbMb.toFixed(0)} of 500 MB`, tab: "money" });
  }
  const gaps = score?.season ? score.season.missing.length + score.season.invalid.length : 0;
  if (gaps) attention.push({ level: "warn", text: `Prediction log: ${gaps} gameweek${gaps > 1 ? "s" : ""} missing or invalid`, tab: "model" });
  if (!site) attention.push({ level: "warn", text: "Visitor funnel needs database migration 0048 (Supabase SQL editor)", tab: "growth" });
  if (tightest.users < 200) attention.push({ level: "warn", text: `About ${fmtN(tightest.users)} active users before the first free limit (${tightest.service})`, tab: "money" });
  for (const k of codes ?? []) if (k.active && k.uses.length >= k.max_uses) attention.push({ level: "warn", text: `Access code ${k.code} is used up (${k.uses.length} of ${k.max_uses})`, tab: "growth" });

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Control room">
        <ul>
          <li>• Only you can see this page</li>
          <li>• {TABS.find((t) => t.id === tab)!.q}</li>
        </ul>
      </PageHeader>

      <nav aria-label="Control room" className="fade-right mt-4 flex gap-2 overflow-x-auto pb-1 pr-8 [scrollbar-width:none]">
        {TABS.map((t) => (
          <Link key={t.id} href={t.id === "today" ? "/control" : `/control?tab=${t.id}`} aria-current={t.id === tab ? "page" : undefined}
            className={`press inline-flex h-10 shrink-0 items-center rounded-md px-4 font-display text-[15px] tracking-wide whitespace-nowrap ${
              t.id === tab ? "bg-grad glow" : "border border-border bg-card text-muted-foreground hover:text-foreground"}`}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "today" && <>
      <Section title="At a glance">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="Online now" value={users ? fmtN(online) : "—"} sub={users ? `of ${fmtN(realUsers.length)} real users (last hour)` : "needs migration 0027"} />
          <Tile label="Sign-ups this week" value={site ? fmtN(site.weeks[0]?.signups ?? 0) : fn ? fmtN(fn.cohorts[0]?.signups ?? 0) : "—"}
            sub={site ? `${fmtN(site.weeks[0]?.visitors ?? 0)} visitors this week` : "visitors need migration 0048"} />
          <Tile label="Paying" value={accounts ? fmtN(real.filter((a) => a.paid).length) : "—"}
            sub={accounts ? `real users who paid · ${fmtN(group("code").length)} on an access code` : "accounts not loading"} />
          <Tile label="Model" value={st ? ago(st.last_projection) : "—"} sub="last projections" warn={stale(st?.last_projection)} />
        </div>
        <h3 className="mb-2 mt-4 text-sm font-semibold">Needs attention</h3>
        {attention.length ? (
          <ul className="space-y-1.5 text-sm">
            {attention.map((a) => (
              <li key={a.text} className="flex gap-2">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.level === "bad" ? "bg-red-400" : "bg-amber-400"}`} />
                <span>{a.text}{a.tab ? <> · <Link href={`/control?tab=${a.tab}`} className="text-sky-300 hover:underline">open</Link></> : null}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-emerald-400">All clear: projections and plans are fresh, the prediction log is complete and nothing is near a limit.</p>
        )}
      </Section>

      {/* live */}
      <Section title="Live">
        {st ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="Accounts" value={fmtN(st.users)} sub={`${fmtN(st.with_team)} with a team`} />
            <Tile label="Active" value={`${fmtN(st.active_7d)} / ${fmtN(st.active_30d)}`} sub="7 days / 30 days" />
            <Tile label="AI this month" value={`$${Number(st.ai_usd_month).toFixed(2)}`} sub={`${fmtN(st.ai_uses_month)} uses · $${Number(st.ai_usd_all).toFixed(2)} all time (Ask AI + imports)`} />
            <Tile label="Database" value={`${dbMb!.toFixed(0)} MB`} sub={`of 500 MB free (${((dbMb! / 500) * 100).toFixed(0)}%)`} warn={dbMb! > 400} />
            <Tile label="Projections" value={ago(st.last_projection)} sub="last model run" />
            <Tile label="Optimizer" value={ago(st.last_optimize)} sub={`${fmtN(st.optimizer_runs)} saved plans`} />
            <Tile label="Planners" value={fmtN(st.planners)} sub="saved manual plans" />
            <Tile label="Push" value={fmtN(st.push)} sub="devices with notifications" />
            <Tile label="Paying" value={st.pro_users == null ? "—" : `${fmtN(st.pro_users)} Pro`} sub={st.pro_users == null ? "needs migration 0021" : `${fmtN(st.own_key_users ?? 0)} Own-key passes · ${fmtN(st.keys_saved ?? 0)} keys saved`} />
            <Tile label="Pro revenue" value={st.pro_users == null ? "—" : `~$${(st.pro_users * PRO_NET_USD).toFixed(0)}/mo`} sub={`after fees; Vercel Pro ($20) is covered at ${Math.ceil(20 / PRO_NET_USD)} Pro users`} />
          </div>
        ) : (
          <p className="text-sm text-amber-300">Live numbers need database migration 0020 (admin_stats). Run it in the Supabase SQL editor.</p>
        )}
      </Section>

      </>}

      {tab === "model" && <>
      {/* prediction scorecard (migration 0047) */}
      <Section title="Prediction scorecard">
        {score ? <Scorecard {...score} /> : (
          <p className="text-sm text-amber-300">The scorecard needs database migration 0047 (scorecard, hypotheses). Run it in the Supabase SQL editor; the next refresh fills it.</p>
        )}
      </Section>

      </>}

      {tab === "growth" && <>
      <Section title="Funnel: visit to paid">
        <SiteFunnelView site={site} />
      </Section>

      <Section title="Pages opened">
        <PageViewsView pages={pages} />
      </Section>

      {/* users (migration 0027), split into real users, access-code users and your own accounts */}
      <Section title="Users">
        {users ? (
          <div className="space-y-5">
            <p className="text-sm text-muted-foreground">
              <span className="font-semibold text-emerald-400">{online} active in the last hour</span> · {realUsers.length} real users, most recent first.
              Accurate to about an hour (session refreshes and page visits). Only real users count in the funnel and the headline numbers.
            </p>
            <UserTable title={`Real users (${realUsers.length})`} rows={realUsers} />
            <UserTable title={`Access code, free season (${group("code").length})`} rows={group("code")} />
            <UserTable title={`Your accounts (${group("own").length})`} rows={group("own")} />
          </div>
        ) : (
          <p className="text-sm text-amber-300">The user list needs database migration 0027 (admin_users). Run it in the Supabase SQL editor.</p>
        )}
      </Section>

      {/* access codes (migration 0033) */}
      <Section title="Access codes">
        {codes ? (
          codes.length ? (
            <div className="space-y-4">
              {codes.map((k) => (
                <div key={k.code}>
                  <p className="mb-1 text-sm">
                    <span className="font-mono font-semibold">{k.code}</span>
                    <span className="text-muted-foreground"> · {k.uses.length} of {k.max_uses} used · Pro until <LocalTime at={k.pro_until} show="date" year />{k.note ? ` · ${k.note}` : ""}{k.active ? "" : " · switched off"}</span>
                  </p>
                  {k.uses.length ? (
                    <Table
                      head={["User", "Redeemed"]}
                      rows={k.uses.map((u) => [
                        <div key="u" className="min-w-0">
                          <div className="font-medium">{u.name ?? u.email ?? u.user_id}</div>
                          {u.name && u.email ? <div className="text-xs text-muted-foreground">{u.email}</div> : null}
                        </div>,
                        <span key="d" className="whitespace-nowrap text-muted-foreground">{ago(u.used_at)}</span>,
                      ])}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">Nobody has used it yet.</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No access codes yet.</p>
          )
        ) : (
          <p className="text-sm text-amber-300">Access codes need database migration 0033.</p>
        )}
      </Section>

      {/* after sign-up (migration 0025) */}
      <Section title="After sign-up: do they stay?">
        {fn ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Tile label="Signed up" value={fmtN(fn.totals.signups)} sub="all time" />
              <Tile label="Connected a team" value={pctOf(fn.totals.connected, fn.totals.signups)} sub={`${fmtN(fn.totals.connected)} of sign-ups`} warn={fn.totals.signups >= 10 && fn.totals.connected / fn.totals.signups < 0.3} />
              <Tile label="Came back (7+ days)" value={pctOf(fn.totals.returned, fn.totals.connected)} sub={`${fmtN(fn.totals.returned)} of connected`} />
              <Tile label="Email reminders" value={fmtN(fn.totals.email_optin)} sub="opted in" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              • Roadmap rule: under 30% connecting a team by GW20 → fix onboarding before building more features.
              {" "}• &quot;Came back&quot; = used the site 7+ days after signing up.
            </p>
            <Table
              head={["Sign-up week", "Signed up", "Connected", "Came back", "Active that week"]}
              rows={fn.cohorts.map((c) => {
                const wa = fn.weekly_active.find((w) => w.week === c.week);
                return [
                  new Date(c.week).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
                  fmtN(c.signups),
                  `${fmtN(c.connected)} (${pctOf(c.connected, c.signups)})`,
                  `${fmtN(c.returned)} (${pctOf(c.returned, c.signups)})`,
                  wa ? fmtN(wa.users) : "—",
                ];
              })}
            />
          </>
        ) : (
          <p className="text-sm text-amber-300">The funnel needs database migration 0025. Run it in the Supabase SQL editor.</p>
        )}
      </Section>

      </>}

      {tab === "money" && <>
      {/* capacity */}
      <Section title="Capacity on the current (free) setup">
        <p className="mb-3 text-sm text-muted-foreground">
          • About <b className="text-foreground">{fmtN(tightest.users)} active users</b> before the first limit ({tightest.service} {tightest.what.toLowerCase()}). Per active user a month: ~{PER_USER.pageViews} page views, {PER_USER.aiQuestions} Ask AI questions.
        </p>
        <Table
          head={["Service", "Limit (free)", "Per active user", "Users it carries", "Then"]}
          rows={limits.map((l) => [
            <span key="s"><b>{l.service}</b> · {l.what}<span className="block text-xs text-muted-foreground">{l.note}</span></span>,
            `${fmtN(l.free)} ${l.unit}`,
            `${l.perUser < 10 ? l.perUser.toFixed(2) : fmtN(Math.round(l.perUser))}`,
            <b key="u" className={l === tightest ? "text-amber-300" : ""}>{fmtN(l.users)}</b>,
            <span key="n" className="text-xs text-muted-foreground">{l.next}</span>,
          ])}
        />
      </Section>

      {/* costs */}
      <Section title="What it costs">
        <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Fixed each month (any number of users): ~${FIXED_USD}</h3>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {FIXED.map((f) => (
                <li key={f.item}>• {f.item}: <b className="text-foreground">${f.usd}</b></li>
              ))}
            </ul>
            <h3 className="mb-2 mt-4 text-sm font-semibold">Per active user: ~${AI_PER_USER_USD.toFixed(2)} a month</h3>
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li>• Ask AI: {PER_USER.aiQuestions} questions × ${PER_USER.aiUsdPerQuestion} (measured)</li>
              <li>• Screenshot import: ~$0.01 once</li>
              <li>• Hosting, database, optimizer: $0 while within the free limits above</li>
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Projected monthly total</h3>
            <Table
              head={["Active users", "Setup", "Per month", "Per user"]}
              rows={SCENARIOS.map((s) => [fmtN(s.users), <span key="x" className="text-xs">{s.setup}</span>, <b key="u">${Math.round(s.usd)}</b>, `$${(s.usd / s.users).toFixed(2)}`])}
            />
          </div>
        </div>
        <ul className="mt-4 space-y-1 text-sm text-muted-foreground">
          {LEVERS.map((l) => <li key={l}>• {l}</li>)}
          <li>• Estimates reviewed {REVIEWED} (lib/costs.ts); the Anthropic console has the exact AI bill</li>
        </ul>
      </Section>

      {/* stack */}
      <Section title="Tool stack">
        <Table head={["Layer", "Tools"]} rows={STACK.map((s) => [<b key="l">{s.layer}</b>, s.tools])} />
      </Section>

      {/* links */}
      <Section title="Links">
        <div className="grid gap-4 sm:grid-cols-3">
          {LINKS.map((g) => (
            <div key={g.group}>
              <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.group}</h3>
              <ul className="space-y-1.5 text-sm">
                {g.items.map((i) => (
                  <li key={i.label}>
                    {i.href.startsWith("/") ? (
                      <Link href={i.href} className="text-sky-300 hover:underline">{i.label}</Link>
                    ) : (
                      <a href={i.href} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">{i.label} ↗</a>
                    )}
                    {i.note ? <span className="block text-xs text-muted-foreground">{i.note}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
      </>}
    </main>
  );
}

const PART_NAME: Record<string, string> = {
  appearance: "Appearance", goals: "Goals", assists: "Assists", clean_sheet: "Clean sheet", saves: "Saves",
  defcon: "DefCon", bonus: "Bonus", deductions: "Deductions",
};
const LEARNER_NAME: Record<string, string> = {
  calibration: "Accuracy correction", lineup: "Predicted line-ups: named", lineup_out: "Predicted line-ups: left out", penalty: "Penalty order", setpiece: "Set pieces",
  return: "Return from injury", scorer: "Scorer odds", news: "News",
};
const f2 = (n: number | null | undefined, d = 2) => (n == null ? "—" : n.toFixed(d));

function Scorecard({ cards, season, hypos }: { cards: Card[]; season: Season | null; hypos: Hypo[] }) {
  if (!season) return <p className="text-sm text-muted-foreground">Filled by the next refresh (worker scorecard.py).</p>;
  const ok = cards.filter((c) => c.status === "ok");
  const last = [...ok].reverse().find((c) => c.parts);
  const cal = season.learners.calibration;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each finished gameweek, the pre-deadline predictions against what happened (actual points only). Error by part shows where the misses come
        from; the learners are re-fitted walk-forward and checked against not applying them. One hypothesis is tested at a time.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Error (RMSE)" value={f2(season.rmse, 3)} sub={`${season.gws_ok.length} gameweeks, points per player-match`} />
        <Tile label="Accuracy correction" value={`${cal?.helped ?? 0} of ${cal?.gws ?? 0}`} sub="gameweeks it lowered the error" />
        <Tile label="Biggest error part" value={season.biggest_part ? PART_NAME[season.biggest_part] : "—"} sub="share of squared error (includes pure chance)" />
        <Tile label="Log health" value={season.missing.length + season.invalid.length ? `${season.missing.length + season.invalid.length} GWs out` : "Complete"}
          sub={[season.missing.length ? `missing GW${season.missing.join(", ")}` : "", season.invalid.length ? `invalid GW${season.invalid.join(", ")}` : ""].filter(Boolean).join(" · ") || "every GW logged"}
          warn={season.missing.length + season.invalid.length > 0} />
      </div>
      <div className="max-h-[360px] overflow-auto rounded-xl border">
        <Table head={["GW", "Players", "RMSE", "Without correction (green = it helped)", "Predicted ÷ actual", "Minutes RMSE", "Top 20 avg (best)", "Top pick"]}
          rows={[...cards].reverse().map((c) => c.status === "ok" ? [
            `GW${c.gw}`, String(c.n), f2(c.rmse, 3),
            c.rmse_raw == null ? "—" : <span className={c.rmse! < c.rmse_raw ? "text-emerald-400" : "text-red-400"}>{f2(c.rmse_raw, 3)}</span>,
            f2(c.bias), f2(c.minutes?.rmse, 1),
            c.top20 ? `${f2(c.top20.avg)} (${f2(c.top20.best_possible)})` : "—",
            c.top_pick ? `${f2(c.top_pick.pred, 1)} → ${c.top_pick.actual}` : "—",
          ] : [`GW${c.gw}`, <span key="s" className="whitespace-nowrap text-amber-300">{c.status === "missing" ? "Not logged" : `Invalid (${c.reason ?? "check"})`}</span>, "", "", "", "", "", ""])} />
      </div>
      {last?.parts ? (
        <div>
          <p className="mb-1 text-sm font-semibold">Where the error comes from (GW{last.gw}, per player-match)</p>
          <Table head={["Part", "Predicted", "Actual", "RMSE", "Share of error"]}
            rows={Object.entries(last.parts).map(([k, v]) => [PART_NAME[k] ?? k, f2(v.pred, 3), f2(v.actual, 3), f2(v.rmse, 3), `${Math.round(v.share * 100)}%`])} />
          <p className="mt-1 text-xs text-muted-foreground">A big share can be pure chance (goals are). A gap between predicted and actual over several weeks is the fixable part.</p>
        </div>
      ) : null}
      <SurpriseAudit cards={ok} share={season.cause_share} />
      <div>
        <p className="mb-1 text-sm font-semibold">Live layers vs core model (R5b, from GW19)</p>
        {season.live_vs_core ? (
          <Table head={["Gameweeks", "Top 20 avg: live / core", "Captain avg: live / core", "Verdict"]}
            rows={[[String(season.live_vs_core.gws),
              `${f2(season.live_vs_core.live.top20)} / ${f2(season.live_vs_core.core.top20)}`,
              `${f2(season.live_vs_core.live.captain)} / ${f2(season.live_vs_core.core.captain)}`,
              <span key="v" className={season.live_vs_core.verdict.startsWith("live trails") ? "text-red-400" : season.live_vs_core.verdict === "too early" ? "text-muted-foreground" : "text-emerald-400"}>{season.live_vs_core.verdict}</span>]]} />
        ) : <p className="text-sm text-muted-foreground">First result after GW19 is scored.</p>}
        <p className="mt-1 text-xs text-muted-foreground">Core = the same model without news, predicted line-ups, penalty and set-piece takers, scorer and assist odds (what the season replay tests). The live layers must match or beat it on top-20 and captain points; after 4 gameweeks, if live trails on both, they are switched off until they earn it back.</p>
      </div>
      <div>
        <p className="mb-1 text-sm font-semibold">Live learners, checked out of sample</p>
        <Table head={["Learner", "Gameweeks", "Helped", "Worse", "Verdict"]}
          rows={Object.entries(season.learners).map(([k, v]) => [LEARNER_NAME[k] ?? k, String(v.gws), String(v.helped), v.worse == null ? "—" : String(v.worse),
            <span key="v" className={v.verdict === "helps" ? "text-emerald-400" : v.verdict.startsWith("consider") ? "text-red-400" : "text-muted-foreground"}>{v.verdict}</span>])} />
      </div>
      <div>
        <p className="mb-1 text-sm font-semibold">Hypothesis ledger {season.next_hypothesis ? <span className="font-normal text-muted-foreground">· now: {season.next_hypothesis}</span> : null}</p>
        <Table head={["", "Claim", "Test", "Bar to pass", "Status"]}
          rows={hypos.map((h) => [h.id, h.claim, h.test, h.bar,
            <span key="s" className={h.status === "proved" ? "text-emerald-400" : h.status === "rejected" ? "text-red-400" : h.status === "testing" ? "text-sky-300" : "text-muted-foreground"}>
              {h.status}{h.result ? <span className="block text-xs text-muted-foreground">{h.result}</span> : null}</span>])} />
      </div>
    </div>
  );
}

function SurpriseAudit({ cards, share }: { cards: Card[]; share?: Record<string, number> }) {
  const withS = cards.filter((c) => c.surprises?.players.length);
  const [last] = withS.slice(-1);
  if (!last?.surprises) return null;
  const s = last.surprises;
  return (
    <div>
      <p className="mb-1 text-sm font-semibold">Surprise audit (GW{last.gw}): the 10 biggest misses and why</p>
      {share && Object.keys(share).length ? (
        <p className="mb-2 text-xs text-muted-foreground">
          Season so far ({withS.length} GWs): {Object.entries(share).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(" · ")}.
          Finishing is luck; chances and minutes are where the model can improve.
        </p>
      ) : null}
      <Table head={["Player", "Predicted", "Actual", "Min", "Cause", "Detail"]}
        rows={s.players.map((p) => [`${p.name ?? p.player_id} (${p.team ?? "?"} ${p.position})`, f2(p.pred, 1), String(p.actual), String(p.minutes),
          <span key="c" title={CAUSE_NOTE[p.cause] ?? ""} className={p.cause === "chances" || p.cause === "minutes" ? "text-amber-300" : "text-muted-foreground"}>{p.cause}</span>,
          p.detail || CAUSE_NOTE[p.cause] || ""])} />
      {s.teams.length ? (
        <div className="mt-2">
          <Table head={["Team", "Predicted goals", "Goals", "Clean sheet chance", "Clean sheet"]}
            rows={s.teams.map((t) => [t.team, f2(t.pred_goals), String(t.goals), t.cs_chance == null ? "—" : `${Math.round(t.cs_chance * 100)}%`,
              t.clean_sheet == null ? "—" : t.clean_sheet ? "yes" : "no"])} />
        </div>
      ) : null}
    </div>
  );
}

const STEPS: { key: keyof Omit<SiteWeek, "week">; label: string; what: string }[] = [
  { key: "visitors", label: "Visited", what: "people on the landing page (once a day each, bots removed)" },
  { key: "clickers", label: "Clicked Start", what: "pressed Start free or Sign in" },
  { key: "signups", label: "Created an account", what: "new accounts" },
  { key: "team_id", label: "Added Team ID", what: "of those accounts, connected their FPL team" },
  { key: "paid", label: "Paid", what: "of those accounts, bought Pro, the season pass or credits" },
];

/** Visit → click → sign-up → Team ID → paid, the last 4 weeks, with the biggest drop called out; then by week and by source. */
function PageViewsView({ pages }: { pages: { rows: PageUse[]; people: number } | null }) {
  if (!pages) return <p className="text-sm text-amber-300">Needs database migration 0050 (page_views, track_page). Run it in the Supabase SQL editor; pages are counted from then on.</p>;
  if (!pages.rows.length) return <p className="text-sm text-muted-foreground">No pages recorded yet (signed-in users, last 28 days, your own accounts left out).</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Last 28 days, signed-in users only, your own accounts left out: {pages.people} {pages.people === 1 ? "person" : "people"}.
        People = how many opened it; days = person-days it was opened; views = every open.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left">Page</th><th className="text-right">People</th><th className="text-right">Days</th><th className="text-right">Views</th></tr></thead>
          <tbody>
            {pages.rows.map((r) => (
              <tr key={r.path} className="border-t border-border">
                <td className="py-1 font-mono text-xs">{r.path}</td>
                <td className="text-right tabular-nums">{r.users}</td>
                <td className="text-right tabular-nums">{r.days}</td>
                <td className="text-right tabular-nums">{r.hits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SiteFunnelView({ site }: { site: SiteFunnel | null }) {
  if (!site) return <p className="text-sm text-amber-300">Needs database migration 0048 (site_events, site_funnel). Run it in the Supabase SQL editor; visits are counted from then on.</p>;
  const last4 = site.weeks.slice(0, 4);
  const sum = (k: keyof Omit<SiteWeek, "week">) => last4.reduce((a, w) => a + w[k], 0);
  const vals = STEPS.map((s) => sum(s.key));
  const top = Math.max(...vals, 1);
  // Biggest drop = the step that keeps the smallest share of the step before it (only where the step before has people).
  let drop = -1;
  for (let i = 1; i < vals.length; i++) if (vals[i - 1] > 0 && (drop < 0 || vals[i] / vals[i - 1] < vals[drop] / vals[drop - 1])) drop = i;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Last 4 weeks.{" "}
        {site.tracking_since ? <>Visits counted since <LocalTime at={site.tracking_since} show="date" />. </> : "No visits recorded yet. "}
        Visits and clicks are anonymous (no cookies), so they are counted per week; accounts, Team IDs and payments are the same people, by the week they signed up.
      </p>
      <div className="space-y-2">
        {STEPS.map((s, i) => (
          <div key={s.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <div className="min-w-0">
              <div className="font-medium">{s.label}</div>
              <div className="text-xs text-muted-foreground">{s.what}</div>
            </div>
            <div className="h-7 rounded-md bg-background/60">
              <div className={`h-7 rounded-md ${i === drop ? "bg-amber-500/70" : "bg-grad"}`} style={{ width: `${Math.max(vals[i] ? 2 : 0, (vals[i] / top) * 100)}%` }} />
            </div>
            <div className="w-24 text-right tabular-nums">
              <b>{fmtN(vals[i])}</b>
              <div className="text-xs text-muted-foreground">{i ? `${pctOf(vals[i], vals[i - 1])} of above` : "\u00a0"}</div>
            </div>
          </div>
        ))}
      </div>
      {drop > 0 ? (
        <p className="text-sm"><span className="font-semibold text-amber-300">Biggest drop:</span> {STEPS[drop - 1].label} → {STEPS[drop].label} ({pctOf(vals[drop], vals[drop - 1])} carry on).</p>
      ) : null}
      <Table head={["Week", "Visited", "Clicked", "Accounts", "Team ID", "Paid"]}
        rows={site.weeks.filter((w) => w.visitors + w.signups > 0).map((w) => [
          new Date(w.week).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
          fmtN(w.visitors), `${fmtN(w.clickers)} (${pctOf(w.clickers, w.visitors)})`, fmtN(w.signups),
          `${fmtN(w.team_id)} (${pctOf(w.team_id, w.signups)})`, `${fmtN(w.paid)} (${pctOf(w.paid, w.signups)})`,
        ])} />
      {site.sources.length ? (
        <div>
          <p className="mb-1 text-sm font-semibold">Where visitors came from (30 days)</p>
          <Table head={["Source", "Visited", "Clicked Start"]}
            rows={site.sources.map((x) => [x.source, fmtN(x.visitors), `${fmtN(x.clickers)} (${pctOf(x.clickers, x.visitors)})`])} />
          <p className="mt-1 text-xs text-muted-foreground">Tag links you share with ?ref=name (for example pointtakenfpl.com/?ref=reddit) to see each channel here.</p>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">All time: {fmtN(site.totals.signups)} accounts · {fmtN(site.totals.team_id)} with a Team ID · {fmtN(site.totals.paid)} paid (your own accounts and access-code users excluded).</p>
    </div>
  );
}

function UserTable({ title, rows }: { title: string; rows: UserRow[] }) {
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
      {rows.length ? (
        <div className="max-h-[420px] overflow-auto rounded-xl border">
          <table className="w-full min-w-[460px] text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs whitespace-nowrap text-muted-foreground">
              <tr><th className="px-3 py-2">User</th><th className="px-3 py-2">FPL team</th><th className="px-3 py-2">Joined</th><th className="px-3 py-2">Last active</th></tr>
            </thead>
            <tbody>
              {rows.map((u, i) => {
                const live = isLive(u.last_active);
                return (
                  <tr key={i} className="border-t">
                    <td className="max-w-[14rem] px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className={`size-2 shrink-0 rounded-full ${live ? "bg-emerald-400" : "bg-muted"}`} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{u.name ?? u.email ?? "—"}</div>
                          {u.name && u.email && <div className="truncate text-xs text-muted-foreground">{u.email}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {u.team_id ? <a className="text-brand hover:underline" href={`https://fantasy.premierleague.com/entry/${u.team_id}/history`} target="_blank" rel="noreferrer">{u.team_id}</a> : <span className="text-muted-foreground">not connected</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground"><LocalTime at={u.joined} show="date" /></td>
                    <td className={`whitespace-nowrap px-3 py-2 ${live ? "text-emerald-400" : "text-muted-foreground"}`}>{ago(u.last_active)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-muted-foreground">None.</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 min-w-0 rounded-2xl border border-border bg-card px-4 py-4 break-words">
      <h2 className="mb-3 font-display text-lg">{title}</h2>
      {children}
    </section>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl border px-3 py-2.5 ${warn ? "border-amber-500/50 bg-amber-500/10" : "border-border bg-background/40"}`}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            {head.map((h) => <th key={h} className="whitespace-nowrap px-2 py-1.5 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border/50 align-top">
              {r.map((c, j) => <td key={j} className="px-2 py-2">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
