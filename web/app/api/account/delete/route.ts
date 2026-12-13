import { createServerSupabase } from "@/lib/supabase/server";
import { dodo } from "@/lib/payments";

export const runtime = "nodejs";

// Settings → Delete account (the App Store and Google Play require it in the app). Cancels a website (Dodo)
// subscription first so it can't renew, then delete_my_account() (migration 0029) removes the user and all their
// rows. A subscription bought in the app has to be cancelled in that store; the UI says so before deleting.
export async function POST() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Not signed in." }, { status: 401 });

  const { data: b } = await sb.from("billing").select("pay_subscription_id, pay_source, pro_until").eq("user_id", auth.user.id).maybeSingle();
  if (b?.pay_subscription_id && b.pay_source !== "app_store" && b.pay_source !== "play_store" && b.pro_until && new Date(b.pro_until) > new Date()) {
    const r = await dodo(`/subscriptions/${b.pay_subscription_id}`, { method: "PATCH", body: { status: "cancelled" } });
    if (!r.ok) return Response.json({ error: "Couldn't cancel your Pro subscription, so nothing was deleted. Please try again or contact us." }, { status: 502 });
  }

  const { error } = await sb.rpc("delete_my_account");
  if (error) return Response.json({ error: `Couldn't delete the account: ${error.message}` }, { status: 500 });
  await sb.auth.signOut().catch(() => {});
  return Response.json({ ok: true });
}
