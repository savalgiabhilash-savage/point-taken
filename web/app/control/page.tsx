import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { notFound } from "next/navigation";
import { isOwner } from "@/lib/current-user";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminClient } from "@/lib/billing";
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

type UserRow = { email: string | null; name: string | null; team_id: number | null; joined: string; last_active: string | null };

// Active within the last hour (admin_users' last_active is accurate to about an hour).
const isLive = (iso: string | null) => iso != null && Date.now() - Date.parse(iso) < 60 * 60 * 1000;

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
};
type Season = {
  missing: number[]; invalid: number[]; gws_ok: number[]; rmse: number | null; biggest_part: string | null;
  parts_share: Record<string, number>; learners: Record<string, Learner>; next_hypothesis: string | null;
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

export default async function ControlPage() {
  if (!(await isOwner())) notFound();
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_stats");
  const st = (error ? null : data) as Stats | null;
  const fun = await sb.rpc("admin_funnel");
  const fn = (fun.error ? null : fun.data) as Funnel | null;
  const ur = await sb.rpc("admin_users");
  const users = (ur.error ? null : ur.data) as UserRow[] | null;
  const codes = await loadCodes();
  const score = await loadScorecard();
  const online = (users ?? []).filter((u) => isLive(u.last_active)).length;
  const dbMb = st ? st.db_bytes / 1e6 : null;
  // Database capacity uses the live size: room left / per-user growth.
  const limits = LIMITS.map((l) =>
    l.what === "Database size" && dbMb != null ? { ...l, users: Math.max(0, Math.floor((l.free - dbMb) / l.perUser)) } : { ...l, users: usersFor(l) },
  );
  const tightest = [...limits].filter((l) => l.service !== "Supabase" || l.what !== "Monthly active users").sort((a, b) => a.users - b.users)[0];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Control room">
        <ul>
          <li>• Only you can see this page</li>
          <li>• Live users and spend, what the app costs to run, how many users the current setup carries, and links to every service</li>
        </ul>
      </PageHeader>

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

      {/* prediction scorecard (migration 0047) */}
      <Section title="Prediction scorecard">
        {score ? <Scorecard {...score} /> : (
          <p className="text-sm text-amber-300">The scorecard needs database migration 0047 (scorecard, hypotheses). Run it in the Supabase SQL editor; the next refresh fills it.</p>
        )}
      </Section>

      {/* users (migration 0027) */}
      <Section title="Users">
        {users ? (
          <>
            <p className="mb-2 text-sm text-muted-foreground">
              <span className="font-semibold text-emerald-400">{online} active in the last hour</span> · {users.length} accounts, most recent first.
              Accurate to about an hour (session refreshes and page visits).
            </p>
            <div className="max-h-[420px] overflow-auto rounded-xl border">
              <table className="w-full min-w-[460px] text-sm">
                <thead className="sticky top-0 bg-card text-left text-xs whitespace-nowrap text-muted-foreground">
                  <tr><th className="px-3 py-2">User</th><th className="px-3 py-2">FPL team</th><th className="px-3 py-2">Joined</th><th className="px-3 py-2">Last active</th></tr>
                </thead>
                <tbody>
                  {users.map((u, i) => {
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
          </>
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

      {/* funnel (migration 0025) */}
      <Section title="Funnel">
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
    </main>
  );
}

const PART_NAME: Record<string, string> = {
  appearance: "Appearance", goals: "Goals", assists: "Assists", clean_sheet: "Clean sheet", saves: "Saves",
  defcon: "DefCon", bonus: "Bonus", deductions: "Deductions",
};
const LEARNER_NAME: Record<string, string> = {
  calibration: "Accuracy correction", lineup: "Predicted line-ups", penalty: "Penalty order", setpiece: "Set pieces",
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
