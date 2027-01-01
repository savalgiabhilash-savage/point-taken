import { Notes } from "@/components/notes";
import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { createServerSupabase } from "@/lib/supabase/server";
import { myLeagues, rivalView, type KeyPlayer, type LeagueChoice, type RivalView } from "@/lib/rivals";
import { asGoals, asLeagues } from "@/lib/play-style";
import { MyLeagues, pct } from "@/components/my-leagues";
import { playerHref } from "@/lib/player-slug";
import { planOf } from "@/lib/rival-route";
import { RivalRoute } from "@/components/rival-route";
import { NavSelect } from "@/components/nav-select";
import { Paywall } from "@/components/paywall";
import { proAccess } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mini-league rivals", robots: { index: false } };

// Mini-league rival view (lib/rivals.ts): standings, rivals' captains and chips, the players that decide the
// league, and each manager's chance to win it.

function Players({ title, sub, list }: { title: string; sub: string; list: KeyPlayer[] }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-display text-lg">{title}</h2>
      <p className="text-xs text-muted-foreground">{sub}</p>
      {list.length ? (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground"><th className="pb-1 font-medium">Player</th><th className="pb-1 pl-3 text-right font-medium">You</th><th className="pb-1 pl-3 text-right font-medium">xPts</th><th className="pb-1 pl-3 text-right font-medium">Swing</th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className="border-t border-border/60">
                <td className="py-1.5"><Link href={playerHref(p.id, p.name)} className="hover:text-brand">{p.name}</Link> <span className="text-xs text-muted-foreground">{p.team}</span>
                  <span className="block text-xs text-muted-foreground">{p.starts ? `${p.starts} of ${p.of} rivals start him${p.caps ? `, ${p.caps} as captain` : ""}` : "No rival starts him"}</span></td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right text-xs">{p.mine === 0 ? "Not in XI" : p.mine === 1 ? "Starts" : "Captain"}</td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums">{p.xp.toFixed(1)}</td>
                <td className={`whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums ${p.impact >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{p.impact >= 0 ? "+" : ""}{p.impact.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="mt-3 text-sm text-muted-foreground">None this week.</p>}
    </div>
  );
}

// Chase a rival: the manager the user's plan is chasing (user_metadata.rival, api/rival-chase), if any.
function chasingOf(meta: Record<string, unknown> | undefined): { entry: number; name: string | null } | null {
  const r = meta?.rival as { entry?: unknown; name?: unknown } | null | undefined;
  return r && typeof r.entry === "number" ? { entry: r.entry, name: typeof r.name === "string" ? r.name : null } : null;
}

export default async function LeaguesPage({ searchParams }: { searchParams: Promise<{ l?: string; t?: string }> }) {
  const sp = await searchParams;
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const header = (
    <PageHeader title="Rivals">
      <ul>
        <li>• Your mini-league up to 50 managers: who&apos;s chasing, their captains and chips left, and the players that decide it</li>
        <li>• How to move up: pick any manager to see your chance to pass them, this week&apos;s captain, transfers and chips, and where your squads differ</li>
        <li>• Chance to win: thousands of simulated finishes from each manager&apos;s points per gameweek against the league average so far</li>
        <li>• Rivals&apos; squads are from the last deadline; FPL hides the next ones until the deadline passes</li>
      </ul>
    </PageHeader>
  );
  const wrap = (body: React.ReactNode) => <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">{header}{body}</main>;

  if (!auth.user) return wrap(<p className="mt-4 text-sm text-muted-foreground"><Link href="/login" className="text-brand hover:underline">Log in</Link> and connect your FPL team to see your rivals.</p>);
  // The team ID is on the profile: the newest squad row can be a screenshot upload, which has none.
  const [{ data: prof }, { data: st }] = await Promise.all([
    sb.from("profiles").select("fpl_entry_id").eq("id", auth.user.id).maybeSingle(),
    sb.from("user_team_state").select("bank").eq("user_id", auth.user.id).order("gw", { ascending: false }).limit(1),
  ]);
  const entryId = (prof?.fpl_entry_id as number | null) ?? null;
  if (!entryId) return wrap(<p className="mt-4 text-sm text-muted-foreground">Connect your FPL team in <Link href="/settings#team" className="text-brand hover:underline">Settings</Link> to see your rivals.</p>);

  let view: RivalView | null = null;
  let error = "";
  let leagues: LeagueChoice[] = [];
  const mineNow: { league: LeagueChoice; view: Promise<RivalView | null> }[] = []; // the chosen leagues, for the summary
  try {
    const [mine, { data: runs }, { data: prof }] = await Promise.all([
      myLeagues(entryId),
      sb.from("optimizer_runs").select("gw, suggested_squad, transfers").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(1),
      sb.from("profiles").select("style_dials, goal").eq("id", auth.user.id).maybeSingle(),
    ]);
    // The leagues chosen for the mini-league goal come first.
    const chosen = asGoals(prof?.goal, prof?.style_dials).includes("mini_league") ? asLeagues(prof?.style_dials) : [];
    leagues = [...mine.leagues].sort((a, b) => Number(chosen.includes(b.id)) - Number(chosen.includes(a.id)));
    const pick = leagues.find((l) => String(l.id) === sp.l) ?? leagues[0];
    const gw = mine.gw;
    const plan = planOf(runs?.[0] as Parameters<typeof planOf>[0], (st?.[0]?.bank as number | null) ?? null);
    if (pick && gw) view = await rivalView(sb, entryId, pick, gw, plan, Number(sp.t) || null);
    // The other chosen leagues load one after another (FPL is asked for every manager) and stream in below the header.
    let queue: Promise<unknown> = Promise.resolve();
    if (view && gw) for (const league of leagues.filter((l) => chosen.includes(l.id))) {
      const v = league.id === view.league.id ? Promise.resolve(view)
        : queue.then(() => rivalView(sb, entryId, league, gw, plan, null, false)).catch(() => null);
      queue = v;
      mineNow.push({ league, view: v });
    }
  } catch (e) {
    error = e instanceof Error ? e.message : "FPL didn't answer";
  }
  if (!leagues.length && !error) return wrap(<p className="mt-4 text-sm text-muted-foreground">You&apos;re not in a private classic league of 50 managers or fewer. Join one on the FPL site and it shows up here.</p>);
  if (!view) return wrap(<p className="mt-4 text-sm text-amber-400">Couldn&apos;t load your leagues from FPL ({error}). Try again in a minute.</p>);

  // Free: the table and captains. Pro: chance to win, threats and your edges (the deep-dive).
  const { access } = await proAccess(sb);
  const me = view.rows.find((r) => r.me);
  const leader = view.rows[0];
  const sameCap = me?.captain ? view.rows.filter((r) => !r.me && r.captain === me.captain).length : 0;

  return wrap(
    <>
      {leagues.length > 1 || mineNow.length ? <MyLeagues items={mineNow} access={access} openId={view.league.id} /> : null}

      {leagues.length > 1 ? (
        <div data-tour="league-pick" className="mt-5">
          <NavSelect label="League" value={`/leagues?l=${view.league.id}`} options={leagues.map((l) => ({ href: `/leagues?l=${l.id}`, label: `${l.name} (${l.members})` }))} />
        </div>
      ) : null}

      <section data-tour="rivals" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Your rank", me ? `${me.rank} of ${view.rows.length}` : "—"],
          ["Gap to 1st", me ? (me.rank === 1 ? `+${me.total - (view.rows[1]?.total ?? me.total)} ahead` : `${me.total - leader.total} pts`) : "—"],
          ["Chance to win", !access ? "Pro" : me ? pct(me.winPct) : "—"],
          ["GWs left", String(view.gwsLeft)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg border border-border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">{l}</div>
            <div className="mt-0.5 font-display text-2xl">{v}</div>
          </div>
        ))}
      </section>

      {access && view.route ? <RivalRoute r={view.route} rows={view.rows} leagueId={view.league.id} nextGw={view.nextGw} gwsLeft={view.gwsLeft} chasing={chasingOf(auth.user?.user_metadata)} /> : null}

      <section data-tour="league-table" className="mt-6 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2">#</th><th className="px-3 py-2">Team</th><th className="px-3 py-2 text-right">GW{view.nextGw} proj.</th><th className="px-3 py-2 text-right" title={`League rank now → after GW${view.nextGw}`}>Proj. rank</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 text-right">Gap</th>
              <th className="px-3 py-2 text-right">GW{view.gw}</th><th className="px-3 py-2">Captain</th><th className="px-3 py-2">Chips left</th>{access ? <><th className="px-3 py-2 text-right" title="Your chance to finish above them">You pass</th><th className="px-3 py-2 text-right">Win</th></> : null}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.entry} className={`border-t border-border/60 ${r.me ? "bg-brand-soft" : ""}`}>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.rank}</td>
                <td className="px-3 py-2"><div className="font-medium">{r.team}</div><div className="text-xs text-muted-foreground">{r.manager}</div></td>
                <td className="px-3 py-2 text-right tabular-nums"><b>{r.projNext == null ? "—" : r.projNext.toFixed(1)}</b>{r.projGwRank != null ? <div className="whitespace-nowrap text-xs text-muted-foreground">#{r.projGwRank} this GW</div> : null}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{r.projRank == null ? "—" : <>{r.rank} → <b className={r.projRank < r.rank ? "text-emerald-300" : r.projRank > r.rank ? "text-rose-300" : ""}>{r.projRank}</b></>}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{r.total}</td>
                <td className={`px-3 py-2 text-right font-mono tabular-nums ${r.me ? "text-muted-foreground" : r.gap > 0 ? "text-rose-300" : "text-emerald-300"}`}>{r.me ? "—" : `${r.gap > 0 ? "+" : ""}${r.gap}`}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{r.lastGw ?? "—"}</td>
                <td className="px-3 py-2">{r.captain ?? "—"}{r.chipPlayed ? <span className="ml-1 rounded bg-amber-400/15 px-1 text-[10px] text-amber-800 dark:text-amber-200">{r.chipPlayed}</span> : null}</td>
                <td className="px-3 py-2"><div className="flex gap-1">{r.chipsLeft.length ? r.chipsLeft.map((c) => <span key={c} className="rounded border border-border px-1 text-[10px]">{c}</span>) : <span className="text-xs text-muted-foreground">none</span>}</div></td>
                {access ? <><td className="px-3 py-2 text-right font-mono tabular-nums">{r.beatPct == null ? "—" : `${Math.round(r.beatPct)}%`}</td><td className="px-3 py-2 text-right font-mono tabular-nums">{pct(r.winPct)}</td></> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="mt-2 text-xs text-muted-foreground">
        Assumes rivals keep the 15 they had at the GW{view.gw} deadline and pick their best XI and captain; no transfers, hits or chips. You: {view.planned ? "your plan for the week, transfers included" : "your last team, picked the same way"}.
      </p>
      <Notes label="How the projections work" className="mt-1">
        <ul>
          <li>• GW{view.nextGw} proj.: our projected points for the XI, with the captain counted twice; points hits aren&apos;t taken off</li>
          <li>• Proj. rank: league rank now → after adding those points to each season total</li>
          <li>• FPL hides rivals&apos; transfers and chips until the deadline, so a rival who makes good moves will do better than shown</li>
          <li>• A rival who played a Free Hit last week goes back to the squad they had before it</li>
        </ul>
      </Notes>

      {access ? (
      <section data-tour="threats" className="mt-6 grid gap-4 md:grid-cols-2">
        <Players title="Threats" sub={`Players expected to gain your rivals more than you in GW${view.nextGw}. Swing = points you lose to the average rival; a captain counts twice`} list={view.threats} />
        <Players title="Your edges" sub={`Players expected to gain you more than your rivals in GW${view.nextGw}. Swing = points you gain on the average rival; a captain counts twice`} list={view.edges} />
      </section>
      ) : (
        <Paywall title="How to catch your rivals" preview={false} lines={["How to move up: what to do this week to pass any manager you pick, and your chance of doing it", "Threats: the players your rivals have that you don't, and what each could swing", "Your edges: the players that can win you the league", "Every manager's chance to win, from thousands of simulated finishes"]} />
      )}

      {view.captains.length ? (
        <section className="mt-6 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-display text-lg">Captains, GW{view.gw}</h2>
          <p className="text-xs text-muted-foreground">{me?.captain ? (sameCap ? `${sameCap} of ${view.rows.length - 1} rivals also captained ${me.captain}: no gain or loss on them there.` : `No rival captained ${me.captain}: a differential captain.`) : ""}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {view.captains.map((c) => (
              <span key={c.name} className={`rounded-full border px-3 py-1 text-sm ${c.mine ? "border-brand bg-brand-soft" : "border-border"}`}>{c.name} <b className="font-mono">{c.count}</b></span>
            ))}
          </div>
        </section>
      ) : null}
      <Notes label="How the chance to win works" className="mt-4">Chance to win assumes half of each manager&apos;s edge over the league average so far carries on, with their usual week-to-week spread. It&apos;s an estimate, not a forecast of anyone&apos;s transfers or chips.</Notes>
    </>,
  );
}
