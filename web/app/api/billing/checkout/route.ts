import { createServerSupabase } from "@/lib/supabase/server";
import { isOwnerEmail } from "@/lib/owner";
import { DODO, dodo, paymentsMode } from "@/lib/payments";
import type { Product } from "@/lib/pricing";

export const runtime = "nodejs";

// POST /api/billing/checkout {product} → {url}: a Dodo Payments checkout session for the signed-in user. The
// user id rides along as metadata, which Dodo copies onto the payment and subscription it creates, so the
// webhook knows whose plan or credits to update.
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
  const productId = ["pro", "pro_season", "topup", "season"].includes(product) ? DODO.product(product) : "";
  if (!productId || !DODO.apiKey()) return Response.json({ error: "Checkout isn't configured on the server." }, { status: 503 });

  const origin = new URL(req.url).origin;
  const r = await dodo<{ checkout_url?: string | null; message?: string }>("/checkouts", {
    method: "POST",
    body: {
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: user.email ? { email: user.email } : undefined,
      metadata: { user_id: user.id },
      return_url: `${origin}/settings?paid=1#plan`,
    },
  });
  const url = r.json?.checkout_url;
  if (!r.ok || !url) return Response.json({ error: `Couldn't start checkout (${r.json?.message ?? r.status}).` }, { status: 502 });
  return Response.json({ url });
}
