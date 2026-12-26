import crypto from "node:crypto";
import { adminClient } from "@/lib/billing";
import { DODO, dodo, productFor } from "@/lib/payments";
import { TOPUP_CREDITS, seasonEnd } from "@/lib/pricing";
import { triggerReoptimize } from "@/lib/reoptimize";

export const runtime = "nodejs";

// Dodo Payments webhook (Dodo dashboard → Developer → Webhooks, URL https://<site>/api/billing/webhook; events:
// payment.succeeded, refund.succeeded and the subscription.* events). Standard Webhooks signing: HMAC-SHA256 over
// "<webhook-id>.<webhook-timestamp>.<raw body>" with the base64 secret after "whsec_", sent as "v1,<base64>"
// entries in webhook-signature. Retries are de-duplicated by webhook-id (pay_events). Then `billing` is updated
// with the service role: Pro until the next billing date, Pro season pass and Own-key pass until 31 July, top-ups
// +300, refunds undo. Subscription events older than the last one applied are ignored (PT-10, migration 0036): a
// retry keeps the event's own body "timestamp", so an old "active" can't undo a later "cancelled".

type Data = {
  payload_type?: string;
  metadata?: Record<string, unknown>;
  customer?: { customer_id?: string };
  // subscription
  subscription_id?: string | null;
  status?: string;
  product_id?: string;
  next_billing_date?: string | null;
  // payment
  payment_id?: string;
  product_cart?: { product_id: string }[] | null;
};

function verified(req: Request, raw: string): boolean {
  const secret = DODO.webhookSecret();
  const id = req.headers.get("webhook-id") ?? "";
  const ts = req.headers.get("webhook-timestamp") ?? "";
  const sigs = (req.headers.get("webhook-signature") ?? "").split(" ");
  if (!secret || !id || !ts) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // replay window: 5 minutes
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = Buffer.from(crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64"));
  return sigs.some((s) => {
    const got = Buffer.from(s.split(",")[1] ?? "");
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!DODO.webhookSecret()) return new Response("not configured", { status: 503 });
  if (!verified(req, raw)) return new Response("bad signature", { status: 401 });

  const body = JSON.parse(raw) as { type?: string; timestamp?: string; data?: Data };
  const type = body.type ?? "";
  const d = body.data ?? {};
  const db = adminClient();

  const eventId = req.headers.get("webhook-id")!;
  const { error: dup } = await db.from("pay_events").insert({ id: eventId, event: type });
  // Only a primary-key conflict means "already handled"; any other error (timeout, schema) must be retried.
  if (dup) return dup.code === "23505" ? new Response("duplicate", { status: 200 }) : new Response("db error", { status: 500 });
  const fail = async (msg: string) => {
    await db.from("pay_events").delete().eq("id", eventId); // let Dodo's retry try again
    return new Response(msg, { status: 500 });
  };

  let userId = d.metadata?.user_id ? String(d.metadata.user_id) : null;
  if (!userId && d.subscription_id) {
    const { data } = await db.from("billing").select("user_id").eq("pay_subscription_id", d.subscription_id).maybeSingle();
    userId = data?.user_id ?? null;
  }

  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (type.startsWith("subscription.")) {
    if (productFor(d.product_id) !== "pro" || !userId) return new Response("ignored", { status: 200 });
    // When the event happened (the body's timestamp; the header's is the delivery attempt, newer on each retry).
    const sent = Number(req.headers.get("webhook-timestamp")) * 1000;
    const at = new Date(body.timestamp && !Number.isNaN(Date.parse(body.timestamp)) ? body.timestamp : sent);
    const { data: last } = await db.from("billing").select("sub_event_at, pro_until, pro_status").eq("user_id", userId).maybeSingle();
    if (last?.sub_event_at && new Date(last.sub_event_at) > at) return new Response("stale", { status: 200 });
    row.sub_event_at = at.toISOString();
    // Active / renewed / past_due (card being retried) keep Pro to the next billing date; on_hold, paused,
    // cancelled, failed and expired end it now. (A cancel "at next billing date" stays active until then.)
    const keep = ["active", "past_due"].includes(d.status ?? "");
    const subUntil = keep && d.next_billing_date ? d.next_billing_date : new Date().toISOString();
    // A paid Pro season pass (or a redeemed code) runs on its own end date: a monthly plan's event never cuts it short.
    const pass = (last?.pro_status === "season" || last?.pro_status === "code") && last.pro_until && new Date(last.pro_until) > new Date(subUntil);
    row.pro_until = pass ? last.pro_until : subUntil;
    row.pro_status = pass ? last.pro_status : d.status ?? null;
    row.pay_subscription_id = d.subscription_id ?? null;
    row.pay_customer_id = d.customer?.customer_id ?? null;
    row.pay_source = "dodo";
  } else if (type === "payment.succeeded" || type === "refund.succeeded") {
    // One-time products only (subscription payments are handled by the subscription events). A refund carries
    // no product, so look the payment up.
    let cart = d.product_cart;
    let subId = d.subscription_id;
    if (type === "refund.succeeded" && d.payment_id) {
      const p = await dodo<{ product_cart?: { product_id: string }[] | null; subscription_id?: string | null; metadata?: Record<string, unknown> }>(`/payments/${d.payment_id}`);
      cart = p.json?.product_cart;
      subId = p.json?.subscription_id;
      if (!userId && p.json?.metadata?.user_id) userId = String(p.json.metadata.user_id);
      if (!p.ok) return fail("payment lookup failed");
    }
    if (subId || !userId) return new Response("ignored", { status: 200 });
    const product = productFor(cart?.[0]?.product_id);
    const refunded = type === "refund.succeeded";
    if (product === "topup") {
      // Added in one statement (migration 0024), so a credit spent at the same moment, or a second webhook,
      // can't be overwritten by a stale read.
      const { error: e } = await db.rpc("add_topup", { uid: userId, delta: refunded ? -TOPUP_CREDITS : TOPUP_CREDITS });
      if (e) return fail(`db error: ${e.message}`);
    } else if (product === "season") {
      row.own_key_until = refunded ? new Date().toISOString() : seasonEnd().toISOString();
    } else if (product === "pro_season") {
      // Pro season pass (one payment): Pro until 31 July. A refund ends it now.
      row.pro_until = refunded ? new Date().toISOString() : seasonEnd().toISOString();
      row.pro_status = refunded ? "refunded" : "season";
      row.pay_source = "dodo";
    } else {
      return new Response("ignored", { status: 200 });
    }
    row.pay_customer_id = d.customer?.customer_id ?? undefined;
  } else {
    return new Response("ignored", { status: 200 });
  }

  const { error } = await db.from("billing").upsert({ user_id: userId, ...row }, { onConflict: "user_id" });
  if (error) return fail(`db error: ${error.message}`);
  // Pro changed: re-plan now, so the full plan (or, after it ends, "best for this week") replaces the old one.
  if ("pro_until" in row) await triggerReoptimize({ userId });
  return new Response("ok", { status: 200 });
}
