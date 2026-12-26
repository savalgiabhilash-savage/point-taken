"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FindIdGuide, TeamFinder } from "@/components/team-finder";

/** Rate my team's box (the /rate page and the landing page): team name, ID or link, then /rate/<id>. */
export function RateForm({ mine, glassClass = "lp-glass mt-6 p-5", inputClassName }: { mine?: number | null; glassClass?: string; inputClassName?: string }) {
  const router = useRouter();
  const [id, setId] = React.useState<number | null>(mine ?? null);
  const [tried, setTried] = React.useState(false);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (id) router.push(`/rate/${id}`);
    else setTried(true);
  };
  return (
    <div className={glassClass}>
      <form onSubmit={go} className="flex flex-col gap-2 text-left sm:flex-row sm:items-start">
        <label className="sr-only" htmlFor="rate-team">Your FPL team</label>
        <TeamFinder id="rate-team" initial={mine ? String(mine) : ""} onResolve={(v) => { setId(v); setTried(false); }} className="flex-1" inputClassName={inputClassName} />
        <button className="press bg-grad glow h-11 shrink-0 rounded-md px-5 text-sm font-semibold">Rate my team</button>
      </form>
      {tried ? <p role="alert" className="mt-1 text-left text-sm text-amber-700 dark:text-amber-300">Pick your team from the list, or paste your team ID or Points page link.</p> : null}
      <div className="mt-2 text-left"><FindIdGuide /></div>
    </div>
  );
}
