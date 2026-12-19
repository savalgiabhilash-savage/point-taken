"use client";

import { Notes } from "@/components/notes";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { LeaguePicker } from "@/components/league-picker";
import { toast } from "@/components/toast";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MyTabs } from "@/components/my-tabs";
import { OPTIONAL_PAGES, pagesOffFor } from "@/lib/sections";
import { savePagesOff, usePagesOff } from "@/lib/use-pages";
import { DIALS, GOALS, QUIZ, RISK, STYLE_REPLAY, asDials, asGoals, asLeagues, asRisk, dialsKey, recommendStyle, savedCustom, scoreQuiz, styleBlurb, styleLabel, styleOf, type Dial, type DialValue, type Dials, type Goal, type Risk, type Style } from "@/lib/play-style";

const LEAGUES_DO = "Your plan stays on the most expected points, which wins mini-leagues most often. Your leagues decide what Rivals shows you.";

export async function savePlayStyle(body: { risk?: Style; dials?: Dials; goals?: Goal[]; quiz?: boolean; leagues?: number[] }) {
  const res = await fetch("/api/play-style", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; replanning?: boolean };
  if (!res.ok) throw new Error(data.error ?? "Couldn't save");
  return data;
}

const fmt = (n: number) => n.toLocaleString("en-GB");

/** Asked before any style change that re-makes the plan, since players in the plan can change. */
function ConfirmStyle({ from, to, busy, onYes, onNo }: { from: Style; to: Style; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-label="Confirm style change" className="mt-2 w-full rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-xs">
      <p className="text-sm font-semibold">
        {from === to ? "Save your new custom mix?" : `Switch from ${styleLabel(from)} to ${styleLabel(to)}?`}
      </p>
      <ul className="mt-1 space-y-0.5 text-muted-foreground">
        <li>• Your plan is re-made: transfers, captain and any Free Hit team can change</li>
        {from === "custom" && to !== "custom" ? <li>• Your custom mix is kept: switch back to it any time</li> : null}
      </ul>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="press rounded-md bg-grad px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-60">
          {busy ? "Saving…" : "Switch and re-plan"}
        </button>
        <button type="button" onClick={onNo} disabled={busy} className="rounded-md border border-border px-3 py-1.5 text-xs">
          Keep {styleLabel(from)}
        </button>
      </div>
    </div>
  );
}

/** The app's style recommendation: the preset that scored most in season replays, how the user's style compares,
 *  and a switch. Advice only: nothing changes until the user confirms. `dials` = the style being judged (saved,
 *  or the quiz result before saving); `compact` hides the switch (the quiz shows its own buttons). */
export function StyleRecommendation({ dials, compact, onSwitched }: { dials: Dials; compact?: boolean; onSwitched?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [keptNow, setKeptNow] = React.useState(false);
  const r = recommendStyle(dials);
  const s = styleOf(dials);
  const p = STYLE_REPLAY.presets;
  const key = `style-reco-kept:${dialsKey(dials)}`;
  // "Keep mine" is remembered per style on this device (read without an effect; false on the server).
  const kept = React.useSyncExternalStore(
    () => () => {},
    () => { try { return localStorage.getItem(key) === "1"; } catch { return false; } },
    () => false,
  );
  if (!compact && (kept || keptNow)) return null;
  const onIt = s === r.best;
  const all = (Object.keys(p) as Risk[]).sort((a, b) => p[b] - p[a]).map((k) => `${RISK[k].label} ${fmt(p[k])}`).join(" · ");
  const use = async () => {
    setBusy(true);
    try {
      const res = await savePlayStyle({ risk: r.best });
      toast(res.replanning ? `Switched to ${RISK[r.best].label} · re-planning (~1–2 min)` : `Switched to ${RISK[r.best].label}`, "success");
      onSwitched?.();
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't switch", "error");
    }
    setBusy(false);
    setAsking(false);
  };
  return (
    <div className={`mt-3 rounded-lg border p-3 text-xs ${onIt ? "border-emerald-500/30 bg-emerald-500/5" : "border-sky-400/30 bg-sky-400/5"}`}>
      <p className="text-sm">
        Recommended: <b>{RISK[r.best].label}</b>
        {onIt ? <span className="text-muted-foreground"> (you&apos;re on it)</span> : null}
      </p>
      <Notes label="Why" className="mt-1"><ul>
        <li>• Most points in {STYLE_REPLAY.basis}: {all}</li>
        {!onIt && r.gap != null ? (
          <li>• {s === "custom" ? "Your custom mix" : `${styleLabel(s)}`} scored {fmt(r.mine!)}: {fmt(r.gap)} fewer ({(r.gap / 4).toFixed(0)} a season)</li>
        ) : null}
        {!onIt && r.gap == null ? <li>• Your custom mix hasn&apos;t been replayed yet; the presets above have</li> : null}
        <li>• A style still never costs more than 0.5 expected points a gameweek (points first); it&apos;s your choice</li>
      </ul></Notes>
      {!onIt && !compact && asking ? (
        <ConfirmStyle from={s} to={r.best} busy={busy} onYes={use} onNo={() => setAsking(false)} />
      ) : !onIt && !compact ? (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setAsking(true)} disabled={busy} className="press rounded-md bg-grad px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-60">
            Use {RISK[r.best].label}
          </button>
          <button
            type="button"
            onClick={() => {
              try { localStorage.setItem(key, "1"); } catch { /* storage blocked: hide for this visit */ }
              setKeptNow(true);
            }}
            className="rounded-md border border-border px-3 py-1.5 text-xs"
          >
            Keep mine
          </button>
        </div>
      ) : null}
    </div>
  );
}

