import crypto from "node:crypto";
import { triggerReoptimize } from "@/lib/reoptimize";
import { adminClient } from "@/lib/billing";
import { TOPUP_CREDITS, productForStore, seasonEnd } from "@/lib/pricing";

export const runtime = "nodejs";

// In-app purchases from the iOS / Android apps, through RevenueCat (dashboard → Integrations → Webhooks, URL
// https://pointtakenfpl.com/api/billing/revenuecat, Authorization header = REVENUECAT_WEBHOOK_AUTH). The app
// logs in to RevenueCat with the Supabase user id, so app_user_id is our user. Updates the same `billing` row as
// the Dodo webhook: Pro until the store's expiry, top-ups +300, Own-key pass to 31 July; refunds undo.
// Sandbox purchases (TestFlight, Play test tracks, App Review) count too: only invited testers and reviewers get
// sandbox, and review needs purchases to work.

type Event = {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  expiration_at_ms?: number | null;
  store?: string;
  environment?: string;
  cancel_reason?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v: string | undefined) => [...(v ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();

function authorised(req: Request): boolean {
  const want = Buffer.from(clean(process.env.REVENUECAT_WEBHOOK_AUTH));
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  return want.length > 0 && got.length === want.length && crypto.timingSafeEqual(got, want);
}

export async function POST(req: Request) {
  if (!clean(process.env.REVENUECAT_WEBHOOK_AUTH)) return new Response("not configured", { status: 503 });
  if (!authorised(req)) return new Response("unauthorised", { status: 401 });

  const e = ((await req.json()) as { event?: Event }).event ?? {};
  const type = e.type ?? "";
  if (type === "TEST") return new Response("ok", { status: 200 });
  const userId = [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])].find((id) => id && UUID.test(id));
  const product = productForStore(e.product_id);
  if (!e.id || !userId || !product) return new Response("ignored", { status: 200 });

  const db = adminClient();
  const { error: dup } = await db.from("pay_events").insert({ id: `rc:${e.id}`, event: `revenuecat.${type}` });
  // Only a primary-key conflict means "already handled"; any other error must be retried.
  if (dup) return dup.code === "23505" ? new Response("duplicate", { status: 200 }) : new Response("db error", { status: 500 });
  const fail = async (msg: string) => {
    await db.from("pay_events").delete().eq("id", `rc:${e.id}`); // let RevenueCat's retry try again
    return new Response(msg, { status: 500 });
  };

  const now = new Date().toISOString();
  const expiry = e.expiration_at_ms ? new Date(e.expiration_at_ms).toISOString() : now;
  const refunded = type === "CANCELLATION" && e.cancel_reason === "CUSTOMER_SUPPORT"; // a store refund
  const row: Record<string, unknown> = { updated_at: now };

  if (product === "pro") {
    row.pay_source = e.store === "PLAY_STORE" ? "play_store" : "app_store";
    if (["INITIAL_PURCHASE", "RENEWAL", "PRODUCT_CHANGE", "UNCANCELLATION", "SUBSCRIPTION_EXTENDED", "TEMPORARY_ENTITLEMENT_GRANT"].includes(type)) {
      row.pro_until = expiry;
      row.pro_status = "active";
    } else if (type === "CANCELLATION") {
      // Turned off auto-renew: Pro runs to the end of the paid month. A refund ends it now.
      row.pro_until = refunded ? now : expiry;
      row.pro_status = "cancelled";
    } else if (type === "BILLING_ISSUE") {
      row.pro_status = "past_due"; // the store retries the card; Pro stays until expiry (grace period)
    } else if (type === "EXPIRATION") {
      row.pro_until = now;
      row.pro_status = "expired";
    } else {
      return new Response("ignored", { status: 200 });
    }
  } else if (type === "NON_RENEWING_PURCHASE" || refunded) {
    if (product === "topup") {
      const { error } = await db.rpc("add_topup", { uid: userId, delta: refunded ? -TOPUP_CREDITS : TOPUP_CREDITS });
      if (error) return fail(`db error: ${error.message}`);
    } else if (product === "pro_season") {
      row.pro_until = refunded ? now : seasonEnd().toISOString();
      row.pro_status = refunded ? "refunded" : "season";
      row.pay_source = e.store === "PLAY_STORE" ? "play_store" : "app_store";
    } else {
      row.own_key_until = refunded ? now : seasonEnd().toISOString();
    }
  } else {
    return new Response("ignored", { status: 200 });
  }

  const { error } = await db.from("billing").upsert({ user_id: userId, ...row }, { onConflict: "user_id" });
  if (error) return fail(`db error: ${error.message}`);
  if ("pro_until" in row) await triggerReoptimize({ userId }); // full plan now (or back to "best for this week")
  return new Response("ok", { status: 200 });
}
