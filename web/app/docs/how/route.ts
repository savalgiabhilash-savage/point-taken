import { readFile } from "node:fs/promises";
import path from "node:path";
import { isOwner } from "@/lib/current-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Serves web/content/how-it-works.html (the visual explainer, also kept as a Claude artifact and in Drive)
// to the owner only. Unlike architecture.html it is a full HTML document, so it is sent as is.
export async function GET() {
  if (!(await isOwner())) return new Response("Not found", { status: 404 });
  const html = await readFile(path.join(process.cwd(), "content", "how-it-works.html"), "utf8");
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
  });
}
