"use client";

import * as React from "react";
import { MessageCircle } from "lucide-react";

// Ask AI at the top of My Team (Phase 3 item 11): the usage audit found no real user had opened the chat button,
// so the question box sits in the page. It hands the question to the Ask AI panel (components/ask-bubble.tsx,
// "pt-ask" event), which answers from the same grounded assistant and spends 1 credit, as before.
const EXAMPLES = ["Who should I captain?", "Should I take a hit this week?", "Best midfielder under £7m?"];

export function AskBox() {
  const [q, setQ] = React.useState("");
  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    window.dispatchEvent(new CustomEvent("pt-ask", { detail: t }));
    setQ("");
  };
  return (
    <form
      className="mt-4 rounded-xl border border-border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        ask(q);
      }}
    >
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-background px-3">
          <MessageCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ask about your team…"
            aria-label="Ask AI about your team"
            className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none sm:text-sm"
          />
        </label>
        <button type="submit" className="press bg-grad rounded-md px-4 text-sm font-semibold">Ask</button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {EXAMPLES.map((x) => (
          <button key={x} type="button" onClick={() => ask(x)} className="rounded-full border border-border/60 px-2.5 py-1 hover:text-foreground">{x}</button>
        ))}
        <span className="ml-auto">Uses your squad and plan · 1 credit</span>
      </div>
    </form>
  );
}
