import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PricingCards } from "@/components/pricing-cards";
import { CREDIT_USES, REPLAY, TRIAL_DAYS } from "@/lib/pricing";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/pricing", "Pricing", "Point Taken's research and this week's best move are free. Pro ($3.99 a month or $19.99 for the season) adds the full multi-week transfer plan, chip timing, Planner and rivals deep-dive, with a 7-day free trial.");

// Public pricing page (the payment provider requires one). Plans and prices come from lib/pricing.ts.
export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Pricing">
        <ul>
          <li>• Free: every projection and research page, plus this week&apos;s best move and captain for your team</li>
          <li>• Pro: the decisions. Your full transfer plan, chip timing, Planner, lock / ban, rivals deep-dive and plan alerts</li>
          <li>• {TRIAL_DAYS}-day free trial of Pro when you connect your team; no card needed</li>
          <li>• Credits pay only for what costs us money to run (AI and on-demand optimizer runs)</li>
        </ul>
      </PageHeader>

      <div className="mt-6">
        <PricingCards />
      </div>

      <section className="mt-6 rounded-2xl border border-border bg-card p-5">
        <h2 className="font-display text-lg">Why Pro: planning ahead scores more</h2>
        <ul className="mt-2 space-y-1 text-sm">
          <li>• We replayed the last three seasons with our own optimizer, scoring real FPL points each week</li>
          <li>• Following only &quot;best for this week&quot; (free transfers, no hits): <b>{REPLAY.free.toLocaleString()}</b> points a season on average</li>
          <li>• Following Pro&apos;s full plan with chip timing: <b>{REPLAY.pro.toLocaleString()}</b>, about <b>{REPLAY.pro - REPLAY.free}</b> more a season</li>
          <li className="text-muted-foreground">• Past seasons, our model against itself; your results will vary week to week. See <Link href="/accuracy" className="underline">Accuracy</Link> for how the projections do live</li>
        </ul>
      </section>

      <section className="mt-6 rounded-2xl border border-border bg-card p-5">
        <h2 className="font-display text-lg">What a credit buys</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {CREDIT_USES.map((u) => (
            <li key={u.what}>• {u.what}: <b>{u.credits}</b> credit{u.credits > 1 ? "s" : ""}</li>
          ))}
          <li className="text-muted-foreground">• Monthly credits reset on the 1st (UTC); unused ones don&apos;t roll over</li>
        </ul>
      </section>

      <p className="mt-6 text-xs text-muted-foreground">
        Prices in US dollars; checkout adds any sales tax, and buyers in India can pay by UPI or card. Payments are
        handled by Dodo Payments, our merchant of record. See the <Link href="/terms" className="underline">Terms</Link>,{" "}
        <Link href="/privacy" className="underline">Privacy policy</Link> and{" "}
        <Link href="/refunds" className="underline">Refund policy</Link>.
      </p>
    </main>
  );
}
