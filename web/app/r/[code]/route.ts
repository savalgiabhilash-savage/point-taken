import { NextResponse, type NextRequest } from "next/server";
import { REF_COOKIE, validCode } from "@/lib/referral";
import { refDomain } from "@/lib/hosts";

// Invite link: pointtakenfpl.com/r/<code>. Keeps the code for 30 days, then shows the landing page.
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = validCode((await params).code.toLowerCase());
  const res = NextResponse.redirect(new URL("/", request.nextUrl.origin));
  // For both hosts (lib/hosts.ts): the code is set here on pointtakenfpl.com and read at sign-in on app.pointtakenfpl.com.
  if (code) res.cookies.set(REF_COOKIE, code, { maxAge: 60 * 60 * 24 * 30, path: "/", sameSite: "lax", secure: true, ...refDomain(request.nextUrl.hostname) });
  return res;
}
