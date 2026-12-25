import Anthropic from "@anthropic-ai/sdk";
import { createServerSupabase } from "@/lib/supabase/server";
import { addUsage, emptyUsage, logUsage } from "@/lib/ai-usage";
import { triggerReoptimize } from "@/lib/reoptimize";
import { chargeFirst, creditsState, ownKeyFor, refundCredits } from "@/lib/billing";
import { CREDIT_COST } from "@/lib/pricing";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "claude-haiku-4-5";
const ALL_CHIPS = ["wildcard", "freehit", "bboost", "3xc"];
const MEDIA = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function apiKey(): string {
  return [...(process.env.ANTHROPIC_API_KEY ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();
}

const TOOL: Anthropic.Tool = {
  name: "record_squad",
  description: "Record the 15 players shown in a Fantasy Premier League team screenshot.",
  input_schema: {
    type: "object",
    properties: {
      players: {
        type: "array",
        description: "All 15 players — the 11 starters on the pitch, then the 4 substitutes on the bench.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "The player name exactly as shown" },
            position: { type: "string", enum: ["GK", "DEF", "MID", "FWD"] },
            role: { type: "string", enum: ["starter", "bench"], description: "On the pitch or on the bench" },
            is_captain: { type: "boolean", description: "Has the captain (C) armband" },
            is_vice_captain: { type: "boolean", description: "Has the vice-captain (V) armband" },
          },
          required: ["name", "role"],
        },
      },
    },
    required: ["players"],
  },
};

// Fold accents AND the Latin letters that DON'T decompose under NFD (Turkish dotless ı, ø, ł, etc.),
// otherwise names like "Kadıoğlu" normalise to "kadoglu" and won't match a vision-read "Kadioglu".
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/ı/g, "i")
    .replace(/ø/g, "o")
    .replace(/ł/g, "l")
    .replace(/[đð]/g, "d")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/[^a-z]/g, "");

