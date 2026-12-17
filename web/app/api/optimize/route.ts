import { createServerSupabase } from "@/lib/supabase/server";
import { triggerReoptimize } from "@/lib/reoptimize";
import { adminClient, chargeFirst, creditsState, refundCredits } from "@/lib/billing";
import { CREDIT_COST } from "@/lib/pricing";

export const runtime = "nodejs";

const PENDING_MS = 4 * 60 * 1000; // a paid run normally lands in 1-2 minutes
const busy = () =>
  Response.json({ error: "Already optimizing: your new plan lands in a minute or two. No extra credit was used." }, { status: 409 });

// On-demand optimize: the user clicks "Optimize my squad" (with a chosen horizon) on the Optimizer
// page. The MILP runs in the cloud (GitHub Actions) against their current squad; this route just
// validates and dispatches it. The result lands in optimizer_runs a minute or two later.
export async function POST(req: Request) {
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });

  let horizon = 5;
  try {
    const body = (await req.json()) as { horizon?: number };
    const h = Number(body?.horizon);
    if (Number.isInteger(h) && h >= 1 && h <= 38) horizon = h;
  } catch {
    // keep the default
  }

  // Credits (migration 0021): an on-demand run costs CREDIT_COST.optimize (Own-key pass holders run free),
  // charged before the run is started and given back if it can't start. Automatic re-plans (sync, sign-in,
  // imports) stay free.
  const state = await creditsState(supabase);
  if (!state) return Response.json({ error: "Couldn't check your credits just now. Please try again." }, { status: 503 });
  const cost = CREDIT_COST.optimize;
  const free = state.owner || state.own_key;
  if (!free) {
    // PT-12 (migration 0037): one paid run at a time. Claim the slot with a compare-and-set on optimize_paid_at,
    // so two quick clicks can't both pass; a pending run is one started < PENDING_MS ago whose result hasn't landed.
    const db = adminClient();
    await db.from("billing").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
    const { data: b } = await db.from("billing").select("optimize_paid_at").eq("user_id", user.id).maybeSingle();
    const last = b?.optimize_paid_at as string | null | undefined;
    if (last && Date.now() - Date.parse(last) < PENDING_MS) {
      const { data: run } = await db.from("optimizer_runs").select("id").eq("user_id", user.id)
        .gt("created_at", last).limit(1);
      if (!run?.length) return busy();
    }
    const now = new Date().toISOString();
    const claim = db.from("billing").update({ optimize_paid_at: now }).eq("user_id", user.id);
    const { data: won } = await (last ? claim.eq("optimize_paid_at", last) : claim.is("optimize_paid_at", null)).select("user_id");
    if (!won?.length) return busy();
    const c = await chargeFirst(supabase, cost);
    if (c instanceof Response) {
      await db.from("billing").update({ optimize_paid_at: last ?? null }).eq("user_id", user.id); // free the slot
      return c;
    }
  }

  const r = await triggerReoptimize({ horizon, userId: user.id });
  if (!r.ok) {
    if (!free) {
      await refundCredits(user.id, cost);
      await adminClient().from("billing").update({ optimize_paid_at: null }).eq("user_id", user.id); // free the slot
    }
    const msg =
      r.error === "no-token"
        ? "GITHUB_DISPATCH_TOKEN isn't set on the server."
        : r.status === 401
          ? "GitHub rejected the token (401 Bad credentials) — it's wrong or truncated. Regenerate a fine-grained token and paste the full value."
          : r.status === 403
            ? "GitHub returned 403 — the token needs 'Actions: Read and write' permission on the repo (and, for fine-grained tokens, approval for it)."
            : r.status === 404
              ? "GitHub returned 404 — the token can't see the repo or the workflow (check repository access)."
              : r.status === 422
                ? "GitHub rejected the workflow inputs (422)."
                : `Couldn't start the optimization (GitHub ${r.status ?? "network error"}).`;
    return Response.json({ error: msg, status: r.status }, { status: 502 });
  }
  return Response.json({ started: true, horizon });
}
