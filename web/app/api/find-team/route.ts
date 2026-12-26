import { NextResponse } from "next/server";
import { adminClient } from "@/lib/billing";
import { fplGet } from "@/lib/fpl-public";
import { teamId } from "@/lib/team-id";

// Find an FPL team by ID, link or name (components/team-finder.tsx). FPL can only look a team up by ID, so names are
// searched in fpl_entries (migration 0049): the overall top 10,000 and Point Taken users' mini-leagues (worker
// entries.py), plus every team looked up here by ID. Public FPL data only.
export const runtime = "nodejs";

export type Found = { id: number; team: string; manager: string; rank: number | null };
type Entry = { id: number; name: string; player_first_name: string; player_last_name: string; summary_overall_rank: number | null };

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  const id = teamId(q);
  if (id) {
    const e = await fplGet<Entry>(`entry/${id}/`, 600);
    if (!e) return NextResponse.json({ results: [], missing: id });
    const found: Found = { id, team: e.name, manager: `${e.player_first_name} ${e.player_last_name}`.trim(), rank: e.summary_overall_rank };
    // Remember it, so the next person can find this team by name (best effort; rank is left to the daily index).
    try {
      await adminClient().from("fpl_entries").upsert({ entry_id: id, team_name: found.team, manager_name: found.manager }, { onConflict: "entry_id" });
    } catch {}
    return NextResponse.json({ results: [found] });
  }
  // Names: letters, digits, spaces and simple punctuation only (keeps the PostgREST filter well-formed).
  const name = q.replace(/[^\p{L}\p{N} '.&!-]/gu, "").trim();
  if (name.length < 3) return NextResponse.json({ results: [] });
  try {
    const { data, error } = await adminClient()
      .from("fpl_entries")
      .select("entry_id, team_name, manager_name, overall_rank")
      .or(`team_name.ilike."*${name}*",manager_name.ilike."*${name}*"`)
      .order("overall_rank", { ascending: true, nullsFirst: false })
      .limit(8);
    if (error) return NextResponse.json({ results: [], indexed: false });
    const results: Found[] = data.map((r) => ({ id: r.entry_id, team: r.team_name, manager: r.manager_name, rank: r.overall_rank }));
    return NextResponse.json({ results }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ results: [], indexed: false });
  }
}
