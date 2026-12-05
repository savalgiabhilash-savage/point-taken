import { createServerSupabase } from "@/lib/supabase/server";
import { isOwnerEmail } from "@/lib/owner";
import { LS, paymentsMode } from "@/lib/payments";
import type { Product } from "@/lib/pricing";

export const runtime = "nodejs";

// POST /api/billing/checkout {product} → {url}: a Lemon Squeezy checkout for the signed-in user. The user id
// rides along as custom data, so the webhook knows whose plan or credits to update.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const user = auth.user;
  if (!user) return Response.json({ error: "Log in first." }, { status: 401 });

  const mode = paymentsMode();
  if (mode === "off" || (mode === "test" && !isOwnerEmail(user.email))) {
    return Response.json({ error: "Payments aren't open yet." }, { status: 403 });
  }

  let product: Product;
  try {
    product = ((await req.json()) as { product?: Product }).product as Product;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const variant = ["pro", "topup", "season"].includes(product) ? LS.variant(product) : "";
  if (!variant || !LS.apiKey() || !LS.storeId()) {
    return Response.json({ error: "Checkout isn't configured on the server." }, { status: 503 });
  }

  const origin = new URL(req.url).origin;
  const res = await fetch("https://api.lemonsqueezy.com/v1/checkouts", {
    method: "POST",
    headers: {
      Accept: "application/vnd.api+json",
      "Content-Type": "application/vnd.api+json",
      Authorization: `Bearer ${LS.apiKey()}`,
    },
    body: JSON.stringify({
      data: {
        type: "checkouts",
        attributes: {
          checkout_data: { email: user.email ?? undefined, custom: { user_id: user.id } },
          product_options: { redirect_url: `${origin}/settings?paid=1#plan` },
          test_mode: mode === "test",
        },
        relationships: {
          store: { data: { type: "stores", id: LS.storeId() } },
          variant: { data: { type: "variants", id: variant } },
        },
      },
    }),
  });
  const json = (await res.json().catch(() => null)) as { data?: { attributes?: { url?: string } }; errors?: { detail?: string }[] } | null;
  const url = json?.data?.attributes?.url;
  if (!res.ok || !url) {
    return Response.json({ error: `Couldn't start checkout (${json?.errors?.[0]?.detail ?? res.status}).` }, { status: 502 });
  }
  return Response.json({ url });
}
