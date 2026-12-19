"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell, Brain, Check, ChevronDown, Loader2 } from "lucide-react";
import { LogoMark } from "@/components/nav";
import { PlayStyleQuiz } from "@/components/play-style";
import { TeamUpload } from "@/components/team-upload";
import { asDials, asGoal, asLeagues, asRisk, styleOf, type Goal, type Style } from "@/lib/play-style";
import { SECTIONS } from "@/lib/sections";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { LATEST_RELEASE, SETUP_SEEN, TAB_TOUR, openWalkthrough } from "@/lib/walkthrough";

// First-time setup (PT-26): connect a team, answer the interview, see where things are. Every step can be skipped,
// and leaving halfway is fine: the "Finish setting up" card (walkthrough.tsx) returns to the first step not done.

const STEPS = ["Your team", "Your style", "The tour"];
const primary = "press inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-grad px-5 text-sm font-bold uppercase tracking-wide hover:brightness-110 disabled:opacity-60";
const quiet = "inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-60";

/** The team ID from a pasted FPL link, or the number itself. */
export function teamId(text: string): number | null {
  const m = text.match(/entry\/(\d+)/) ?? text.trim().match(/^(\d+)$/);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

type State = { userId: string | null; team: number | null; style: Style; goal: Goal | null; leagues: number[]; quizDone: boolean };

export function Setup({ tourOnly }: { tourOnly: boolean }) {
  const router = useRouter();
  const [s, setS] = React.useState<State | null>(null);
  const [step, setStep] = React.useState(0);

  React.useEffect(() => {
    (async () => {
      const sb = createBrowserSupabase();
      const { data } = await sb.auth.getUser();
      const u = data.user;
      if (!u) {
        if (!tourOnly) return router.replace("/login");
        return setS({ userId: null, team: null, style: "balanced", goal: null, leagues: [], quizDone: false });
      }
      const { data: p } = await sb.from("profiles").select("*").eq("id", u.id).maybeSingle();
      const team = (p?.fpl_entry_id as number | null) ?? null, quizDone = !!p?.quiz_done_at;
      if (!tourOnly && !u.user_metadata?.onboarded) {
        try { sessionStorage.setItem(SETUP_SEEN, "1"); } catch {}
        openWalkthrough("pending");
      }
      setS({ userId: u.id, team, style: styleOf(asDials(p?.style_dials, asRisk(p?.risk))), goal: asGoal(p?.goal), leagues: asLeagues(p?.style_dials), quizDone });
      setStep(!team ? 0 : !quizDone ? 1 : 2);
    })();
  }, [router, tourOnly]);

  const finish = async () => {
    if (s?.userId && !tourOnly) {
      try { await createBrowserSupabase().auth.updateUser({ data: { onboarded: true, seen_release: LATEST_RELEASE } }); } catch {}
      openWalkthrough("done");
    }
    router.push("/team");
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 py-5 sm:px-6 sm:py-10">
      <header className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5 font-display text-lg"><LogoMark className="size-8" />{tourOnly ? "The tour" : "Set up"}</span>
        {tourOnly
          ? <button type="button" onClick={() => (window.history.length > 1 ? router.back() : router.push("/more"))} className={quiet}>Close</button>
          : <button type="button" onClick={finish} disabled={!s} className={quiet}>Skip setup</button>}
      </header>

      {tourOnly ? null : (
        <ol className="mt-5 grid grid-cols-3 gap-2" aria-label="Setup steps">
          {STEPS.map((label, i) => {
            const done = i === 0 ? s?.team != null : i === 1 ? !!s?.quizDone : false;
            return (
              <li key={label}>
                <button type="button" disabled={!s} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className="w-full py-1 text-left">
                  <span className={`block h-1.5 rounded-full ${i === step ? "bg-brand" : done ? "bg-brand/50" : "bg-muted"}`} />
                  <span className={`mt-1.5 flex items-center gap-1 text-xs ${i === step ? "font-semibold" : "text-muted-foreground"}`}>
                    {done ? <Check aria-label="Done" className="size-3.5 shrink-0 text-brand" /> : null}{i + 1}. {label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-6 flex-1">
        {!s ? <p className="text-sm text-muted-foreground">Loading…</p>
          : tourOnly ? <Tour />
          : step === 0 ? <TeamStep s={s} onTeam={(team) => setS({ ...s, team })} onNext={() => setStep(1)} />
          : step === 1 ? (
            <section>
              <h1 className="font-display text-3xl">How do you like to play?</h1>
              <p className="mt-2 text-muted-foreground">Five quick questions. Your answers set how bold your transfers, captain and chips are. Change them any time in Settings.</p>
              <div className="mt-5 rounded-2xl border border-border bg-card p-4 sm:p-5">
                <PlayStyleQuiz autoStart={!s.quizDone} style={s.style} goal={s.goal} leagues={s.leagues} done={s.quizDone} onSaved={() => { setS({ ...s, quizDone: true }); setStep(2); }} />
              </div>
              <div className="mt-4 flex items-center justify-between">
                <button type="button" onClick={() => setStep(0)} className={quiet}><ArrowLeft className="mr-1 size-4" />Back</button>
                {s.quizDone
                  ? <button type="button" onClick={() => setStep(2)} className={primary}>Next</button>
                  : <button type="button" onClick={() => setStep(2)} className={quiet}>Skip: use Balanced</button>}
              </div>
            </section>
          ) : (
            <>
              <Tour />
              <div className="mt-5 flex items-center justify-between">
                <button type="button" onClick={() => setStep(1)} className={quiet}><ArrowLeft className="mr-1 size-4" />Back</button>
                <button type="button" onClick={finish} className={primary}>Go to My Team</button>
              </div>
            </>
          )}
      </div>
    </main>
  );
}

function TeamStep({ s, onTeam, onNext }: { s: State; onTeam: (id: number | null) => void; onNext: () => void }) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false); // squad read from a screenshot

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = teamId(text);
    if (!id) return setErr("That doesn't look like a team ID. Paste the link to your Points page, or just the number in it.");
    setBusy(true);
    setErr(null);
    try {
      const save = async (fpl_entry_id: number | null) => {
        const { error } = await createBrowserSupabase().from("profiles").upsert({ id: s.userId, fpl_entry_id, updated_at: new Date().toISOString() });
        if (error) throw new Error(error.message);
      };
      await save(id);
      const res = await fetch("/api/sync", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (/entry\/\d+\/ → 404/.test(data.error ?? "")) {
        await save(s.team); // no such team: keep what was there before
        setErr(`FPL has no team with the ID ${id}. Check the number in your link.`);
      } else {
        setMsg(res.ok ? (data.message ?? "Connected.") : "Your ID is saved, but FPL isn't answering right now. Your team will load on its own within 2 hours.");
        setEditing(false);
        onTeam(id);
      }
    } catch {
      setErr("Couldn't connect just now. Please try again.");
    }
    setBusy(false);
  };

  if (s.team != null && !editing) {
    return (
      <section>
        <h1 className="font-display text-3xl">Your team is connected</h1>
        <div className="mt-4 flex gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
          <Check className="mt-0.5 size-5 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
          <div>
            <p>{msg ?? `Team ID ${s.team}.`}</p>
            <p className="mt-1 text-muted-foreground">It stays up to date on its own, every 2 hours.{msg ? " Your first plan is being made now and takes a minute or two." : ""}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <button type="button" onClick={() => { setEditing(true); setText(""); }} className={quiet}>Not your team? Change it</button>
          <button type="button" onClick={onNext} className={primary}>Next</button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1 className="font-display text-3xl">Connect your FPL team</h1>
      <p className="mt-2 text-muted-foreground">So every transfer, captain and chip call is for your squad. No FPL password needed.</p>
      <form onSubmit={connect} className="mt-5 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <label htmlFor="setup-team" className="text-sm font-semibold">Your team link or ID</label>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            id="setup-team"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Link or number"
            autoComplete="off"
            className="h-11 min-w-0 flex-1 basis-48 rounded-xl border border-border bg-background px-4 text-base outline-none focus:border-brand/60"
          />
          <button type="submit" disabled={busy || !text.trim()} className={`${primary} flex-1 sm:flex-none`}>
            {busy ? <><Loader2 className="size-4 animate-spin" aria-hidden />Connecting…</> : "Connect"}
          </button>
        </div>
        {err ? <p role="alert" className="mt-2 text-sm text-amber-700 dark:text-amber-300">{err}</p> : null}
        <div className="mt-4 text-sm">
          <p className="font-semibold">Where to find it</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted-foreground">
            <li>Log in to the FPL website in a browser (not the FPL app)</li>
            <li>Tap <b>Points</b></li>
            <li>Copy the page&apos;s address. The number after <b>/entry/</b> is your ID</li>
          </ol>
        </div>
      </form>
      <details className="group mt-3 rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm [&::-webkit-details-marker]:hidden">
          No ID to hand? Use a screenshot of your team
          <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="border-t border-border/60 px-4 py-3">
          <TeamUpload note="All 15 players, with the captain and bench showing. Add your ID later in Settings to keep it up to date." onLoaded={() => setLoaded(true)} />
        </div>
      </details>
      <div className="mt-4 flex items-center justify-end">
        {editing
          ? <button type="button" onClick={() => setEditing(false)} className={quiet}>Keep my current team</button>
          : <button type="button" onClick={onNext} className={loaded ? primary : quiet}>{loaded ? "Next" : "Skip for now"}</button>}
      </div>
    </section>
  );
}

/** One screen: what each tab is for, then Ask AI and alerts. */
function Tour() {
  const row = "flex gap-3 px-4 py-3";
  return (
    <section>
      <h1 className="font-display text-3xl">Where everything is</h1>
      <p className="mt-2 text-muted-foreground">Five tabs, one for each job. You can open this again from More.</p>
      <ul className="mt-5 divide-y divide-border/60 rounded-2xl border border-border bg-card">
        {SECTIONS.map((t) => (
          <li key={t.key} className={row}>
            <t.Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
            <div><p className="font-semibold">{t.label}</p><p className="text-sm text-muted-foreground">{TAB_TOUR[t.key]}</p></div>
          </li>
        ))}
        <li className={row}>
          <Brain aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
          <div><p className="font-semibold">Ask AI</p><p className="text-sm text-muted-foreground">The round button, bottom right. Ask about captains, hits or chips; it answers from the app&apos;s own numbers.</p></div>
        </li>
        <li className={row}>
          <Bell aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
          <div><p className="font-semibold">Alerts</p><p className="text-sm text-muted-foreground">Deadlines, injuries and changes to your plan. <Link href="/settings#notifications" className="font-semibold text-brand hover:underline">Turn them on in Settings</Link></p></div>
        </li>
      </ul>
    </section>
  );
}