const ALL_GOALS = Object.keys(GOALS) as Goal[];
const goalNames = (goals: Goal[]) => goals.map((g) => GOALS[g].label).join(" · ");

/** Tick any number of goals; the mini-league one asks which leagues. */
function GoalPicker({ value, onChange, leagues, onLeagues, disabled }: { value: Goal[]; onChange: (g: Goal[]) => void; leagues: number[]; onLeagues: (l: number[]) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-1.5">
      {ALL_GOALS.map((g) => {
        const on = value.includes(g);
        return (
          <React.Fragment key={g}>
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={disabled}
              onClick={() => onChange(ALL_GOALS.filter((k) => (k === g ? !on : value.includes(k))))}
              className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm ${on ? "border-sky-400/60 bg-sky-500/15 font-semibold" : "border-border/70 hover:border-sky-400/60 hover:bg-sky-400/5"}`}
            >
              <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded border ${on ? "border-transparent bg-brand text-[#06132a]" : "border-border"}`}>{on ? <Check className="size-4" /> : null}</span>
              {GOALS[g].label}
            </button>
            {g === "mini_league" && on ? (
              <div className="mb-1 ml-3 border-l border-border pl-4">
                <p className="mb-1.5 text-xs text-muted-foreground">Which ones? {LEAGUES_DO}</p>
                <LeaguePicker value={leagues} onChange={onLeagues} disabled={disabled} />
              </div>
            ) : null}
          </React.Fragment>
        );
      })}
    </div>
  );
}

const STEPS = QUIZ.length + 2; // goals, the four style questions, how much to show

