import { LegalPage, CONTACT } from "@/lib/legal";

import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta("/privacy", "Privacy", "How Point Taken handles your data: what is stored, why, and how to delete it.");

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <h2>What we store</h2>
      <ul>
        <li>Your email address and sign-in details (Supabase Auth; Google or Apple sign-in if you use it).</li>
        <li>Your FPL entry ID and the team data synced from FPL, saved plans, preferences and notification subscriptions (in the iPhone and Android apps, a push token for your phone).</li>
        <li>Usage of paid features (which feature, tokens used, estimated cost) and your plan and credit balance.</li>
        <li>When you&apos;re signed in, which app pages you open each day and how often (for example &quot;Transfers, 3 times&quot;), so we can see which pages help. Player pages are counted as one page, not by player.</li>
        <li>Anonymous visit counts on the home page (a visit, or a press of Start free / Sign in, with the referring site). No cookie is set and no personal data is kept: each visitor is a one-way code that changes every day.</li>
        <li>If you save your own Claude API key: stored encrypted, used only for your requests, never shown back in full.</li>
      </ul>
      <h2>Who processes it</h2>
      <ul>
        <li>Supabase (database and sign-in), Vercel (hosting), Anthropic (AI answers and screenshot reading: your question or image and the relevant data are sent to Claude), Dodo Payments (website payments: we never see your card details), Apple App Store, Google Play and RevenueCat (in-app purchases in the apps: we receive only what was bought and when), Expo (delivering app notifications), Resend (sending sign-up emails to your address), Google and Apple (sign-in, if used).</li>
      </ul>
      <h2>How it&apos;s protected</h2>
      <ul>
        <li>Encrypted in transit (HTTPS everywhere) and at rest (the database is encrypted on disk by our host, Supabase).</li>
        <li>Private to your account: row-level security means each account can read only its own team, plans, planner, locks and settings. Other users can&apos;t see them.</li>
        <li>Your own Claude API key, if you save one, is encrypted again with AES-256-GCM before it&apos;s stored.</li>
        <li>We never ask for your FPL password. Note that FPL itself makes every team&apos;s picks public once each deadline passes.</li>
      </ul>
      <h2>What we don&apos;t do</h2>
      <ul>
        <li>No ads, no selling or sharing your data for marketing, no tracking cookies beyond what sign-in needs.</li>
      </ul>
      <h2>Your rights</h2>
      <ul>
        <li>Delete your account and all its data yourself in Settings → Delete account (website and apps). Ask for a copy of your data or a correction: email {CONTACT}. Removing your API key in Settings deletes it immediately.</li>
      </ul>
    </LegalPage>
  );
}
