import type { Metadata } from "next";
import { urlFor } from "@/lib/hosts";

// Search and share metadata for public pages: one canonical URL each, a page-specific title and description
// (the title is filled into the root template "%s · Point Taken"), and the shared social card (app/opengraph-image).
export const SITE = "https://pointtakenfpl.com"; // the marketing host (lib/hosts.ts MAIN_SITE)
export const OG_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "Point Taken: FPL projections, transfer planner and chip timing" };

export function pageMeta(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: urlFor(path) },
    openGraph: { type: "website", siteName: "Point Taken", url: urlFor(path), title: `${title} · Point Taken`, description, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: `${title} · Point Taken`, description, images: [OG_IMAGE.url] },
  };
}

/** Public pages worth indexing (signed-in-only pages show a login prompt to crawlers, so they're left out). */
export const PUBLIC_PAGES: { path: string; priority: number; freq: "hourly" | "daily" | "weekly" | "monthly" }[] = [
  { path: "/", priority: 1, freq: "weekly" },
  { path: "/players", priority: 0.9, freq: "hourly" },
  { path: "/fixtures", priority: 0.8, freq: "daily" },
  { path: "/best", priority: 0.8, freq: "daily" },
  { path: "/differentials", priority: 0.7, freq: "daily" },
  { path: "/ceiling", priority: 0.8, freq: "hourly" },
  { path: "/form", priority: 0.7, freq: "daily" },
  { path: "/compare", priority: 0.6, freq: "daily" },
  { path: "/rate", priority: 0.8, freq: "weekly" },
  { path: "/news", priority: 0.8, freq: "hourly" },
  { path: "/lineups", priority: 0.8, freq: "daily" },
  { path: "/set-pieces", priority: 0.7, freq: "daily" },
  { path: "/market", priority: 0.7, freq: "hourly" },
  { path: "/stats", priority: 0.6, freq: "daily" },
  { path: "/accuracy", priority: 0.6, freq: "weekly" },
  { path: "/preview", priority: 0.8, freq: "daily" },
  { path: "/more", priority: 0.5, freq: "weekly" },
  { path: "/guide", priority: 0.5, freq: "monthly" },
  { path: "/pricing", priority: 0.5, freq: "monthly" },
  { path: "/terms", priority: 0.2, freq: "monthly" },
  { path: "/privacy", priority: 0.2, freq: "monthly" },
  { path: "/refunds", priority: 0.2, freq: "monthly" },
];
