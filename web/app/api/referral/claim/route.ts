import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { REF_COOKIE, claimReferral } from "@/lib/referral";
import { refDomain } from "@/lib/hosts";

// Email sign-in claims an invite here (Google sign-in does it in /auth/callback).
export async function POST(request: NextRequest) {
  const code = request.cookies.get(REF_COOKIE)?.value;
  const res = NextResponse.json({ ok: true });
  if (!code) return res;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  await claimReferral(sb, code);
  res.cookies.set(REF_COOKIE, "", { maxAge: 0, path: "/", ...refDomain(request.nextUrl.hostname) });
  return res;
}
