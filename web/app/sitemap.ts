import type { MetadataRoute } from "next";
import { PUBLIC_PAGES } from "@/lib/seo";
import { headers } from "next/headers";
import { APP_HOST, APP_SITE, isMarketing, urlFor } from "@/lib/hosts";
import { playerHref, sitemapPlayers } from "@/lib/player-page";
import { scoredGws } from "@/lib/gw-review";
import { previewGws } from "@/lib/preview";

// Per host (lib/hosts.ts): pointtakenfpl.com lists the marketing pages, app.pointtakenfpl.com everything else.

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  if ((await headers()).get("host") !== APP_HOST) {
    return PUBLIC_PAGES.filter((p) => isMarketing(p.path)).map((p) => ({ url: urlFor(p.path), lastModified: new Date(), changeFrequency: p.freq, priority: p.priority }));
  }
  const pages = PUBLIC_PAGES.filter((p) => !isMarketing(p.path)).map((p) => ({ url: urlFor(p.path), lastModified: now, changeFrequency: p.freq, priority: p.priority }));
  // One page per player who has played this season (/player/<id>-<name>).
  const players = await sitemapPlayers().catch(() => []);
  // One "We said / it happened" card per scored gameweek (/accuracy/gw/<n>).
  const gws = await scoredGws().catch(() => []);
  const previews = await previewGws().catch(() => []);
  return [...pages, ...previews.map((g) => ({ url: `${APP_SITE}/preview/${g}`, lastModified: now, changeFrequency: "weekly" as const, priority: 0.7 })), ...gws.map((g) => ({ url: `${APP_SITE}/accuracy/gw/${g}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.5 })), ...players.map((p) => ({ url: `${APP_SITE}${playerHref(p.id, p.name)}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.5 }))];
}
