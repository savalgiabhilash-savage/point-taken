import crypto from "node:crypto";
import { adminClient } from "@/lib/billing";
import { LS, paymentsMode, productForVariant } from "@/lib/payments";
import { TOPUP_CREDITS, seasonEnd } from "@/lib/pricing";

export const runtime = "nodejs";

// Lemon Squeezy webhook (set it up in Lemon Squeezy → Settings → Webhooks, URL https://<site>/api/billing/webhook,
// events: order_created, order_refunded, subscription_created, subscription_updated, subscription_cancelled,
// subscription_resumed, subscription_expired, subscription_paused, subscription_unpaused).
// Verifies the X-Signature HMAC over the raw body, de-duplicates retries (ls_events), then updates `billing`
// with the service role: Pro until the subscription's end/renewal date, Own-key pass until 31 July, top-ups +300.

type Payload = {
  meta?: { event_name?: string; test_mode?: boolean; custom_data?: { user_id?: string | number } };
  data?: { id?: string; type?: string; attributes?: Record<string, unknown> };
};

export async function POST(req: Request) {
  const raw = await req.text();
  const secret = LS.webhookSecret();
  if (!secret) return new Response("not configured", { status: 503 });
  const sig = Buffer.from(req.headers.get("x-signature") ?? "", "utf8");
  const digest = Buffer.from(crypto.createHmac("sha256", secret).update(raw).digest("hex"), "utf8");
  if (sig.length !== digest.length || !crypto.timingSafeEqual(sig, digest)) return new Response("bad signature", { status: 401 });

  const body = JSON.parse(raw) as Payload;
  const event = body.meta?.event_name ?? "";
  const a = body.data?.attributes ?? {};
  // Live mode ignores test purchases, so a test checkout can never grant a real plan.
  if (paymentsMode() === "live" && (body.meta?.test_mode || a.test_mode)) return new Response("ignored (test)", { status: 200 });

  const db = adminClient();
  const eventId = `${event}:${body.data?.id}:${String(a.updated_at ?? "")}`;
  const { error: dup } = await db.from("ls_events").insert({ id: eventId, event });
  if (dup) return new Response("duplicate", { status: 200 }); // already handled (primary-key conflict)

  let userId = body.meta?.custom_data?.user_id ? String(body.meta.custom_data.user_id) : null;
  if (!userId && body.data?.type === "subscriptions") {
    const { data } = await db.from("billing").select("user_id").eq("ls_subscription_id", String(body.data.id)).maybeSingle();
    userId = data?.user_id ?? null;
  }
  if (!userId) return new Response("no user", { status: 200 });

  const { data: cur } = await db.from("billing").select("topup_credits").eq("user_id", userId).maybeSingle();
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };

  if (body.data?.type === "subscriptions") {
    if (productForVariant(a.variant_id) !== "pro") return new Response("other subscription", { status: 200 });
    const status = String(a.status ?? "");
    const until = (a.ends_at as string | null) ?? (a.renews_at as string | null);
    // Active, cancelled (runs to the end of the paid period) and past_due (grace while the card is retried)
    // keep Pro until that date; expired/paused end it now.
    row.pro_until = status === "expired" || status === "paused" || !until ? new Date().toISOString() : until;
    row.pro_status = status;
    row.ls_subscription_id = String(body.data.id);
    row.ls_customer_id = String(a.customer_id ?? "");
    row.portal_url = ((a.urls as { customer_portal?: string } | undefined)?.customer_portal) ?? null;
  } else if (body.data?.type === "orders" && (event === "order_created" || event === "order_refunded")) {
    const product = productForVariant((a.first_order_item as { variant_id?: number } | undefined)?.variant_id);
    const refunded = event === "order_refunded";
    if (!refunded && a.status !== "paid") return new Response("unpaid", { status: 200 });
    if (product === "topup") {
      const have = cur?.topup_credits ?? 0;
      row.topup_credits = refunded ? Math.max(0, have - TOPUP_CREDITS) : have + TOPUP_CREDITS;
    } else if (product === "season") {
      row.own_key_until = refunded ? new Date().toISOString() : seasonEnd().toISOString();
    } else {
      return new Response("ignored", { status: 200 }); // the Pro subscription's own order: handled by subscription events
    }
    row.ls_customer_id = String(a.customer_id ?? "");
  } else {
    return new Response("ignored", { status: 200 });
  }

  const { error } = await db.from("billing").upsert(row, { onConflict: "user_id" });
  if (error) {
    await db.from("ls_events").delete().eq("id", eventId); // let Lemon Squeezy's retry try again
    return new Response(`db error: ${error.message}`, { status: 500 });
  }
  return new Response("ok", { status: 200 });
}
