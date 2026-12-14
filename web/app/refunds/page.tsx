import { LegalPage, CONTACT } from "@/lib/legal";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/refunds", "Refunds", "Point Taken's refund policy for Pro subscriptions, the Pro season pass, credit top-ups and the Own-key pass.");

export default function RefundsPage() {
  return (
    <LegalPage title="Refund policy">
      <ul>
        <li><b>Pro (monthly)</b>: cancel any time in Settings → Plan &amp; credits → Manage subscription; you keep Pro until the end of the month you paid for. If you were charged by mistake, or the service didn&apos;t work for you, ask within 14 days of the charge for a full refund.</li>
        <li><b>Pro season pass</b>: one payment, no renewal. Ask within 14 days of the charge for a full refund; Pro ends when the refund is made.</li>
        <li><b>Credit top-ups</b>: refundable within 14 days if you haven&apos;t used them.</li>
        <li><b>Own-key pass</b>: refundable within 14 days of purchase.</li>
        <li>To ask for a refund, email {CONTACT} with the email address you bought with. Refunds go back to the original payment method through Dodo Payments.</li>
      </ul>
    </LegalPage>
  );
}
