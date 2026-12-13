import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { REF_COOKIE, claimReferral } from "@/lib/referral";

// Google sign-in lands here: Supabase sends back a one-time code, which we swap for a session cookie
// (PKCE flow), then send the user on to the page they wanted (default My Team).
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/team"; // same-site paths only

  if (code) {
    const sb = await createServerSupabase();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      // Came through a friend's invite link (/r/<code>): record it (new accounts only), then drop the cookie.
      const ref = request.cookies.get(REF_COOKIE)?.value;
      await claimReferral(sb, ref);
      const res = NextResponse.redirect(`${origin}${dest}`);
      if (ref) res.cookies.delete(REF_COOKIE);
      return res;
    }
  }
  return NextResponse.redirect(`${origin}/login?error=google`);
}
