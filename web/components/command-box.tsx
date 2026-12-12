"use client";

import { playerHref } from "@/lib/player-slug";
import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowRight, Search, Shield, User, X } from "lucide-react";
import { FEATURES, nameMatches, searchFeatures } from "@/lib/command";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { useOwner } from "@/lib/use-owner";

// App search on every screen (Ctrl+K or / opens it): features (lib/command.ts), players (→ Compare) and clubs
// (→ their Form page), matched by name as you type. No AI. Ask AI is the chat bubble (components/ask-bubble.tsx).

type P = { id: number; name: string; full: string; team: string; own: number };
type C = { short: string; name: string };
let cache: Promise<{ players: P[]; clubs: C[] }> | null = null;
function loadNames() {
  cache ??= (async () => {
    const sb = createBrowserSupabase();
    const [{ data: ps }, { data: ts }] = await Promise.all([
      sb.from("players").select("fpl_id, web_name, first_name, second_name, selected_by_percent, status, team:teams(short_name)").neq("status", "u").order("selected_by_percent", { ascending: false }).range(0, 1499),
      sb.from("teams").select("short_name, name"),
    ]);
    return {
      players: (ps ?? []).map((p) => ({
        id: p.fpl_id as number, name: p.web_name as string, full: `${p.first_name ?? ""} ${p.second_name ?? ""}`,
        team: (p.team as { short_name?: string } | null)?.short_name ?? "", own: Number(p.selected_by_percent ?? 0),
      })),
      clubs: (ts ?? []).map((t) => ({ short: t.short_name as string, name: t.name as string })),
    };
  })();
  return cache;
}

const POPULAR = ["/optimizer?view=planner", "/optimizer", "/chips", "/fixtures", "/compare", "/settings#play-style"];

export function CommandButton({ compact }: { compact?: boolean }) {
  const [open, setOpen] = React.useState(false);
  // Only the sidebar copy listens for the shortcut (both copies are mounted; CSS hides one), so it opens once.
  React.useEffect(() => {
    if (compact) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact]);
  return (
    <>
      {compact ? (
        <button type="button" aria-label="Search the app" onClick={() => setOpen(true)} className="press flex size-10 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
          <Search className="size-5" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="press flex h-10 w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground hover:text-foreground">
          <Search className="size-4 shrink-0" />
          <span className="flex-1 truncate text-left">Search the app…</span>
          <kbd className="rounded border border-border px-1 text-[10px]">Ctrl K</kbd>
        </button>
      )}
      {/* Portal: the sidebar is a sticky stacking context, so the dialog must render at the body to sit on top. */}
      {open && createPortal(<SearchDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

type Row = { key: string; href: string; label: string; sub: string; kind: "feature" | "player" | "club" };

function SearchDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const owner = useOwner();
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState(0);
  const [names, setNames] = React.useState<{ players: P[]; clubs: C[] } | null>(null);

  React.useEffect(() => {
    loadNames().then(setNames).catch(() => setNames({ players: [], clubs: [] }));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows: Row[] = q.trim()
    ? [
        ...searchFeatures(q, owner).slice(0, 6).map((f) => ({ key: `f${f.href}${f.label}`, href: f.href, label: f.label, sub: `${f.where} · ${f.desc}`, kind: "feature" as const })),
        ...nameMatches(q, names?.clubs ?? [], (c) => [c.name, c.short]).slice(0, 3).map((c) => ({
          key: `c${c.short}`, href: `/form/${c.short.toLowerCase()}`, label: c.name, sub: "Club · form, key players and fixtures", kind: "club" as const,
        })),
        ...nameMatches(q, names?.players ?? [], (p) => [p.name, p.full]).slice(0, 5).map((p) => ({
          key: `p${p.id}`, href: playerHref(p.id, p.name), label: p.name, sub: `${p.team} · ${p.own.toFixed(1)}% owned · player page`, kind: "player" as const,
        })),
      ]
    : FEATURES.filter((f) => POPULAR.includes(f.href)).map((f) => ({ key: `f${f.href}${f.label}`, href: f.href, label: f.label, sub: `${f.where} · ${f.desc}`, kind: "feature" as const }));

  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  const Icon = { feature: ArrowRight, player: User, club: Shield };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Search the app" className="rise w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rows[active]) go(rows[active].href);
          }}
          className="flex items-center gap-2 border-b border-border px-4"
        >
          <Search className="size-5 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            }}
            placeholder="Search features, players or clubs"
            className="h-14 flex-1 bg-transparent text-base outline-none"
          />
          <button type="button" aria-label="Close" onClick={onClose} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </form>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!q.trim() ? <p className="px-3 pb-1 pt-1 text-xs text-muted-foreground">Popular</p> : null}
          {rows.map((row, i) => {
            const I = Icon[row.kind];
            return (
              <button
                key={row.key}
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(row.href)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${active === i ? "bg-accent" : ""}`}
              >
                <I className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{row.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{row.sub}</span>
                </span>
                {active === i ? <kbd className="rounded border border-border px-1 text-[10px] text-muted-foreground">Enter</kbd> : null}
              </button>
            );
          })}
          {q.trim() && rows.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              Nothing matches &ldquo;{q.trim()}&rdquo;. For a question, use <b>Ask AI</b> (the chat button, bottom right).
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
