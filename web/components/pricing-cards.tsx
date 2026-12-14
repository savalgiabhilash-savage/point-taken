"use client";

import { BuyButton, useBilling } from "@/components/plan-credits";
import { FREE_FEATURES, PRO_FEATURES, PRODUCTS, TRIAL_DAYS } from "@/lib/pricing";

// The Pricing page's plan cards, with live buy buttons (one billing-state fetch for all of them).
const cta = "press mt-4 block w-full rounded-md bg-grad glow px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wide disabled:opacity-40";

export function PricingCards() {
  const { info } = useBilling();
  const plan = info?.state?.plan;
  const st = info?.state;
  const proActive = plan === "pro";
  const cards = [
    { key: "free", name: "Free", price: "$0", per: "", lines: FREE_FEATURES },
    { key: "pro", name: PRODUCTS.pro.name, price: PRODUCTS.pro.price, per: PRODUCTS.pro.per, lines: [...PRO_FEATURES, "Cancel any time"] },
    { key: "pro_season", name: PRODUCTS.pro_season.name, price: PRODUCTS.pro_season.price, per: PRODUCTS.pro_season.per, lines: ["Everything in Pro", "One payment, nothing renews", "Cheaper than 6 months of Pro"] },
  ] as const;
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm md:col-span-3">
        {st?.trial && st.trial_until
          ? <>Your free Pro trial runs until <b>{new Date(st.trial_until).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</b>.</>
          : <>New here? Connect your FPL team and every Pro feature is free for {TRIAL_DAYS} days (at least until the next deadline). No card needed.</>}
      </div>
      {cards.map((c) => (
        <div key={c.key} className={`rounded-2xl border bg-card p-5 ${c.key === "pro" ? "border-brand/60" : "border-border"}`}>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{c.name}</div>
          <div className="mt-1 font-display text-3xl">
            {c.price} <span className="text-sm font-normal text-muted-foreground">{c.per}</span>
          </div>
          <ul className="mt-3 space-y-1 text-sm">
            {c.lines.map((l) => <li key={l}>• {l}</li>)}
          </ul>
          {c.key === "free" ? null : proActive && (c.key === "pro" ? st?.pro_status !== "season" : st?.pro_status === "season") ? (
            <div className="mt-4 text-center text-xs font-semibold text-emerald-300">Your plan</div>
          ) : proActive ? null : (
            <div className="mt-4 text-center">
              <BuyButton product={c.key} info={info} label={c.key === "pro" ? "Go Pro" : "Get the season pass"} className={cta} />
            </div>
          )}
        </div>
      ))}
      <div className="rounded-2xl border border-border bg-card p-5 md:col-span-3 md:flex md:items-center md:justify-between">
        <div>
          <div className="text-sm font-semibold">{PRODUCTS.season.name} pass: {PRODUCTS.season.price}</div>
          <div className="text-sm text-muted-foreground">Ask AI, imports and Optimize my squad on your own Claude API key, no credits; until 31 July. Doesn&apos;t include Pro features.</div>
        </div>
        <div className="mt-3 md:mt-0 md:w-48">
          {plan === "own_key" ? <div className="text-center text-xs font-semibold text-emerald-300">Active</div> : <BuyButton product="season" info={info} label="Get the pass" className={cta} />}
        </div>
      </div>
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
