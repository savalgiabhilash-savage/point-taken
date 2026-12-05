import Anthropic from "@anthropic-ai/sdk";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminClient, encryptKey } from "@/lib/billing";

export const runtime = "nodejs";

// The user's own Claude API key (Own-key pass). POST {key}: checked with a free API call (list models), then
// stored encrypted; DELETE removes it. The key is never sent back: the UI only shows its last 4 characters.
export async function POST(req: Request) {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Log in first." }, { status: 401 });

  let key = "";
  try {
    key = String(((await req.json()) as { key?: string }).key ?? "").trim();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return Response.json({ error: "That doesn't look like a Claude API key (it starts with sk-ant-)." }, { status: 400 });

  try {
    await new Anthropic({ apiKey: key }).models.list({ limit: 1 });
  } catch {
    return Response.json({ error: "Anthropic rejected that key. Check it at console.anthropic.com → API keys." }, { status: 400 });
  }

  const { error } = await adminClient()
    .from("user_keys")
    .upsert({ user_id: auth.user.id, ciphertext: encryptKey(key), last4: key.slice(-4), updated_at: new Date().toISOString() });
  if (error) return Response.json({ error: `Couldn't save the key: ${error.message}` }, { status: 500 });
  return Response.json({ ok: true, last4: key.slice(-4) });
}

export async function DELETE() {
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Log in first." }, { status: 401 });
  const { error } = await adminClient().from("user_keys").delete().eq("user_id", auth.user.id);
  if (error) return Response.json({ error: `Couldn't remove the key: ${error.message}` }, { status: 500 });
  return Response.json({ ok: true });
}
