import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { APP_HOST, APP_SITE, MAIN_SITE } from "@/lib/hosts";

// Crawl the public pages; keep crawlers out of the API, auth, owner-only and signed-in-only pages. Each host
// (lib/hosts.ts) points at its own sitemap, which lists only its own pages.
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = (await headers()).get("host") === APP_HOST ? APP_SITE : MAIN_SITE;
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/control", "/docs", "/settings", "/setup", "/team", "/optimizer", "/chips", "/assistant", "/lab"] }],
    sitemap: `${site}/sitemap.xml`,
    host: site,
  };
}
