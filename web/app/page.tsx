import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { APP_HOST, MAIN_SITE } from "@/lib/hosts";
import { createServerSupabase } from "@/lib/supabase/server";
import { Landing } from "@/components/landing/landing";
import { loadShowcase } from "@/lib/landing-data";
import { FAQ } from "@/lib/landing-content";
import { OG_IMAGE, SITE } from "@/lib/seo";
import { PRODUCTS } from "@/lib/pricing";

const TITLE = "Point Taken: FPL Transfer Planner, Captain Picks & Chip Strategy";
const DESCRIPTION =
  "Plan your Fantasy Premier League (FPL) team with free projected points (xPts) for every player and gameweek, a multi-week " +
  "transfer planner, captain picks, Wildcard, Free Hit, Bench Boost and Triple Captain timing, your own prediction model and live mini-league ranks.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: MAIN_SITE },
  openGraph: { type: "website", siteName: "Point Taken", url: MAIN_SITE, title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

// Structured data for search engines: the app (with its prices), the site, and the FAQ shown on the page.
const price = (s: string) => s.replace(/[^0-9.]/g, "");
export const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: "Point Taken",
      url: SITE,
      applicationCategory: "SportsApplication",
      operatingSystem: "Web, iOS, Android (installable web app)",
      description: DESCRIPTION,
      offers: [
        { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD" },
        { "@type": "Offer", name: PRODUCTS.pro.name, price: price(PRODUCTS.pro.price), priceCurrency: "USD" },
        { "@type": "Offer", name: PRODUCTS.season.name, price: price(PRODUCTS.season.price), priceCurrency: "USD" },
      ],
      featureList: [
        "Projected points (xPts) for every FPL player and gameweek",
        "Multi-week FPL transfer planner",
        "Build your own FPL prediction model and test it on last season",
        "Captain and vice-captain picks",
        "Chip timing: Wildcard, Free Hit, Bench Boost, Triple Captain",
        "Live points and mini-league ranks",
        "Fixture difficulty ticker",
        "Differentials and player comparison",
        "AI assistant grounded in the app's numbers",
      ],
    },
    { "@type": "WebSite", name: "Point Taken", url: SITE },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ],
};

// pointtakenfpl.com/ is always the landing page, signed in or not. app.pointtakenfpl.com/ is the app's front door:
// signed in → My Team, signed out → sign-in (lib/hosts.ts). Phone app builds from before the move (user agent
// PointTakenApp/...) still load pointtakenfpl.com, so they keep going straight to My Team when signed in.
export default async function Home() {
  const h = await headers();
  const onApp = h.get("host") === APP_HOST;
  if (onApp || /PointTakenApp\//.test(h.get("user-agent") ?? "")) {
    const sb = await createServerSupabase();
    const { data } = await sb.auth.getUser();
    if (data.user) redirect("/team");
    if (onApp) redirect("/login");
  }
  const showcase = await loadShowcase();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
      <Landing showcase={showcase} />
    </>
  );
}
