import Anthropic from "@anthropic-ai/sdk";
import { TOOLS, runTool } from "@/lib/assistant-tools";
import { SYSTEM } from "@/lib/assistant-prompt";
import { createServerSupabase } from "@/lib/supabase/server";
import { addUsage, emptyUsage, logUsage } from "@/lib/ai-usage";
import { chargeFirst, creditsState, ownKeyFor, refundCredits } from "@/lib/billing";
import { CREDIT_COST } from "@/lib/pricing";

export const runtime = "nodejs";
export const maxDuration = 60;

// Claude Sonnet 5.5 at low effort (2026-12-17 test on 10 real questions: accurate, verdict first, ~$0.019 an answer;
// Haiku 4.5 invented chip weeks). If a safety classifier declines, the server retries on a fallback model it picks
// (server-side fallbacks, "default" routing); usage is logged under the model that actually answered.
const MODEL = "claude-sonnet-5-5";
const MAX_TOOL_ROUNDS = 6;



function badKey(): string {
  // The key may carry a BOM if it was stored via a Windows pipe; strip it defensively.
  return [...(process.env.ANTHROPIC_API_KEY ?? "")].filter((c) => c.charCodeAt(0) !== 0xfeff).join("").trim();
}

const MAX_TURNS = 12;    // conversation turns sent to the model
const MAX_CHARS = 4000;  // characters per turn

export async function POST(req: Request) {
  // Signed-in users only: every call spends Anthropic credits, so the endpoint must not be open.
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Log in to use the assistant." }, { status: 401 });
  const userId = auth.user.id;

  // Credits (migration 0021): an Own-key pass with a saved key uses the user's key and spends nothing;
  // otherwise one answer costs CREDIT_COST.assistant, charged before it runs and given back if it fails.
  const state = await creditsState(sb);
  if (!state) return Response.json({ error: "Couldn't check your credits just now. Please try again." }, { status: 503 });
  const ownKey = await ownKeyFor(state, userId);
  const cost = CREDIT_COST.assistant;

  const apiKey = ownKey ?? badKey();
  if (!apiKey) {
    return Response.json(
      { error: "The assistant isn't configured yet (missing ANTHROPIC_API_KEY on the server)." },
      { status: 503 },
    );
  }

  let body: { messages?: { role: string; content: string }[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const incoming = (body.messages ?? []).filter(
    (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
  );
  if (!incoming.length) return Response.json({ error: "No message provided." }, { status: 400 });
  // One credit buys one answer, not unlimited input: keep the last MAX_TURNS turns, each up to MAX_CHARS.
  if (incoming.length > MAX_TURNS) incoming.splice(0, incoming.length - MAX_TURNS);
  while (incoming.length && incoming[0].role !== "user") incoming.shift();
  for (const m of incoming) m.content = m.content.slice(0, MAX_CHARS);
  if (!incoming.length) return Response.json({ error: "No message provided." }, { status: 400 });

  let charged: Awaited<ReturnType<typeof creditsState>> = null;
  if (!ownKey && !state.owner) {
    const c = await chargeFirst(sb, cost);
    if (c instanceof Response) return c;
    charged = c;
  }

  const client = new Anthropic({ apiKey });
  const messages: Anthropic.Beta.BetaMessageParam[] = incoming.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  // Token usage across every round of the tool loop, logged once for Settings → AI usage.
  let usage = emptyUsage();
  let calls = 0;
  try {
    let response: Anthropic.Beta.BetaMessage | null = null;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 4096, // room for adaptive thinking plus the answer
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        tools: TOOLS as Anthropic.Beta.BetaTool[],
        messages,
      });
      usage = addUsage(usage, response.usage as Anthropic.Usage);
      calls++;
      if (response.stop_reason !== "tool_use") break;

      const toolUses = response.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );
      messages.push({ role: "assistant", content: response.content });

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        let out: unknown;
        try {
          out = await runTool(tu.name, tu.input, userId);
        } catch (err) {
          out = { error: err instanceof Error ? err.message : String(err) };
        }
        results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(out) });
      }
      messages.push({ role: "user", content: results });
    }

    const answer = (response?.content ?? [])
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    await logUsage(sb, auth.user.id, "assistant", response?.model ?? MODEL, usage, calls, !!ownKey);
    const after = charged ?? state;
    const fallback = response?.stop_reason === "refusal" ? "I can't help with that one. Try asking about your team, players, transfers or chips." : "I couldn't find an answer for that in your data.";
    return Response.json({ answer: answer || fallback, credits: creditsLabel(after, !!ownKey) });
  } catch (err) {
    await logUsage(sb, userId, "assistant", MODEL, usage, calls, !!ownKey); // rounds that ran before the error still cost
    if (charged) await refundCredits(userId, cost); // no answer, no charge
    const msg = err instanceof Error ? err.message : String(err);
    if (ownKey && /authentication|invalid x-api-key|401/i.test(msg)) {
      return Response.json({ error: "Your Claude API key was rejected. Check it in Settings → Plan & credits." }, { status: 402 });
    }
    if (ownKey && /credit balance|billing|insufficient|quota/i.test(msg)) {
      return Response.json({ error: "Your own Claude account is out of credits. Add credits at console.anthropic.com → Plans & Billing." }, { status: 402 });
    }
    if (/credit balance|billing|insufficient|quota/i.test(msg)) {
      return Response.json(
        { error: "The assistant is out of Anthropic credits. Add credits at console.anthropic.com → Plans & Billing, then try again." },
        { status: 402 },
      );
    }
    return Response.json({ error: `Assistant error: ${msg}` }, { status: 500 });
  }
}

/** Short note for the chat panel: credits left, or that the user's own key is in use. */
function creditsLabel(st: Awaited<ReturnType<typeof creditsState>>, ownKey: boolean): string | null {
  if (ownKey) return "Using your own Claude key";
  if (!st || st.owner) return null;
  return `${st.left} credit${st.left === 1 ? "" : "s"} left`;
}
