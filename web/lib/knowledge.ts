// Server-side client for Abhilash's knowledge base (read-only API, Supabase Edge Function `kb`).
// Docs: knowledge-app/docs/KNOWLEDGE_API.md. Call only from server code (route handlers,
// server actions, server components): KB_API_KEY must never reach the browser.
if (typeof window !== "undefined") throw new Error("lib/knowledge is server-only");
const KB_URL = process.env.KB_API_URL || "https://cyibtsksuszszoplfglm.supabase.co/functions/v1/kb";

export type UseCase =
  | "content-creation" | "ai-tools" | "career" | "business" | "money"
  | "communication" | "mindset" | "health" | "relationships" | "lifestyle";

export type KnowledgePost = {
  id: string;
  title: string | null;
  summary: string | null;
  key_points: string[] | null;
  topic: string | null;
  use_cases: UseCase[] | null;
  url: string;
  source: string;
  post_type: string | null;
  author: string | null;
  published_at: string | null;
  score?: number;
  full_text?: string | null;
};

async function kb<T>(path: string, params: Record<string, string | number | undefined>): Promise<T> {
  const key = process.env.KB_API_KEY;
  if (!key) throw new Error("KB_API_KEY is not set");
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const res = await fetch(`${KB_URL}/${path}?${qs}`, {
    headers: { "x-api-key": key },
    next: { revalidate: 3600 }, // knowledge changes daily at most
  } as RequestInit);
  if (!res.ok) throw new Error(`knowledge API ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** Best-matching posts for a question or topic (limit 1–25). */
export async function searchKnowledge(q: string, opts: { useCase?: UseCase; limit?: number } = {}) {
  const r = await kb<{ results: KnowledgePost[] }>("search", { q, use_case: opts.useCase, limit: opts.limit ?? 5 });
  return r.results;
}

/** One post; full=true adds its full text (don't republish that publicly). */
export function getKnowledgePost(id: string, full = false) {
  return kb<KnowledgePost>("post", { id, full: full ? 1 : undefined });
}

/** Posts as compact prompt context for an LLM, with source links to cite. */
export function knowledgeContext(posts: KnowledgePost[]) {
  return posts
    .map((p, i) => `[${i + 1}] ${p.title ?? "Untitled"} (${p.url})\n${p.summary ?? ""}\n` +
      (p.key_points ?? []).map((k) => `- ${k}`).join("\n"))
    .join("\n\n");
}
