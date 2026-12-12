import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { PricingCards } from "@/components/pricing-cards";
import { CREDIT_USES } from "@/lib/pricing";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/pricing", "Pricing", "Point Taken is free to plan your FPL team. Credits are only for AI features: 20 free a month, Pro $3.99 a month, or use your own Claude API key.");

// Public pricing page (the payment provider requires one). Plans and prices come from lib/pricing.ts.
export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Pricing">
        <ul>
          <li>• The model, projections and plans are free</li>
          <li>• Credits pay only for what costs us money to run (AI and on-demand optimizer runs)</li>
        </ul>
      </PageHeader>

      <div className="mt-6">
        <PricingCards />
      </div>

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
