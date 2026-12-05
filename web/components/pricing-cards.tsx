"use client";

import { BuyButton, useBilling } from "@/components/plan-credits";
import { FREE_CREDITS, PRO_CREDITS, PRODUCTS } from "@/lib/pricing";

// The Pricing page's plan cards, with live buy buttons (one billing-state fetch for all of them).
const cta = "press mt-4 block w-full rounded-md bg-grad glow px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wide disabled:opacity-40";

export function PricingCards() {
  const { info } = useBilling();
  const plan = info?.state?.plan;
  const cards = [
    { key: "free", name: "Free", price: "$0", per: "", lines: ["Every projection, fixture and chart", "Transfer plans refreshed every 2 hours", "Planner, chips, Best XI, live rank", `${FREE_CREDITS} credits a month`] },
    { key: "pro", name: PRODUCTS.pro.name, price: PRODUCTS.pro.price, per: PRODUCTS.pro.per, lines: ["Everything in Free", `${PRO_CREDITS} credits every month`, "Top up any time; top-ups never expire", "Cancel any time"] },
    { key: "season", name: PRODUCTS.season.name, price: PRODUCTS.season.price, per: PRODUCTS.season.per, lines: ["Everything in Free", "Ask AI and imports on your own Claude API key: no credits", "Optimize my squad without credits", "Valid until 31 July"] },
  ] as const;
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {cards.map((c) => (
        <div key={c.key} className={`rounded-2xl border bg-card p-5 ${c.key === "pro" ? "border-brand/60" : "border-border"}`}>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{c.name}</div>
          <div className="mt-1 font-display text-3xl">
            {c.price} <span className="text-sm font-normal text-muted-foreground">{c.per}</span>
          </div>
          <ul className="mt-3 space-y-1 text-sm">
            {c.lines.map((l) => <li key={l}>• {l}</li>)}
          </ul>
          {c.key === "free" ? null : (plan === "pro" && c.key === "pro") || (plan === "own_key" && c.key === "season") ? (
            <div className="mt-4 text-center text-xs font-semibold text-emerald-300">Your plan</div>
          ) : (
            <div className="mt-4 text-center">
              <BuyButton product={c.key} info={info} label={c.key === "pro" ? "Go Pro" : "Get the pass"} className={cta} />
            </div>
          )}
        </div>
      ))}
      <div className="rounded-2xl border border-border bg-card p-5 md:col-span-3 md:flex md:items-center md:justify-between">
        <div>
          <div className="text-sm font-semibold">{PRODUCTS.topup.name}: {PRODUCTS.topup.price}</div>
          <div className="text-sm text-muted-foreground">{PRODUCTS.topup.desc}; for any plan</div>
        </div>
        <div className="mt-3 md:mt-0 md:w-48">
          <BuyButton product="topup" info={info} label="Buy credits" className={cta} />
        </div>
      </div>
    </div>
  );
}
