import { PlayerLink } from "@/components/player-link";
import { createSupabaseServerClient } from "@/lib/supabase";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { mySquadIds } from "@/lib/my-squad";

export const dynamic = "force-dynamic";
export const metadata = pageMeta(
  "/set-pieces",
  "FPL Penalty Takers, Corners & Free Kicks by Club",
  "Who takes penalties, corners and direct free kicks for every Premier League club in FPL: first and second choice, updated every two hours from the official FPL data.",
);

// Set-piece takers from FPL's own order numbers (set_pieces, migration 0025, refreshed every 2 h by the worker).
// Before that migration runs, only the first-choice flags on players are known, so the page shows those.
type SP = { player_id: number; team_id: number; penalties_order: number | null; corners_order: number | null; freekicks_order: number | null };
type P = { fpl_id: number; web_name: string; team_id: number; status: string | null; is_penalty_taker: boolean | null; is_setpiece_taker: boolean | null };
const KINDS = [
  { key: "penalties_order", label: "Penalties" },
  { key: "corners_order", label: "Corners & indirect FKs" },
  { key: "freekicks_order", label: "Direct free kicks" },
] as const;

export default async function SetPiecesPage() {
  const sb = createSupabaseServerClient();
  const [sp, { data: teamRows }, { data: playerRows }, mine] = await Promise.all([
    sb.from("set_pieces").select("player_id, team_id, penalties_order, corners_order, freekicks_order"),
    sb.from("teams").select("fpl_id, name, short_name").order("name"),
    sb.from("players").select("fpl_id, web_name, team_id, status, is_penalty_taker, is_setpiece_taker"),
    mySquadIds(),
  ]);
  const full = !sp.error && (sp.data ?? []).length > 0;
  const rows = (sp.data ?? []) as SP[];
  const players = new Map(((playerRows ?? []) as P[]).map((p) => [p.fpl_id, p]));
  const teams = (teamRows ?? []) as { fpl_id: number; name: string; short_name: string }[];

  const name = (id: number, order?: number) => {
    const p = players.get(id);
    if (!p) return null;
    return (
      <span key={id} className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${mine.has(id) ? "border-brand bg-brand-soft font-semibold" : "border-border bg-background/50"} ${p.status && p.status !== "a" ? "text-amber-300" : ""}`}>
        {order ? <span className="font-mono text-[10px] text-muted-foreground">{order}</span> : null}<PlayerLink id={id} name={p.web_name} />
      </span>
    );
  };
  const takers = (teamId: number, key: (typeof KINDS)[number]["key"]) =>
    rows.filter((r) => r.team_id === teamId && r[key] != null).sort((a, b) => (a[key] as number) - (b[key] as number)).slice(0, 3);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Set pieces">
        <ul>
          <li>• Who takes penalties, corners and direct free kicks at every club, from the official FPL data (1 = first choice)</li>
          <li>• Set-piece duty adds goal and assist chances; the model already counts it in every player&apos;s xPts</li>
          <li>• Amber = flagged by FPL, so the next in line may take them{mine.size ? "; your players are highlighted" : ""}</li>
        </ul>
      </PageHeader>
      <div className="mt-5 overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2">Club</th>
              {KINDS.map((k) => <th key={k.key} className="px-3 py-2">{k.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {teams.map((t) => {
              const flag = (f: "is_penalty_taker" | "is_setpiece_taker") =>
                [...players.values()].filter((p) => p.team_id === t.fpl_id && p[f]).map((p) => name(p.fpl_id));
              return (
                <tr key={t.fpl_id} className="border-t border-border align-top">
                  <td className="px-3 py-2.5 font-semibold">{t.name}</td>
                  {full
                    ? KINDS.map((k) => (
                        <td key={k.key} className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">{takers(t.fpl_id, k.key).map((r) => name(r.player_id, r[k.key] as number))}</div>
                        </td>
                      ))
                    : [
                        <td key="pen" className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{flag("is_penalty_taker")}</div></td>,
                        <td key="sp" colSpan={2} className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{flag("is_setpiece_taker")}</div></td>,
                      ]}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!full ? <p className="mt-3 text-xs text-muted-foreground">Showing first-choice takers only; the full order appears after the next data refresh.</p> : null}
    </main>
  );
}
