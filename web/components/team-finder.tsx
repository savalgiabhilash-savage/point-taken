"use client";

import * as React from "react";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { teamId } from "@/lib/team-id";
import type { Found } from "@/app/api/find-team/route";

// One box for an FPL team, used wherever a team is entered (Setup, Settings, Rate my team, Follow): it takes the team
// ID, any FPL link with /entry/<id>/ in it, or a team or manager name. Names are searched in the teams we know
// (/api/find-team: overall top 10,000 and Point Taken users' mini-leagues); an ID or link is checked with FPL and
// shows the team's name. onResolve gets the team ID, or null while there isn't one.

const box = "h-11 w-full min-w-0 rounded-xl border border-border bg-background pl-9 pr-3 text-base outline-none sm:text-sm focus:border-brand/60";

export function TeamFinder({
  id, initial = "", onResolve, placeholder = "Team name, your name, ID or link", autoFocus, inputClassName = box, className = "",
}: {
  id?: string; initial?: string; onResolve: (id: number | null) => void; placeholder?: string; autoFocus?: boolean;
  inputClassName?: string; className?: string;
}) {
  const [text, setText] = React.useState(initial);
  const [picked, setPicked] = React.useState<Found | null>(null);
  const [found, setResults] = React.useState<Found[] | null>(null);
  const [checked, setChecked] = React.useState<{ id: number; found: Found | null } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const typedId = teamId(text);
  const resolved = picked?.id ?? typedId;
  const searchable = !typedId && !picked && text.trim().length >= 3;
  const listId = React.useId();

  React.useEffect(() => { onResolve(resolved); }, [resolved]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the initial value in step when the parent loads it later (Settings reads the profile after mount).
  const [seenInitial, setSeenInitial] = React.useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (!text) setText(initial);
  }

  // An ID or link: confirm it with FPL and show the team's name. A name: search the teams we know.
  React.useEffect(() => {
    if (picked) return;
    const q = text.trim();
    if (!typedId && q.length < 3) return;
    let live = true;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = (await (await fetch(`/api/find-team?q=${encodeURIComponent(typedId ? String(typedId) : q)}`)).json()) as { results: Found[] };
        if (!live) return;
        if (typedId) setChecked({ id: typedId, found: r.results[0] ?? null });
        else { setResults(r.results); setOpen(true); }
      } catch {
        if (live && !typedId) setResults([]);
      }
      if (live) setBusy(false);
    }, typedId ? 400 : 300);
    return () => { live = false; clearTimeout(t); };
  }, [text, typedId, picked]);

  const pick = (r: Found) => { setPicked(r); setText(r.team); setOpen(false); };
  const results = searchable ? found : null; // only for the text now in the box
  const shown = picked ?? (typedId && checked?.id === typedId ? checked.found : null);

  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden />
      <input
        id={id}
        value={text}
        onChange={(e) => { setText(e.target.value); setPicked(null); }}
        onFocus={() => results?.length && !picked && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        className={inputClassName}
      />
      {busy ? <Loader2 className="absolute right-3 top-3.5 size-4 animate-spin text-muted-foreground" aria-hidden /> : null}
      {open && results?.length ? (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-12 z-30 max-h-72 overflow-auto rounded-xl border border-border bg-card p-1 shadow-xl">
          {results.map((r) => (
            <li key={r.id} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}
                className="flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-background">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.team}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.manager}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.rank ? `#${r.rank.toLocaleString("en-GB")}` : `ID ${r.id}`}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1.5 min-h-4 text-xs" aria-live="polite">
        {shown ? (
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
            <Check className="size-3.5" aria-hidden />{shown.team}{shown.manager ? ` · ${shown.manager}` : ""} (ID {shown.id})
          </span>
        ) : typedId && checked?.id === typedId && !checked.found ? (
          <span className="text-amber-700 dark:text-amber-300">FPL has no team with the ID {typedId}. Check the number.</span>
        ) : !typedId && results && results.length === 0 && text.trim().length >= 3 && !busy ? (
          <span className="text-muted-foreground">No match among the teams we know yet. Paste your Points page link instead (see below).</span>
        ) : !typedId && results?.length && !picked ? (
          <span className="text-muted-foreground">Pick your team from the list.</span>
        ) : null}
      </p>
    </div>
  );
}

/** Step-by-step help for finding a team ID (the FPL app never shows it; the website's address bar does). */
export function FindIdGuide({ open = false }: { open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-border bg-background/40 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 font-medium [&::-webkit-details-marker]:hidden">
        How do I find my team ID?
        <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t border-border/60 px-3 py-3 text-muted-foreground">
        <p><b className="text-foreground">Easiest:</b> type your team name or your own name in the box. It finds teams in the overall top 10,000 and in mini-leagues with a Point Taken user.</p>
        <div>
          <p className="font-medium text-foreground">Otherwise, about a minute. Use a web browser, not the FPL app: the app never shows the ID.</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Open <b className="text-foreground">fantasy.premierleague.com</b> in your phone or computer&apos;s browser and log in.</li>
            <li>Tap <b className="text-foreground">Points</b> (on a phone, open the menu at the top first).</li>
            <li>Tap the address bar. It reads <span className="font-mono break-all text-foreground">fantasy.premierleague.com/entry/<b className="text-brand">1234567</b>/event/17</span>: the number after <span className="font-mono">/entry/</span> is your ID.</li>
            <li>Copy the whole address and paste it in the box. We pull the number out for you.</li>
          </ol>
        </div>
        <p><b className="text-foreground">Also works:</b> on the website open <b className="text-foreground">Leagues</b>, open any league and tap your team in the table. The address shows <span className="font-mono">/entry/</span> followed by your ID.</p>
      </div>
    </details>
  );
}
