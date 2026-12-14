// Dodo Payments settings (server-only env). Dodo is the merchant of record: it is the legal seller, handles sales
// tax and invoices, and pays out to an Indian bank account.
// PAYMENTS_ENABLED: unset/"off" = no checkout (Pricing shows "coming soon"); "test" = only the owner can check
// out, against Dodo's test mode (test.dodopayments.com, a dodo_test_ key; fine on the free Vercel plan);
// "live" = everyone, live.dodopayments.com with a dodo_live_ key (needs Vercel Pro: Hobby is non-commercial).
import type { Product } from "@/lib/pricing";

const clean = (v: string | undefined) => [...(v ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();

export type PaymentsMode = "off" | "test" | "live";
export const paymentsMode = (): PaymentsMode => {
  const m = clean(process.env.PAYMENTS_ENABLED).toLowerCase();
  return m === "test" || m === "live" ? m : "off";
};

export const DODO = {
  apiKey: () => clean(process.env.DODO_API_KEY),
  webhookSecret: () => clean(process.env.DODO_WEBHOOK_SECRET),
  base: () => (paymentsMode() === "live" ? "https://live.dodopayments.com" : "https://test.dodopayments.com"),
  product: (p: Product) =>
    clean({ pro: process.env.DODO_PRODUCT_PRO, pro_season: process.env.DODO_PRODUCT_PRO_SEASON, topup: process.env.DODO_PRODUCT_TOPUP,
      season: process.env.DODO_PRODUCT_SEASON }[p]),
};

/** Which of our products a Dodo product id is. */
export function productFor(id: unknown): Product | null {
  const v = String(id ?? "");
  if (!v) return null;
  return (["pro", "pro_season", "topup", "season"] as Product[]).find((p) => DODO.product(p) === v) ?? null;
}

/** Call the Dodo API (JSON in and out). */
export async function dodo<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ ok: boolean; status: number; json: T | null }> {
  const res = await fetch(`${DODO.base()}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${DODO.apiKey()}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => null)) as T | null };
}
