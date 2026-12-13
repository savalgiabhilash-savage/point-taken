// Plans, prices and what a credit buys. Shared by the Pricing page, Settings and the server routes; the
// credit amounts must match supabase/migrations/0021_billing.sql (allowances 20 / 200, top-up 300).
// Prices are in US dollars (set on each Dodo Payments product; Indian buyers can pay by UPI or card).

export const CREDIT_COST = { assistant: 1, team_upload: 2, optimize: 1 } as const;

export const FREE_CREDITS = 20; // a month
export const PRO_CREDITS = 200; // a month
export const TOPUP_CREDITS = 300; // never expire

export type Product = "pro" | "topup" | "season";

export const PRODUCTS: Record<Product, { name: string; price: string; per: string; desc: string }> = {
  pro: { name: "Pro", price: "$3.99", per: "a month", desc: `${PRO_CREDITS} credits every month; cancel any time` },
  topup: { name: "Credit top-up", price: "$3.99", per: "once", desc: `${TOPUP_CREDITS} credits that never expire` },
  season: { name: "Own key", price: "$9.99", per: "a season", desc: "Use your own Claude API key: no credits needed, until 31 July" },
};

// The same products in the App Store and Google Play (in-app purchases in the iOS / Android apps, through
// RevenueCat). Create them with exactly these ids: Pro = auto-renewing monthly subscription (Google Play: a
// subscription with a "monthly" base plan), top-up = consumable, Own key = non-consumable / non-renewing.
export const STORE_PRODUCTS: Record<Product, string> = { pro: "pt_pro_monthly", topup: "pt_topup_300", season: "pt_season_pass" };
/** Which product a store product id is (Google Play subscriptions arrive as "<id>:<base plan>"). */
export const productForStore = (id: unknown): Product | null =>
  (Object.keys(STORE_PRODUCTS) as Product[]).find((p) => STORE_PRODUCTS[p] === String(id ?? "").split(":")[0]) ?? null;

// What we keep from one Pro month after Dodo's fee (4% + $0.40, +1.5% international card, +0.5% subscription;
// worst case 6% + $0.40), before AI costs.
export const PRO_NET_USD = 3.99 * 0.94 - 0.4;

export const CREDIT_USES = [
  { what: "Ask AI question", credits: CREDIT_COST.assistant },
  { what: "Screenshot team import", credits: CREDIT_COST.team_upload },
  { what: "Optimize my squad (on demand)", credits: CREDIT_COST.optimize },
];

/** End of the FPL season a pass bought now covers: 31 July (UTC), this year or next. */
export function seasonEnd(now = new Date()): Date {
  const y = now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear(); // Aug onwards → next July
  return new Date(Date.UTC(y, 6, 31, 23, 59, 59));
}
