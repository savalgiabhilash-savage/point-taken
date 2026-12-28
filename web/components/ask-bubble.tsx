"use client";

import * as React from "react";
import { MessageCircle, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";

// Ask AI: a chat button on every screen (bottom right; above the tab bar on phones) that opens the grounded
// assistant (/api/assistant) in a panel. Signed-in users only, as every answer spends Anthropic credits. The
// conversation stays while you move between pages. /assistant redirects here (?ask=1 opens the panel).

type Msg = { role: "user" | "assistant"; content: string; upgrade?: boolean };
const SUGGESTIONS = ["Who should I captain this week?", "What transfer should I make?", "When should I play my chips?", "Best midfielders under £8.0m?"];

export function AskBubble() {
  const [signedIn, setSignedIn] = React.useState(false);
  const path = usePathname();
  // ?ask=1 (from the old /assistant link) opens the panel; the bubble renders nothing until sign-in is known,
  // so reading the URL here can't cause a hydration mismatch.
  const [open, setOpen] = React.useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("ask") === "1");
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [input, setInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [credits, setCredits] = React.useState<string | null>(null); // "N credits left" after each answer
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const sb = createBrowserSupabase();
    sb.auth.getUser().then(({ data }) => setSignedIn(!!data.user));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSignedIn(!!s?.user));
    return () => sub.subscription.unsubscribe();
  }, []);
  // Braces: newer browsers return a Promise from scrollIntoView, which React would call as the cleanup.
  React.useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, open]);

  const send = async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || loading) return;
    // Only text goes to the server (the upgrade flag is UI-only).
    const next: Msg[] = [...messages.map(({ role, content }) => ({ role, content })), { role: "user", content: q }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const data = await res.json();
      setMessages([...next, { role: "assistant", content: data.answer ?? data.error ?? "Something went wrong.", upgrade: !!data.upgrade }]);
      if (data.credits !== undefined) setCredits(data.credits);
    } catch {
      setMessages([...next, { role: "assistant", content: "Network error. Please try again." }]);
    } finally {
      setLoading(false);
    }
  };

  // The Ask box on My Team (components/ask-box.tsx) sends its question here: open the panel and ask it.
  const sendRef = React.useRef(send);
  React.useEffect(() => {
    sendRef.current = send;
  });
  React.useEffect(() => {
    const on = (e: Event) => {
      const q = (e as CustomEvent<string>).detail;
      if (!q) return;
      setOpen(true);
      void sendRef.current(q);
    };
    window.addEventListener("pt-ask", on);
    return () => window.removeEventListener("pt-ask", on);
  }, []);

  if (!signedIn || path === "/welcome" || path === "/setup") return null; // these have their own calls to action

  return (
    <>
      {open ? (
        <section
          role="dialog"
          aria-label="Ask AI"
          className="rise fixed inset-x-3 bottom-[calc(10rem+env(safe-area-inset-bottom))] native:bottom-20 z-50 flex h-[min(60dvh,560px)] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl md:inset-x-auto md:bottom-24 md:right-6 md:w-[400px]"
        >
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <MessageCircle className="size-4 text-sky-300" />
            <div className="flex-1">
              <div className="text-sm font-semibold">Ask AI</div>
              <div className="text-[11px] text-muted-foreground">{credits ?? "Answers from your live data; it won't invent stats"}</div>
            </div>
            {messages.length ? (
              <button type="button" onClick={() => setMessages([])} className="text-xs text-muted-foreground hover:text-foreground">
                New chat
              </button>
            ) : null}
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {messages.length === 0 && !loading ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-sm text-muted-foreground">Ask about captains, transfers, hits, chips or any player</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-border/60 bg-background px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={
                      m.role === "user"
                        ? "max-w-[85%] rounded-2xl rounded-br-sm bg-emerald-500/15 px-3 py-2 text-sm"
                        : "max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm leading-relaxed"
                    }
                  >
                    {m.role === "assistant" ? bold(m.content) : m.content}
                    {m.upgrade ? (
                      <a href="/pricing" className="mt-2 block font-semibold text-sky-300 hover:underline">See plans →</a>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            {loading ? (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm bg-muted px-3 py-2">
                  <span className="inline-flex gap-1">
                    <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
                  </span>
                </div>
              </div>
            ) : null}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-center gap-2 border-t border-border p-2"
          >
            <input
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your team…"
              className="h-10 flex-1 rounded-xl border border-border bg-background px-3 text-base outline-none sm:text-sm focus:border-brand/60"
            />
            <button type="submit" disabled={loading || !input.trim()} className="press h-10 rounded-md bg-grad glow px-4 text-xs font-bold uppercase tracking-wide disabled:opacity-60">
              Send
            </button>
          </form>
        </section>
      ) : null}

      <button
        type="button"
        data-tour="ask"
        aria-label={open ? "Close Ask AI" : "Ask AI"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="press fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom))] native:bottom-4 right-4 z-50 flex size-12 items-center justify-center rounded-full bg-grad glow shadow-xl md:bottom-6 md:right-6 md:size-14"
      >
        {open ? <X className="size-5" /> : <MessageCircle className="size-6" />}
      </button>
    </>
  );
}

/** The answer's **bold** markdown as bold text (the only markdown answers use). */
const bold = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