export async function POST(req: Request) {
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });

  // Credits (migration 0021): an Own-key pass with a saved key uses the user's key; otherwise an import costs
  // CREDIT_COST.team_upload, charged before the image is read and given back if the import fails.
  const state = await creditsState(supabase);
  if (!state) return Response.json({ error: "Couldn't check your credits just now. Please try again." }, { status: 503 });
  const ownKey = await ownKeyFor(state, user.id);
  const cost = CREDIT_COST.team_upload;
  const key = ownKey ?? apiKey();
  if (!key) return Response.json({ error: "The team reader isn't configured (missing ANTHROPIC_API_KEY)." }, { status: 503 });

  let body: { image?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const m = (body.image ?? "").match(/^data:(image\/\w+);base64,(.+)$/);
  if (!m || !MEDIA.has(m[1])) {
    return Response.json({ error: "Please upload a PNG, JPEG, GIF, or WebP screenshot." }, { status: 400 });
  }
  const mediaType = m[1] as "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  const data = m[2];

  let charged = false;
  if (!ownKey && !state.owner) {
    const c = await chargeFirst(supabase, cost);
    if (c instanceof Response) return c;
    charged = true;
  }
  // Every failure below gives the credits back.
  const fail = async (body: object, status: number) => {
    if (charged) await refundCredits(user.id, cost);
    return Response.json(body, { status });
  };

  // 1) Read the squad from the image.
  let players: { name: string; position?: string; role: string; is_captain?: boolean; is_vice_captain?: boolean }[] = [];
  try {
    const resp = await new Anthropic({ apiKey: key }).messages.create({
      model: MODEL,
      max_tokens: 1024,
      tools: [TOOL],
      tool_choice: { type: "tool", name: "record_squad" },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data } },
            {
              type: "text",
              text: "This is a Fantasy Premier League team. Read all 15 players — the 11 on the pitch (starters) and the 4 on the bench (substitutes). Mark the captain (C armband) and vice-captain (V armband), and give each player's position. Call record_squad.",
            },
          ],
        },
      ],
    });
    await logUsage(supabase, user.id, "team_upload", MODEL, addUsage(emptyUsage(), resp.usage), 1, !!ownKey);
    const tu = resp.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    players = ((tu?.input as { players?: typeof players })?.players) ?? [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/credit balance|billing|insufficient|quota/i.test(msg)) {
      return fail({ error: "Out of Anthropic credits — add credits at console.anthropic.com." }, 402);
    }
    return fail({ error: `Couldn't read the image: ${msg}` }, 500);
  }
  if (!players.length) return fail({ error: "Couldn't find a team in that image — try a clearer full-squad screenshot." }, 422);

  // 2) Match names to real players.
  const { data: dbPlayers } = await supabase.from("players").select("fpl_id, web_name, position, now_cost, team_id");
  const pool = dbPlayers ?? [];
  const findPlayer = (name: string) => {
    const q = norm(name);
    if (!q) return null;
    return (
      pool.find((p) => norm(p.web_name) === q) ||
      pool.find((p) => norm(p.web_name).includes(q) || q.includes(norm(p.web_name))) ||
      null
    );
  };

  const picks: { element: number; position: number; is_captain: boolean; is_vice_captain: boolean; multiplier: number }[] = [];
  const matchedNames: string[] = [];
  const unmatched: string[] = [];
  let startPos = 1;
  let benchPos = 12;
  const used = new Set<number>();
  for (const p of players) {
    const hit = findPlayer(p.name);
    if (!hit || used.has(hit.fpl_id)) {
      unmatched.push(p.name);
      continue;
    }
    used.add(hit.fpl_id);
    const starter = p.role === "starter";
    picks.push({
      element: hit.fpl_id,
      position: starter ? startPos++ : benchPos++,
      is_captain: !!p.is_captain,
      is_vice_captain: !!p.is_vice_captain,
      multiplier: p.is_captain ? 2 : 1,
    });
    matchedNames.push(hit.web_name);
  }

  // A legal FPL squad only: the optimizer (and every other user's plan run) assumes one.
  const meta = (id: number) => pool.find((p) => p.fpl_id === id);
  const problem = squadProblem(picks.map((pk) => ({ ...pk, pos: meta(pk.element)?.position, team: meta(pk.element)?.team_id })), startPos - 1);
  if (picks.length !== 15) {
    return fail({ error: `Recognised ${picks.length} of 15 players from the image — try a clearer full-squad screenshot.`, unmatched }, 422);
  }
  if (problem) return fail({ error: `That doesn't read as a valid FPL squad (${problem}) — try a clearer screenshot.`, unmatched }, 422);
  // One captain and one vice; if the image didn't show them clearly, leave the armband to the optimizer.
  if (picks.filter((pk) => pk.is_captain).length !== 1) picks.forEach((pk) => { pk.is_captain = false; pk.multiplier = 1; });
  if (picks.filter((pk) => pk.is_vice_captain).length !== 1) picks.forEach((pk) => { pk.is_vice_captain = false; });

  // 3) Save as the user's squad. Preseason it's a draft (gw 0). In-season it's saved as the NEXT gameweek
  //    (latest synced GW + 1): readers take the highest GW, so it overrides the synced squad (e.g. transfers
  //    made for the next deadline, which FPL doesn't show publicly yet) until the deadline, when the sync
  //    writes FPL's real picks for that GW over it. Bank, free transfers and chips carry over from the sync.
  //    Uploaded rows have no fpl_entry_id — that's how the UI tells them apart.
  const { data: synced } = await supabase
    .from("user_team_state")
    .select("gw, bank, free_transfers, chips_available, picks")
    .eq("user_id", user.id)
    .not("fpl_entry_id", "is", null)
    .order("gw", { ascending: false })
    .limit(1);
  const last = synced?.[0] as { gw: number; bank: number | null; free_transfers: number | null; chips_available: string[] | null; picks: { element: number }[] | null } | undefined;
  const inSeason = !!last && last.gw > 0;
  const teamValue = picks.reduce((s, pk) => s + (meta(pk.element)?.now_cost ?? 0), 0);
  // Transfers already made since the sync (players in the screenshot that weren't in the synced squad) use up
  // free transfers and change the bank, so the plan doesn't count them twice. Sold players use the selling prices
  // the last plan stored (today's price if there's none); the next sync replaces the bank with FPL's own.
  const before = new Set((last?.picks ?? []).map((pk) => pk.element));
  const added = picks.filter((pk) => !before.has(pk.element)).map((pk) => pk.element);
  const removed = [...before].filter((id) => !picks.some((pk) => pk.element === id));
  const moved = inSeason && before.size === 15 ? added.length : 0;
  // A sold player raises his SELLING price (purchase + half the rise), not today's price: take it from the last plan.
  const { data: lastRun } = moved
    ? await supabase.from("optimizer_runs").select("transfers").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1)
    : { data: null };
  const sellPrice = ((lastRun?.[0]?.transfers as { sell?: Record<string, number> } | null)?.sell) ?? {};
  const bank = inSeason && last.bank !== null && moved
    ? Math.max(0, last.bank + removed.reduce((s, id) => s + (sellPrice[String(id)] ?? meta(id)?.now_cost ?? 0), 0) - added.reduce((s, id) => s + (meta(id)?.now_cost ?? 0), 0))
    : inSeason ? last.bank : 0;
  const freeTransfers = inSeason && last.free_transfers !== null ? Math.max(0, last.free_transfers - moved) : inSeason ? last.free_transfers : null;
  const { error } = await supabase.from("user_team_state").upsert(
    {
      user_id: user.id,
      gw: inSeason ? last.gw + 1 : 0,
      bank,
      team_value: teamValue,
      free_transfers: freeTransfers,
      chips_available: inSeason ? last.chips_available : ALL_CHIPS,
      picks,
      rank: null,
    },
    { onConflict: "user_id,gw" },
  );
  if (error) return fail({ error: `Couldn't save the team: ${error.message}` }, 500);

  await triggerReoptimize({ userId: user.id }); // refresh the optimizer plan for the new squad (best-effort)

  return Response.json({ ok: true, count: picks.length, matched: matchedNames, unmatched });
}

/** Why a 15 isn't a legal FPL squad (2 GK, 5 DEF, 5 MID, 3 FWD, at most 3 per club, 11 starters), or null. */
function squadProblem(ps: { pos?: string | null; team?: number | null }[], starters: number): string | null {
  const need: Record<string, number> = { GK: 2, DEF: 5, MID: 5, FWD: 3 };
  for (const [pos, n] of Object.entries(need)) {
    const have = ps.filter((p) => p.pos === pos).length;
    if (have !== n) return `${have} ${pos} instead of ${n}`;
  }
  const clubs = new Map<number, number>();
  for (const p of ps) if (p.team != null) clubs.set(p.team, (clubs.get(p.team) ?? 0) + 1);
  if ([...clubs.values()].some((n) => n > 3)) return "more than 3 players from one club";
  if (starters !== 11) return `${starters} starters instead of 11`;
  return null;
}
