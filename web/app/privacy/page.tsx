import { LegalPage, CONTACT } from "@/lib/legal";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/privacy", "Privacy", "How Point Taken handles your data: what is stored, why, and how to delete it.");

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <h2>What we store</h2>
      <ul>
        <li>Your email address and sign-in details (Supabase Auth; Google sign-in if you use it).</li>
        <li>Your FPL entry ID and the team data synced from FPL, saved plans, preferences and notification subscriptions.</li>
        <li>Usage of paid features (which feature, tokens used, estimated cost) and your plan and credit balance.</li>
        <li>If you save your own Claude API key: stored encrypted, used only for your requests, never shown back in full.</li>
      </ul>
      <h2>Who processes it</h2>
      <ul>
        <li>Supabase (database and sign-in), Vercel (hosting), Anthropic (AI answers and screenshot reading: your question or image and the relevant data are sent to Claude), Dodo Payments (payments: we never see your card details), Google (sign-in, if used).</li>
      </ul>
      <h2>What we don&apos;t do</h2>
      <ul>
        <li>No ads, no selling or sharing your data for marketing, no tracking cookies beyond what sign-in needs.</li>
      </ul>
      <h2>Your rights</h2>
      <ul>
        <li>Ask for a copy of your data, a correction, or deletion of your account and data: email {CONTACT}. Removing your API key in Settings deletes it immediately.</li>
      </ul>
    </LegalPage>
  );
}
