import { PlayerLink } from "@/components/player-link";
import { createSupabaseServerClient } from "@/lib/supabase";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { mySquadIds } from "@/lib/my-squad";

export const dynamic = "force-dynamic";
export const metadata = pageMeta(
  "/lineups",
  "FPL Predicted Line-ups for Every Premier League Club",
  "Predicted starting XIs for all 20 Premier League clubs for the next FPL gameweek, with how confident the source is, who's in and out since last week, and a link to the source.",
);

// Predicted line-ups (worker/fpl_worker/lineups.py → predicted_lineups): read from news before each deadline,
// and used by the model to move each player's chance of starting. Shown per club, by position, with the
// change since the previous GW's predicted XI and the user's own players highlighted.
type Row = { gw: number; team_id: number; player_id: number; predicted: boolean; confidence: number | null; source: string | null; url: string | null };
type P = { fpl_id: number; web_name: string; position: "GK" | "DEF" | "MID" | "FWD"; team_id: number; status: string | null };
const POS = ["GK", "DEF", "MID", "FWD"] as const;

async function rowsFor(sb: ReturnType<typeof createSupabaseServerClient>, gw: number): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await sb.from("predicted_lineups").select("gw, team_id, player_id, predicted, confidence, source, url").eq("gw", gw).range(from, from + 999);
    out.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) return out;
  }
}

export default async function LineupsPage() {
  const sb = createSupabaseServerClient();
  const [{ data: latest }, { data: dl }, { data: teamRows }, { data: playerRows }, mine] = await Promise.all([
    sb.from("predicted_lineups").select("gw").order("gw", { ascending: false }).limit(1),
    sb.from("gw_deadlines").select("gw").gt("deadline", new Date().toISOString()).order("deadline").limit(1),
    sb.from("teams").select("fpl_id, name, short_name").order("name"),
    sb.from("players").select("fpl_id, web_name, position, team_id, status"),
    mySquadIds(),
  ]);
  const gw = (latest?.[0]?.gw as number | undefined) ?? null;
  const nextGw = (dl?.[0]?.gw as number | undefined) ?? null;
  const [cur, prev] = gw == null ? [[], []] : await Promise.all([rowsFor(sb, gw), rowsFor(sb, gw - 1)]);
  const players = new Map(((playerRows ?? []) as P[]).map((p) => [p.fpl_id, p]));
  const teams = (teamRows ?? []) as { fpl_id: number; name: string; short_name: string }[];

  const clubs = teams.map((t) => {
    const rows = cur.filter((r) => r.team_id === t.fpl_id);
    const xi = rows.filter((r) => r.predicted).map((r) => players.get(r.player_id)).filter(Boolean) as P[];
    const prevXi = new Set(prev.filter((r) => r.team_id === t.fpl_id && r.predicted).map((r) => r.player_id));
    const ids = new Set(xi.map((p) => p.fpl_id));
    const ins = prevXi.size ? xi.filter((p) => !prevXi.has(p.fpl_id)) : [];
    const outs = prevXi.size ? [...prevXi].filter((id) => !ids.has(id)).map((id) => players.get(id)).filter(Boolean) as P[] : [];
    const first = rows.find((r) => r.predicted) ?? rows[0];
    return { t, xi, ins, outs, conf: first?.confidence ?? null, url: first?.url ?? null };
  });
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "source"; } };
  const chip = (p: P, isNew = false) => (
    <span
      key={p.fpl_id}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${mine.has(p.fpl_id) ? "border-brand bg-brand-soft font-semibold" : "border-border bg-background/50"} ${p.status && p.status !== "a" ? "text-amber-300" : ""}`}
      title={p.status && p.status !== "a" ? "Flagged by FPL" : undefined}
    >
      <PlayerLink id={p.fpl_id} name={p.web_name} />{isNew ? <span className="text-[10px] text-emerald-400">new</span> : null}
    </span>
  );

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Predicted line-ups">
        <ul>
          <li>• Each club&apos;s predicted starting XI{gw != null ? ` for GW${gw}` : ""}, read from published line-up predictions and used by the model for every player&apos;s chance of starting</li>
          <li>• <span className="text-emerald-400">new</span> = in the XI this week but not last week; &quot;Out&quot; = dropped since last week; amber = flagged by FPL{mine.size ? "; your players are highlighted" : ""}</li>
        </ul>
      </PageHeader>
      {gw != null && nextGw != null && gw < nextGw ? (
        <p className="mt-3 text-sm text-muted-foreground">These are last week&apos;s: GW{nextGw} predictions usually appear 1–2 days before the deadline</p>
      ) : null}
      {gw == null ? (
        <p className="mt-6 text-sm text-muted-foreground">No predicted line-ups yet this week.</p>
      ) : (
        <>
          <nav className="mt-4 flex flex-wrap gap-1.5">
            {clubs.map(({ t }) => (
              <a key={t.fpl_id} href={`#${t.short_name}`} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">{t.short_name}</a>
            ))}
          </nav>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {clubs.map(({ t, xi, ins, outs, conf, url }) => (
              <section key={t.fpl_id} id={t.short_name} className="min-w-0 scroll-mt-20 rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h2 className="font-display text-xl">{t.name}</h2>
                  {conf != null ? <span className="text-xs text-muted-foreground">{Math.round(conf * 100)}% confident</span> : null}
                  {url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="ml-auto text-xs text-brand hover:underline">{host(url)}</a> : null}
                </div>
                {xi.length ? (
                  <div className="mt-3 space-y-2">
                    {POS.map((pos) => {
                      const row = xi.filter((p) => p.position === pos);
                      return row.length ? (
                        <div key={pos} className="flex items-start gap-2">
                          <span className="w-9 shrink-0 pt-1 text-[11px] font-semibold text-muted-foreground">{pos}</span>
                          <div className="flex min-w-0 flex-wrap gap-1.5">{row.map((p) => chip(p, ins.includes(p)))}</div>
                        </div>
                      ) : null;
                    })}
                    {xi.length < 11 ? <p className="text-xs text-muted-foreground">Only {xi.length} of 11 names could be matched to FPL players.</p> : null}
                    {outs.length ? (
                      <p className="text-xs text-muted-foreground">Out since last week: {outs.map((p, i) => <span key={p.fpl_id}>{i ? ", " : ""}<PlayerLink id={p.fpl_id} name={p.web_name} /></span>)}</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">No predicted XI found yet.</p>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
