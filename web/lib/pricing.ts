// Plans, prices and what a credit buys. Shared by the Pricing page, Settings and the server routes; the
// credit amounts must match supabase/migrations/0021_billing.sql (allowances 20 / 80 since 0040, top-up 300).
// Prices are in US dollars (set on each Dodo Payments product; Indian buyers can pay by UPI or card).

export const CREDIT_COST = { assistant: 1, team_upload: 2, optimize: 1 } as const;

export const FREE_CREDITS = 20; // a month
export const PRO_CREDITS = 80; // a month (200 until 2026-12-17, migration 0040)
export const TOPUP_CREDITS = 300; // never expire

export type Product = "pro" | "pro_season" | "topup" | "season";

// The paywall (migration 0030). Free = research + "best for this week" (free transfers only); Pro = the decisions.
// Every new account gets TRIAL_DAYS of Pro features when it connects a team (at least to the next deadline).
export const TRIAL_DAYS = 7;
export const PRO_FEATURES = [
  "Full transfer plan up to 8+ gameweeks, with the why and risks of every move",
  "Chip timing: when to play Wildcard, Free Hit, Bench Boost and Triple Captain",
  "Planner: try your own moves week by week",
  "Lock / ban players and pick your play style",
  "Model Lab: build your own model, compare it with ours and plan with it",
  "Rivals deep-dive: threats, your edges and your chance to win the league",
  "Alerts when your plan changes after team news",
  `${PRO_CREDITS} AI credits every month`,
];
export const FREE_FEATURES = [
  "Every projection, fixture, form and comparison page",
  "Best for this week: your best free transfer and captain",
  "Best XI, gameweek preview, line-ups, set pieces",
  "Mini-league table and captains",
  "Deadline reminders and injury alerts",
  `${20} AI credits a month`,
];
// Season replay 2023/24-2025/26 (optimizer_backtest): average points a season following each.
export const REPLAY = { free: 2238, pro: 2592 } as const;

export const PRODUCTS: Record<Product, { name: string; price: string; per: string; desc: string }> = {
  pro: { name: "Pro", price: "$3.99", per: "a month", desc: `Every Pro feature and ${PRO_CREDITS} credits every month; cancel any time` },
  pro_season: { name: "Pro season pass", price: "$19.99", per: "to 31 July", desc: "Pro until 31 July: pay once, nothing renews" },
  topup: { name: "Credit top-up", price: "$3.99", per: "once", desc: `${TOPUP_CREDITS} credits that never expire` },
  season: { name: "Own key", price: "$9.99", per: "a season", desc: "Use your own Claude API key: no credits needed, until 31 July" },
};

// The same products in the App Store and Google Play (in-app purchases in the iOS / Android apps, through
// RevenueCat). Create them with exactly these ids: Pro = auto-renewing monthly subscription (Google Play: a
// subscription with a "monthly" base plan), top-up = consumable, Pro season pass and Own key = non-consumable /
// non-renewing.
export const STORE_PRODUCTS: Record<Product, string> = { pro: "pt_pro_monthly", pro_season: "pt_pro_season", topup: "pt_topup_300", season: "pt_season_pass" };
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
