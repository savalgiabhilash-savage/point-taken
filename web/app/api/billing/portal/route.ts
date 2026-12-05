import { createServerSupabase } from "@/lib/supabase/server";
import { dodo } from "@/lib/payments";

export const runtime = "nodejs";

// POST /api/billing/portal → {url}: a Dodo customer-portal link (manage card, cancel Pro, invoices) for the
// signed-in user's own Dodo customer id (read through RLS, so users can only open their own).
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Log in first." }, { status: 401 });
  const { data } = await sb.from("billing").select("pay_customer_id").eq("user_id", auth.user.id).maybeSingle();
  if (!data?.pay_customer_id) return Response.json({ error: "No subscription found." }, { status: 404 });

  const back = encodeURIComponent(`${new URL(req.url).origin}/settings#plan`);
  const r = await dodo<{ link?: string }>(`/customers/${data.pay_customer_id}/customer-portal/session?return_url=${back}`, { method: "POST" });
  if (!r.ok || !r.json?.link) return Response.json({ error: "Couldn't open the subscription portal." }, { status: 502 });
  return Response.json({ url: r.json.link });
}