/** The interview, one question at a time, then the result. */
export function PlayStyleQuiz({ style, goals, leagues, done, autoStart, onSaved }: { style: Style; goals: Goal[]; leagues: number[]; done: boolean; autoStart?: boolean; onSaved?: () => void }) {
  const router = useRouter();
  const [step, setStep] = React.useState<number | null>(autoStart ? 0 : null); // null = not started
  const [picked, setPicked] = React.useState<Goal[]>(goals);
  const [chosen, setChosen] = React.useState<number[]>(leagues);
  const [answers, setAnswers] = React.useState<number[]>([]);
  const [simple, setSimple] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const dials = scoreQuiz(answers);
      const r = await savePlayStyle({ dials, goals: picked, quiz: true, ...(picked.includes("mini_league") ? { leagues: chosen } : {}) });
      await savePagesOff(simple ? pagesOffFor(picked) : []);
      toast(r.replanning ? `Saved · re-planning as ${styleLabel(styleOf(dials))} (~1–2 min)` : "Saved", "success");
      setStep(null);
      setAnswers([]);
      onSaved?.();
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    }
    setBusy(false);
  };

  if (step === null) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="space-y-0.5 text-sm">
          <li>
            • Style: <b>{styleLabel(style)}</b> <span className="text-muted-foreground">({styleBlurb(style)})</span>
          </li>
          <li>
            • Goals: <b>{goalNames(goals) || "not set"}</b>
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setStep(0)}
          className={done ? "rounded-md border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground" : "press rounded-md bg-grad px-3 py-2 text-xs font-bold uppercase tracking-wide"}
        >
          {done ? "Answer again (optional)" : "Answer 6 questions"}
        </button>
      </div>
    );
  }

  if (step === STEPS) {
    const dials = scoreQuiz(answers);
    const hide = simple ? OPTIONAL_PAGES.filter((p) => pagesOffFor(picked).includes(p.href)) : [];
    return (
      <div>
        <p className="text-sm">
          Your style: <b className="text-sky-700 dark:text-sky-300">{styleLabel(styleOf(dials))}</b>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">• {styleBlurb(styleOf(dials))}</p>
        <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          {DIALS.map((d) => (
            <li key={d.key}>• {d.label}: <span className="text-foreground">{d.options[dials[d.key] + 1]}</span></li>
          ))}
        </ul>
        <p className="mt-3 text-sm">Your goals: <b>{goalNames(picked)}</b></p>
        <p className="mt-1 text-xs text-muted-foreground">
          • {hide.length ? <>Left out of your tabs: <span className="text-foreground">{hide.map((p) => p.label).join(", ")}</span>. They stay under More, and you can turn them on in Settings</> : "Every page is in your tabs"}
        </p>
        <StyleRecommendation dials={dials} compact />
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={save} disabled={busy} className="press min-h-11 rounded-md bg-grad px-4 text-xs font-bold uppercase tracking-wide disabled:opacity-60">
            {busy ? "Saving…" : "Use this"}
          </button>
          <button type="button" onClick={() => { setStep(0); setAnswers([]); }} className="min-h-11 rounded-md border border-border px-3 text-xs">
            Start again
          </button>
        </div>
      </div>
    );
  }

  const option = "min-h-11 rounded-lg border border-border/70 px-3 py-2 text-left text-sm hover:border-sky-400/60 hover:bg-sky-400/5";
  const q = QUIZ[step - 1]; // undefined on the first and last questions
  return (
    <div>
      <div className="mb-2 flex gap-1" aria-hidden>
        {Array.from({ length: STEPS }, (_, i) => (
          <span key={i} className={`h-1 flex-1 rounded ${i <= step ? "bg-sky-400" : "bg-border"}`} />
        ))}
      </div>
      {step === 0 ? (
        <>
          <p className="text-sm font-semibold">What do you want help with?</p>
          <p className="mb-2 text-xs text-muted-foreground">Pick all that apply</p>
          <GoalPicker value={picked} onChange={setPicked} leagues={chosen} onLeagues={setChosen} />
          <button type="button" disabled={!picked.length} onClick={() => setStep(1)} className="press mt-3 min-h-11 w-full rounded-md bg-grad px-5 text-sm font-bold uppercase tracking-wide disabled:opacity-50 sm:w-auto">Next</button>
        </>
      ) : q ? (
        <>
          <p className="text-sm font-semibold">{q.q}</p>
          <div className="mt-2 grid gap-1.5">
            {q.options.map((o, i) => (
              <button key={o.label} type="button" onClick={() => { setAnswers([...answers.slice(0, step - 1), i]); setStep(step + 1); }} className={option}>{o.label}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold">How much of the app do you want to see?</p>
          <div className="mt-2 grid gap-1.5">
            {[
              { v: true, label: "Keep it simple", what: "Only the pages your goals need. The rest stays in search and under More" },
              { v: false, label: "Show me everything", what: "Every page in the tabs" },
            ].map((o) => (
              <button key={o.label} type="button" onClick={() => { setSimple(o.v); setStep(STEPS); }} className={option}>
                <b>{o.label}</b><span className="block text-xs text-muted-foreground">{o.what}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {step > 0 ? (
        <button type="button" onClick={() => setStep(step - 1)} className="mt-2 min-h-9 text-xs text-muted-foreground hover:text-foreground">
          ← Back
        </button>
      ) : null}
    </div>
  );
}

/** Safe · Balanced · Bold · Custom switch (Transfers, Settings). A preset sets all four dials; Custom goes back to the
 *  user's own mix (`custom`), which is kept while a preset is in use. Without one, Custom links to the dials.
 *  A tap asks first; confirming saves and re-plans, and onChanged lets the caller follow the run. */
export function RiskSwitch({ value, custom, disabled, onChanged }: { value: Style; custom: Dials | null; disabled?: boolean; onChanged: (s: Style) => void }) {
  const [cur, setCur] = React.useState<Style>(value);
  React.useEffect(() => setCur(value), [value]);
  const [ask, setAsk] = React.useState<Style | null>(null);
  const [saving, setSaving] = React.useState(false);
  const confirm = async (r: Style) => {
    setSaving(true);
    try {
      await savePlayStyle({ risk: r });
      setCur(r);
      onChanged(r);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    }
    setSaving(false);
    setAsk(null);
  };
  return (
    <>
    <div role="radiogroup" aria-label="Risk profile" className="inline-flex rounded-lg border border-border p-0.5">
      {([...Object.keys(RISK), ...(custom ? ["custom"] : [])] as Style[]).map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={cur === r}
          title={styleBlurb(r)}
          disabled={disabled}
          onClick={() => setAsk(r === cur ? null : r)}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
            cur === r ? "bg-sky-500/20 text-sky-800 dark:text-sky-200" : ask === r ? "text-foreground ring-1 ring-amber-400/60" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {styleLabel(r)}
        </button>
      ))}
      {custom ? null : (
        <Link href="/settings#play-style" title="Set up your own mix" className="rounded-md px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          Custom
        </Link>
      )}
    </div>
    {ask && !disabled ? <ConfirmStyle from={cur} to={ask} busy={saving} onYes={() => confirm(ask)} onNo={() => setAsk(null)} /> : null}
    </>
  );
}

/** Settings: the four dials (one per quiz answer), each −1 / 0 / +1. Taps only set up the mix; confirming saves it and
 *  re-plans once. */
function DialsEditor({ dials, onSaved }: { dials: Dials; onSaved: () => void }) {
  const [cur, setCur] = React.useState<Dials>(dials);
  const [busy, setBusy] = React.useState(false);
  const changed = dialsKey(cur) !== dialsKey(dials);
  const pick = (key: Dial, v: DialValue) => setCur({ ...cur, [key]: v });
  const save = async () => {
    setBusy(true);
    try {
      const r = await savePlayStyle({ dials: cur });
      toast(r.replanning ? `Saved · re-planning as ${styleLabel(styleOf(cur))} (~1–2 min)` : "Saved", "success");
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    }
    setBusy(false);
  };
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <h3 className="text-sm font-semibold">Fine-tune</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">• Each dial starts from your interview answer; change any of them, then save to re-make your plan</p>
      <div className="mt-2 space-y-2.5">
        {DIALS.map((d) => (
          <div key={d.key}>
            <div className="text-xs">
              <span className="font-semibold">{d.label}</span> <span className="text-muted-foreground">· {d.what}</span>
            </div>
            <div role="radiogroup" aria-label={d.label} className="mt-1 grid grid-cols-3 gap-1">
              {d.options.map((label, i) => {
                const v = (i - 1) as DialValue;
                return (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={cur[d.key] === v}
                    disabled={busy}
                    onClick={() => pick(d.key, v)}
                    className={`min-w-0 rounded-md border px-2 py-1.5 text-xs leading-tight disabled:opacity-60 ${
                      cur[d.key] === v ? "border-sky-400/60 bg-sky-500/15 font-semibold text-sky-800 dark:text-sky-100" : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {changed ? <ConfirmStyle from={styleOf(dials)} to={styleOf(cur)} busy={busy} onYes={save} onNo={() => setCur(dials)} /> : null}
    </div>
  );
}

/** My Team: shortcuts for the user's goals, or (until the interview is done) a dismissible prompt. */
export function GoalStrip({ goals, quizDone }: { goals: Goal[]; quizDone: boolean }) {
  const [hidden, setHidden] = React.useState(false);
  React.useEffect(() => {
    try {
      setHidden(localStorage.getItem("style-prompt-dismissed") === "1");
    } catch {
      // storage blocked: show the prompt
    }
  }, []);
  if (goals.length) {
    // One goal: both its links. Several: the main link of each, without repeats.
    const links = goals.length === 1 ? GOALS[goals[0]].links : goals.map((g) => GOALS[g].links[0]).filter((l, i, all) => all.findIndex((x) => x.href === l.href) === i);
    return (
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{goals.length === 1 ? "Your goal" : "For your goals"}</span>
        {goals.length === 1 ? <span className="font-semibold">{GOALS[goals[0]].label}</span> : null}
        <span className="flex flex-wrap gap-1.5">
          {links.map((l) => (
            <Link key={l.href + l.label} href={l.href} className="rounded-md border border-sky-500/40 px-2 py-0.5 text-xs text-sky-800 dark:text-sky-200 hover:bg-sky-500/10">
              {l.label} →
            </Link>
          ))}
        </span>
        <Link href="/settings#play-style" className="ml-auto text-xs text-muted-foreground hover:text-foreground">
          Change
        </Link>
      </div>
    );
  }
  if (quizDone || hidden) return null;
  return (
    <div className="mt-5 flex items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 px-4 py-2.5 text-sm">
      <span className="flex-1">
        • Tell us your goals and play style: 6 quick questions, and your advice and tabs follow
      </span>
      <Link href="/settings#play-style" className="press rounded-md bg-grad px-3 py-1.5 text-xs font-bold uppercase tracking-wide">
        Start
      </Link>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem("style-prompt-dismissed", "1");
          } catch {
            // ignore
          }
        }}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Settings: the goals, changeable without the interview, and which mini-leagues to win. A new goal brings its pages
 *  back to the tabs; nothing is turned off here. */
function GoalEditor({ goals, leagues, onSaved }: { goals: Goal[]; leagues: number[]; onSaved: () => void }) {
  const [cur, setCur] = React.useState<Goal[]>(goals);
  const [chosen, setChosen] = React.useState<number[]>(leagues);
  const [busy, setBusy] = React.useState(false);
  const off = usePagesOff();
  const mini = cur.includes("mini_league");
  const same = cur.join() === goals.join() && (!mini || asLeagues(chosen).join() === leagues.join());
  const save = async () => {
    setBusy(true);
    try {
      await savePlayStyle({ goals: cur, ...(mini ? { leagues: chosen } : {}) });
      const added = cur.filter((g) => !goals.includes(g));
      const keepOff = off.filter((h) => pagesOffFor(added).includes(h));
      if (keepOff.length < off.length) await savePagesOff(keepOff);
      toast("Saved", "success");
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    }
    setBusy(false);
  };
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <h3 className="mb-1.5 text-sm font-semibold">Goals</h3>
      <GoalPicker value={cur} onChange={setCur} leagues={chosen} onLeagues={setChosen} disabled={busy} />
      {same ? null : (
        <button type="button" onClick={save} disabled={busy} className="press mt-3 min-h-11 rounded-md bg-grad px-4 text-xs font-bold uppercase tracking-wide disabled:opacity-60">
          {busy ? "Saving…" : "Save goals"}
        </button>
      )}
    </div>
  );
}

/** Settings → Play style (style, goals, the interview) and My tabs. */
export function PlayStyleSection({ userId }: { userId: string }) {
  const [p, setP] = React.useState<{ dials: Dials; custom: Dials | null; goals: Goal[]; leagues: number[]; quizDone: boolean } | null>(null);
  const load = React.useCallback(async () => {
    const { data } = await createBrowserSupabase().from("profiles").select("*").eq("id", userId).maybeSingle();
    const risk = asRisk(data?.risk);
    setP({ dials: asDials(data?.style_dials, risk), custom: savedCustom(data?.style_dials, risk), goals: asGoals(data?.goal, data?.style_dials), leagues: asLeagues(data?.style_dials), quizDone: !!data?.quiz_done_at });
  }, [userId]);
  React.useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
    <section id="play-style" className="mt-6 scroll-mt-28 rounded-3xl border border-border bg-card p-5">
      <h2 className="font-display text-lg">Play style</h2>
      <Notes className="mb-2"><ul>
        <li>• Sets how bold the Optimizer&apos;s transfers, captain and chips are, and the shortcuts on My Team</li>
        <li>• Safe, Balanced and Bold set all four dials at once; Custom is your own mix and is kept when you switch away</li>
        <li>• The interview sets your goals, the four dials and your tabs; you only need it once</li>
      </ul></Notes>
      {p ? (
        <>
          <PlayStyleQuiz style={styleOf(p.dials)} goals={p.goals} leagues={p.leagues} done={p.quizDone} onSaved={load} />
          <GoalEditor key={`${p.goals}${p.leagues}`} goals={p.goals} leagues={p.leagues} onSaved={load} />
          <div className="mt-3">
            <RiskSwitch
              value={styleOf(p.dials)}
              custom={p.custom}
              onChanged={(s) => { toast(`Switched to ${styleLabel(s)} · re-planning (~1–2 min)`, "success"); void load(); }}
            />
          </div>
          <StyleRecommendation dials={p.dials} onSwitched={load} />
          <DialsEditor key={JSON.stringify(p.dials)} dials={p.dials} onSaved={load} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </section>
    {p ? <MyTabs goals={p.goals} /> : null}
    </>
  );
}
