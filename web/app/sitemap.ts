import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, SITE } from "@/lib/seo";
import { playerHref, sitemapPlayers } from "@/lib/player-page";
import { scoredGws } from "@/lib/gw-review";
import { previewGws } from "@/lib/preview";

export const revalidate = 21600; // player list changes rarely

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const pages = PUBLIC_PAGES.map((p) => ({ url: `${SITE}${p.path === "/" ? "" : p.path}`, lastModified: now, changeFrequency: p.freq, priority: p.priority }));
  // One page per player who has played this season (/player/<id>-<name>).
  const players = await sitemapPlayers().catch(() => []);
  // One "We said / it happened" card per scored gameweek (/accuracy/gw/<n>).
  const gws = await scoredGws().catch(() => []);
  const previews = await previewGws().catch(() => []);
  return [...pages, ...previews.map((g) => ({ url: `${SITE}/preview/${g}`, lastModified: now, changeFrequency: "weekly" as const, priority: 0.7 })), ...gws.map((g) => ({ url: `${SITE}/accuracy/gw/${g}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.5 })), ...players.map((p) => ({ url: `${SITE}${playerHref(p.id, p.name)}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.5 }))];
}
