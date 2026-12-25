import crypto from "node:crypto";
import { adminClient } from "@/lib/billing";

export const runtime = "nodejs";

// Landing-page funnel events (components/landing/site-beacon.tsx → site_events, migration 0048): a visit, or a click
// on "Start free" / "Sign in". No cookies and no personal data: the visitor key is an HMAC of IP + browser with a key
// that changes every day (so a person counts once a day and can't be followed across days). Known bots are dropped.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch/i;

export async function POST(req: Request) {
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT.test(ua)) return new Response(null, { status: 204 });
  const body = (await req.json().catch(() => ({}))) as { e?: unknown; p?: unknown; s?: unknown };
  const event = body.e === "visit" || body.e === "cta_click" ? body.e : null;
  if (!event) return new Response(null, { status: 204 });
  const path = typeof body.p === "string" && body.p.startsWith("/") ? body.p.slice(0, 80) : "/";
  const source = typeof body.s === "string" && /^[\w.-]{1,40}$/.test(body.s) ? body.s.toLowerCase() : "direct";
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const visitor = crypto
    .createHmac("sha256", `${process.env.KEY_ENCRYPTION_SECRET ?? ""}|${day}`)
    .update(`${ip}|${ua}`)
    .digest("base64url")
    .slice(0, 22);
  try {
    await adminClient().from("site_events").insert({ event, path, source, visitor });
  } catch {
    // Analytics never breaks the page.
  }
  return new Response(null, { status: 204 });
}
