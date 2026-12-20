"use client";

import * as React from "react";
import { Check, Plus } from "lucide-react";
import { toast } from "@/components/toast";
import { OPTIONAL_PAGES, SECTIONS, inkMix, pagesOffFor, switchesOf } from "@/lib/sections";
import type { Goal, Need } from "@/lib/play-style";
import { savePagesOff, turnOn, usePagesOff } from "@/lib/use-pages";

const save = (next: string[]) => savePagesOff(next).catch((e: Error) => toast(e.message, "error"));

/** Settings → My tabs: switch any page on or off. Each tab's main page always stays. */
export function MyTabs({ goals, needs }: { goals: Goal[]; needs: Need[] }) {
  const off = usePagesOff();
  const btn = "min-h-10 rounded-md border border-border px-3 text-sm hover:border-brand/60 disabled:opacity-50";
  const match = pagesOffFor([...goals, ...needs]);
  return (
    <section id="my-tabs" className="scroll-mt-28 rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-lg">My tabs</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">• Turn off what you don&apos;t use. It stays in search and under More, and nothing is lost</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={!off.length} onClick={() => save([])}>Show everything</button>
        {needs.length ? <button type="button" className={btn} disabled={off.join() === match.join()} onClick={() => save(match)}>Only what I asked for</button> : null}
      </div>
      <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <div key={s.key}>
            <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: inkMix(s.color) }}><s.Icon aria-hidden className="size-4" />{s.label}</h3>
            <ul className="mt-1 divide-y divide-border/60">
              {switchesOf(s).map((p) => {
                const on = !off.includes(p.href);
                return (
                  <li key={p.href} className="flex min-h-11 items-center justify-between gap-3 text-sm">
                    {p.label}
                    {p.needs ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={p.label}
                        onClick={() => save(on ? [...off, p.href] : off.filter((h) => h !== p.href))}
                        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors after:absolute after:-inset-2 ${on ? "border-transparent bg-brand" : "border-border bg-muted"}`}
                      >
                        <span className={`absolute left-0.5 top-1/2 size-[22px] -translate-y-1/2 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
                      </button>
                    ) : <span className="text-xs text-muted-foreground">Always on</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The interview's last step: the tabs its answers lead to, each page a tap to add or remove before saving. */
export function TabsPreview({ off, onChange }: { off: string[]; onChange: (off: string[]) => void }) {
  return (
    <div className="mt-2 space-y-3">
      {SECTIONS.map((s) => (
        <div key={s.key}>
          <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: inkMix(s.color) }}><s.Icon aria-hidden className="size-3.5" />{s.label}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {switchesOf(s).map((p) => {
              const on = !off.includes(p.href);
              if (!p.needs) return <span key={p.href} className="inline-flex min-h-10 items-center rounded-md bg-muted px-3 text-sm font-semibold">{p.label}</span>;
              return (
                <button
                  key={p.href}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(on ? [...off, p.href] : off.filter((h) => h !== p.href))}
                  className={`press inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-sm ${on ? "border-brand bg-brand-soft font-semibold" : "border-dashed border-border text-muted-foreground"}`}
                >
                  {on ? <Check aria-hidden className="size-4 text-brand" /> : <Plus aria-hidden className="size-4" />}{p.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** More: the pages that are turned off, each back with one tap. */
export function TurnedOff() {
  const off = usePagesOff();
  const pages = OPTIONAL_PAGES.filter((p) => off.includes(p.href));
  if (!pages.length) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-display text-lg">Not in your tabs</h2>
      <p className="text-sm text-muted-foreground">Tap one to add it back. You can still open all of them from the list below.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {pages.map((p) => <AddTab key={p.href} href={p.href} label={p.label} />)}
      </div>
    </section>
  );
}

/** Turn one page back on. `text` replaces the page's name on the button. */
export function AddTab({ href, label, text }: { href: string; label: string; text?: string }) {
  return (
    <button
      type="button"
      onClick={() => turnOn(href).then(() => toast(`${label} is back in your tabs`, "success"), (e: Error) => toast(e.message, "error"))}
      className="press inline-flex min-h-10 items-center gap-1.5 rounded-md border border-brand/50 px-3 text-sm font-semibold hover:bg-brand/10"
    >
      <Plus aria-hidden className="size-4 text-brand" />{text ?? label}
    </button>
  );
}
