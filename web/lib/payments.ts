// Lemon Squeezy settings (server-only env). PAYMENTS_ENABLED: unset/"off" = no checkout (Pricing shows "coming
// soon"); "test" = only the owner can check out (Lemon Squeezy test mode, for trying the flow on the free
// Vercel plan); "live" = everyone (needs Vercel Pro: the Hobby plan is non-commercial).
import type { Product } from "@/lib/pricing";

const clean = (v: string | undefined) => [...(v ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();

export type PaymentsMode = "off" | "test" | "live";
export const paymentsMode = (): PaymentsMode => {
  const m = clean(process.env.PAYMENTS_ENABLED).toLowerCase();
  return m === "test" || m === "live" ? m : "off";
};

export const LS = {
  apiKey: () => clean(process.env.LEMONSQUEEZY_API_KEY),
  storeId: () => clean(process.env.LEMONSQUEEZY_STORE_ID),
  webhookSecret: () => clean(process.env.LEMONSQUEEZY_WEBHOOK_SECRET),
  variant: (p: Product) =>
    clean({ pro: process.env.LS_VARIANT_PRO, topup: process.env.LS_VARIANT_TOPUP, season: process.env.LS_VARIANT_SEASON }[p]),
};

/** Which product a Lemon Squeezy variant id is. */
export function productForVariant(id: unknown): Product | null {
  const v = String(id ?? "");
  if (!v) return null;
  return (["pro", "topup", "season"] as Product[]).find((p) => LS.variant(p) === v) ?? null;
}
