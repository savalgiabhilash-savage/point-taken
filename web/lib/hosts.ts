// Two addresses, one app (rev 199): the marketing site (landing, pricing, legal pages, invite links) on
// pointtakenfpl.com and everything else, the app you sign in to, on app.pointtakenfpl.com. proxy.ts forwards each path
// to its host; seo.ts, the sitemap and robots.txt use the same split. Sign-in cookies stay per host (the app host);
// the invite cookie is set for both (COOKIE_DOMAIN) so a code from pointtakenfpl.com/r/<code> survives the hop.
export const MAIN_HOST = "pointtakenfpl.com";
export const APP_HOST = "app.pointtakenfpl.com";
export const MAIN_SITE = `https://${MAIN_HOST}`;
export const APP_SITE = `https://${APP_HOST}`;
export const COOKIE_DOMAIN = `.${MAIN_HOST}`;

const MARKETING = ["/pricing", "/terms", "/privacy", "/refunds"];

/** Pages that live on the marketing host: the landing page, pricing, legal pages, invite links. */
export function isMarketing(path: string): boolean {
  return path === "/" || MARKETING.includes(path) || path.startsWith("/r/");
}

/** Served on both hosts as they are: the API (webhooks, beacons), Next's own files, share images, SEO files. */
export function onBoth(path: string): boolean {
  return (
    path.startsWith("/api/") || path.startsWith("/_next/") || path.startsWith("/.well-known/") ||
    path.includes("opengraph-image") || path.includes("twitter-image") ||
    ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/sw.js"].includes(path)
  );
}

/** The absolute address of a page on its own host. */
export const urlFor = (path: string) => `${isMarketing(path) ? MAIN_SITE : APP_SITE}${path === "/" ? "" : path}`;

/** The invite cookie's domain: both hosts on pointtakenfpl.com, the host itself elsewhere (localhost, previews). */
export const refDomain = (hostname: string) => (hostname.endsWith(MAIN_HOST) ? { domain: COOKIE_DOMAIN } : {});
