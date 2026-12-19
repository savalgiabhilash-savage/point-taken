"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, FlaskConical, Play, Search, Settings, Sparkles, Tag, Target, X } from "lucide-react";
import { FEATURES, searchFeatures, type Feature } from "@/lib/command";
import { SECTIONS, inkMix, tint } from "@/lib/sections";
import { useOwner } from "@/lib/use-owner";
import { TurnedOff } from "@/components/my-tabs";
import { openWalkthrough } from "@/lib/walkthrough";

// The More page: search, the Model Lab, quick links, then every feature in the app grouped by tab. The list is the
// app search index (lib/command.ts), so a new feature shows up here by itself.

const GROUPS = [...SECTIONS.map((s) => ({ label: s.label, Icon: s.Icon, color: s.color })), { label: "Settings", Icon: Settings, color: "#7dd3fc" }];
const QUICK = [
  { href: "/guide", label: "Guide", desc: "What every number means", Icon: BookOpen },
  { href: "/accuracy", label: "Accuracy", desc: "How our picks really scored", Icon: Target },
  { href: "/pricing", label: "Pricing", desc: "Free vs Pro", Icon: Tag },
  { href: "/settings", label: "Settings", desc: "Team, style, alerts, theme", Icon: Settings },
];
const tile = "press flex min-h-[4.5rem] items-center gap-3 rounded-xl border border-border bg-card p-3 text-left hover:border-brand/60";

function Row({ f, full }: { f: Feature; full?: boolean }) {
  // Which page it sits on, when the name alone doesn't say (Captain pick → Transfers)
  const page = f.where.split(" › ").slice(full ? 0 : 1).join(" › ");
  return (
    <li>
      <Link href={f.href} className="group flex items-center gap-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="text-sm font-semibold group-hover:text-brand">{f.label}</span>
          {page && page !== f.label ? <span className="ml-2 text-xs text-muted-foreground">{page}</span> : null}
          <span className="mt-0.5 block text-sm text-muted-foreground">{f.desc}</span>
        </span>
        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-brand" />
      </Link>
    </li>
  );
}

export function MoreBoard() {
  const owner = useOwner();
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null); // phones: one group open at a time
  const hits = searchFeatures(q, owner);
  const typed = q.trim().length >= 2;
  const all = FEATURES.filter((f) => owner || !f.owner);

  return (
    <div className="mt-5 space-y-6">
      <div>
        <div data-tour="more-search" className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 focus-within:border-brand">
          <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search every feature"
            placeholder="What do you want to do?"
            className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none"
          />
          {q ? <button type="button" aria-label="Clear" onClick={() => setQ("")} className="grid size-9 place-items-center text-muted-foreground hover:text-foreground"><X className="size-4" /></button> : null}
        </div>
        {typed ? (
          <div className="mt-3 rounded-xl border border-border bg-card px-4 py-1" aria-live="polite">
            {hits.length ? (
              <ul className="divide-y divide-border/60">{hits.map((f) => <Row key={f.href + f.label} f={f} full />)}</ul>
            ) : (
              <p className="py-3 text-sm text-muted-foreground">No feature matches &ldquo;{q.trim()}&rdquo;. Looking for a player or club? Use the search at the top. For a question, use Ask AI (the chat button).</p>
            )}
          </div>
        ) : null}
      </div>

      {typed ? null : (
        <>
          <Link href="/lab" className="press group relative block overflow-hidden rounded-2xl border border-[#c084fc]/50 bg-[#c084fc]/10 p-5 hover:border-[#c084fc] sm:p-6">
            <span aria-hidden className="pointer-events-none absolute -right-10 -top-16 size-52 rounded-full bg-[#c084fc]/25 blur-3xl" />
            <span className="relative flex flex-wrap items-center gap-x-5 gap-y-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#c084fc]/25"><FlaskConical aria-hidden className="size-6" style={{ color: inkMix("#c084fc") }} /></span>
              <span className="min-w-0 flex-1 basis-60">
                <span className="flex items-center gap-2 font-display text-2xl sm:text-3xl">Model Lab <span className="rounded bg-[#c084fc] px-1.5 py-0.5 font-sans text-[11px] font-bold text-[#06132a]">PRO</span></span>
                <span className="mt-1 block text-sm text-muted-foreground">Build your own points model: 29 dials or 15 ready-made ones. Compare its plan with ours, test it on last season, then let it plan your team.</span>
              </span>
              <span className="inline-flex h-11 items-center gap-2 rounded-md bg-grad px-5 text-sm font-bold glow">Open the Lab <ArrowRight aria-hidden className="size-4" /></span>
            </span>
          </Link>

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
            {QUICK.map(({ href, label, desc, Icon }) => (
              <Link key={href} href={href} className={tile}>
                <Icon aria-hidden className="size-5 shrink-0 text-brand" />
                <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted-foreground">{desc}</span></span>
              </Link>
            ))}
            <Link href="/setup?step=tour" className={tile}>
              <Play aria-hidden className="size-5 shrink-0 text-brand" />
              <span className="min-w-0"><span className="block text-sm font-semibold">Take the tour</span><span className="block text-xs text-muted-foreground">A popup on each page shows what it&apos;s for</span></span>
            </Link>
            <button type="button" onClick={() => openWalkthrough("new")} className={tile}>
              <Sparkles aria-hidden className="size-5 shrink-0 text-brand" />
              <span className="min-w-0"><span className="block text-sm font-semibold">What&apos;s new</span><span className="block text-xs text-muted-foreground">The latest changes</span></span>
            </button>
          </div>

          <TurnedOff />

          <section>
            <h2 className="font-display text-xl sm:text-2xl">Every feature</h2>
            <p className="mt-1 text-sm text-muted-foreground">Plus Ask AI: the chat button at the bottom right of every screen, once you are logged in.</p>
            <div className="mt-3 gap-3 space-y-3 md:columns-2">
              {GROUPS.map(({ label, Icon, color }) => {
                const rows = all.filter((f) => f.where.split(" › ")[0] === label);
                const on = open === label;
                return (
                  <div key={label} className="break-inside-avoid rounded-xl border bg-card px-4 py-1" style={{ borderColor: tint(color, 0.35) }}>
                    <h3>
                      {/* A fold on phones; from md every group is open */}
                      <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : label)} className="flex min-h-12 w-full items-center gap-2 text-left font-display text-lg md:pointer-events-none" style={{ color: inkMix(color) }}>
                        <Icon aria-hidden className="size-5" /> {label}
                        <span className="ml-auto font-sans text-xs text-muted-foreground">{rows.length}</span>
                        <ChevronDown aria-hidden className={`size-4 text-muted-foreground transition-transform md:hidden ${on ? "rotate-180" : ""}`} />
                      </button>
                    </h3>
                    <ul className={`divide-y divide-border/60 border-t border-border/60 ${on ? "" : "hidden md:block"}`}>{rows.map((f) => <Row key={f.href + f.label} f={f} />)}</ul>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
