import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { APP_HOST, MAIN_HOST, isMarketing, onBoth } from "@/lib/hosts";

// Two addresses (lib/hosts.ts): the marketing pages on pointtakenfpl.com, the app on app.pointtakenfpl.com. A page asked
// for on the wrong host forwards (308, keeps path and query) to its own; the old Vercel addresses and www forward the
// same way. The API, share images and SEO files answer on both (payment webhooks and beacons keep their URLs).
// iPhone/Android app builds made before the move (user agent PointTakenApp/...) only allow pointtakenfpl.com inside
// the app, so they're served the app there as before until the new build ships.
const OLD_HOSTS = ["fpl-selector.vercel.app", "point-taken-fpl.vercel.app", "www.pointtakenfpl.com"];

export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const path = request.nextUrl.pathname;
  const native = /PointTakenApp\//.test(request.headers.get("user-agent") ?? "");
  let to: string | null = null;
  if (OLD_HOSTS.includes(host)) to = isMarketing(path) ? MAIN_HOST : APP_HOST;
  else if (!onBoth(path) && host === MAIN_HOST && !isMarketing(path) && !native) to = APP_HOST;
  else if (!onBoth(path) && host === APP_HOST && isMarketing(path) && path !== "/") to = MAIN_HOST;
  // app.pointtakenfpl.com/ opens the app: signed out (no Supabase session cookie) → sign-in, straight away; signed in,
  // app/page.tsx sends it to My Team.
  if (!to && host === APP_HOST && path === "/" && !request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url, 307);
  }
  if (to) {
    const url = request.nextUrl.clone();
    url.host = to;
    url.port = "";
    url.protocol = "https:";
    return NextResponse.redirect(url, 308);
  }
  return await updateSession(request);
}

export const config = {
  // Run on every route except static assets and image files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
