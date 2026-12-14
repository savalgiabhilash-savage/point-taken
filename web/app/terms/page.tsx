import { LegalPage, CONTACT } from "@/lib/legal";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/terms", "Terms", "Terms of use for Point Taken, an independent Fantasy Premier League assistant.");

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service">
      <p>Point Taken (pointtakenfpl.com) is an independent Fantasy Premier League planning tool. By using it you agree to these terms.</p>
      <h2>What it is</h2>
      <ul>
        <li>Projections, plans and AI answers are estimates to help your own decisions; they are not guarantees of points, rank or prizes.</li>
        <li>Point Taken is not affiliated with or endorsed by the Premier League or Fantasy Premier League. It reads public FPL data.</li>
      </ul>
      <h2>Accounts</h2>
      <ul>
        <li>You need an account for personal features; keep your sign-in secure. One person per account.</li>
        <li>Don&apos;t misuse the service: no automated scraping, reselling, or attempts to bypass credits or access other users&apos; data.</li>
      </ul>
      <h2>Plans, credits and payment</h2>
      <ul>
        <li>Free accounts get the research pages, this week&apos;s best move and a monthly credit allowance. Pro adds the multi-week plan, chip timing and the other Pro features listed on the Pricing page.</li>
        <li>Free trial: the first time an FPL team is connected, the account gets Pro features free for 7 days (at least until the next deadline), once per FPL team. No payment details are taken and nothing is charged when it ends; the account simply returns to Free. Trial accounts keep the free credit allowance.</li>
        <li>Pro is a monthly subscription that renews until you cancel; cancelling keeps Pro until the end of the paid month. The Pro season pass is one payment for Pro until 31 July of the season it was bought in and does not renew.</li>
        <li>Top-up credits never expire while the service runs. The Own-key pass lasts until 31 July of the season it was bought in; with it, AI features use your own Anthropic API key and Anthropic bills you for that use.</li>
        <li>Payments are processed by Dodo Payments, our merchant of record, which also handles sales tax and invoices.</li>
        <li>We may change prices with notice; changes don&apos;t affect a period you have already paid for.</li>
      </ul>
      <h2>Availability</h2>
      <ul>
        <li>We aim to keep the service running but can&apos;t promise it is uninterrupted or error-free, including around FPL deadlines or when FPL&apos;s own data is unavailable.</li>
        <li>To the extent the law allows, our liability is limited to the amount you paid us in the last 12 months.</li>
      </ul>
      <h2>Ending</h2>
      <ul>
        <li>You can delete your account any time by emailing {CONTACT}. We may suspend accounts that break these terms.</li>
      </ul>
    </LegalPage>
  );
}
