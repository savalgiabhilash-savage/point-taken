import type { MetadataRoute } from "next";
import { SITE } from "@/lib/seo";

// Crawl the public pages; keep crawlers out of the API, auth, owner-only and signed-in-only pages.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/control", "/docs", "/settings", "/setup", "/team", "/optimizer", "/chips", "/assistant", "/lab"] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
