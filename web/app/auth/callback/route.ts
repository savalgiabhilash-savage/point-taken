import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { REF_COOKIE, claimReferral } from "@/lib/referral";
import { refDomain } from "@/lib/hosts";
import { afterSignIn } from "@/lib/walkthrough";

// Google sign-in lands here: Supabase sends back a one-time code, which we swap for a session cookie
// (PKCE flow), then send the user on to the page they wanted (default My Team, or first-time setup).
// The sign-up email's button lands here too, with a token_hash (supabase/templates/confirm-signup.html). Unlike a
// code, that works on any device, not just the browser the account was created in.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/team"; // same-site paths only

  const tokenHash = searchParams.get("token_hash");

  if (code || tokenHash) {
    const sb = await createServerSupabase();
    const { data, error } = code
      ? await sb.auth.exchangeCodeForSession(code)
      : await sb.auth.verifyOtp({ type: "email", token_hash: tokenHash! });
    if (!error) {
      // Came through a friend's invite link (/r/<code>): record it (new accounts only), then drop the cookie.
      const ref = request.cookies.get(REF_COOKIE)?.value;
      await claimReferral(sb, ref);
      const res = NextResponse.redirect(`${origin}${afterSignIn(data.user, dest)}`);
      if (ref) {
        res.cookies.set(REF_COOKIE, "", { maxAge: 0, path: "/", ...refDomain(request.nextUrl.hostname) });
      }
      return res;
    }
  }
  return NextResponse.redirect(`${origin}/login?error=${tokenHash ? "link" : "signin"}`);
}
