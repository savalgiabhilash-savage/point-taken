import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// The app lives at pointtakenfpl.com; the old Vercel addresses and www forward (308, keeps the path) to it.
const OLD_HOSTS = ["fpl-selector.vercel.app", "point-taken-fpl.vercel.app", "www.pointtakenfpl.com"];
const NEW_HOST = "pointtakenfpl.com";

export async function proxy(request: NextRequest) {
  if (OLD_HOSTS.includes(request.headers.get("host") ?? "")) {
    const url = request.nextUrl.clone();
    url.host = NEW_HOST;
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
