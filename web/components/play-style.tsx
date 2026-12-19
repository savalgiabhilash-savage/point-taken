"use client";

import { Notes } from "@/components/notes";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { toast } from "@/components/toast";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { DIALS, GOALS, QUIZ, RISK, STYLE_REPLAY, asDials, asGoal, asRisk, dialsKey, recommendStyle, scoreQuiz, styleBlurb, styleLabel, styleOf, type Dial, type DialValue, type Dials, type Goal, type Risk, type Style } from "@/lib/play-style";

export async function savePlayStyle(body: { risk?: Risk; dials?: Dials; goal?: Goal | null; quiz?: boolean }) {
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

/** Asked before any style change that re-makes the plan: players in the plan can change, and a custom mix is lost
 *  when a preset replaces it. */
function ConfirmStyle({ from, to, busy, onYes, onNo }: { from: Style; to: Style; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-label="Confirm style change" className="mt-2 w-full rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-xs">
      <p className="text-sm font-semibold">
        {from === to ? "Save your new custom mix?" : `Switch from ${styleLabel(from)} to ${styleLabel(to)}?`}
      </p>
      <ul className="mt-1 space-y-0.5 text-muted-foreground">
        <li>• Your plan is re-made: transfers, captain and any Free Hit team can change</li>
        {from === "custom" && to !== "custom" ? <li>• It replaces all four of your custom dials</li> : null}
      </ul>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="press rounded-md bg-grad px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40">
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
          <button type="button" onClick={() => setAsking(true)} disabled={busy} className="press rounded-md bg-grad px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40">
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

/** The 5-question quiz, one question at a time, then the result. */
export function PlayStyleQuiz({ style, goal, onSaved }: { style: Style; goal: Goal | null; onSaved?: () => void }) {
  const router = useRouter();
  const [step, setStep] = React.useState<number | null>(null); // null = not started
  const [answers, setAnswers] = React.useState<number[]>([]);
  const [busy, setBusy] = React.useState(false);
  const result = answers.length === QUIZ.length ? scoreQuiz(answers) : null;

  const save = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const r = await savePlayStyle({ dials: result.dials, goal: result.goal, quiz: true });
      toast(r.replanning ? `Saved · re-planning as ${styleLabel(styleOf(result.dials))} (~1–2 min)` : "Play style saved", "success");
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
            • Goal: <b>{goal ? GOALS[goal].label : "not set"}</b>
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="press rounded-md bg-grad px-3 py-2 text-xs font-bold uppercase tracking-wide"
        >
          Take the 5-question quiz
        </button>
      </div>
    );
  }

  if (result) {
    return (
      <div>
        <p className="text-sm">
          Your style: <b className="text-sky-300">{styleLabel(styleOf(result.dials))}</b>
          {result.goal ? (
            <>
              {" "}· goal: <b>{GOALS[result.goal].label}</b>
            </>
          ) : null}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">• {styleBlurb(styleOf(result.dials))}</p>
        <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          {DIALS.map((d) => (
            <li key={d.key}>• {d.label}: <span className="text-foreground">{d.options[result.dials[d.key] + 1]}</span></li>
          ))}
        </ul>
        <StyleRecommendation dials={result.dials} compact />
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={save} disabled={busy} className="press rounded-md bg-grad px-3 py-2 text-xs font-bold uppercase tracking-wide disabled:opacity-40">
            {busy ? "Saving…" : "Use this style"}
          </button>
          <button type="button" onClick={() => { setStep(0); setAnswers([]); }} className="rounded-md border border-border px-3 py-2 text-xs">
            Start again
          </button>
        </div>
      </div>
    );
  }

  const q = QUIZ[step];
  return (
    <div>
      <div className="mb-2 flex gap-1" aria-hidden>
        {QUIZ.map((_, i) => (
          <span key={i} className={`h-1 flex-1 rounded ${i <= step ? "bg-sky-400" : "bg-border"}`} />
        ))}
      </div>
      <p className="text-sm font-semibold">{q.q}</p>
      <div className="mt-2 grid gap-1.5">
        {q.options.map((o, i) => (
          <button
            key={o.label}
            type="button"
            onClick={() => {
              const next = [...answers.slice(0, step), i];
              setAnswers(next);
              if (step < QUIZ.length - 1) setStep(step + 1);
            }}
            className="rounded-lg border border-border/70 px-3 py-2 text-left text-sm hover:border-sky-400/60 hover:bg-sky-400/5"
          >
            {o.label}
          </button>
        ))}
      </div>
      {step > 0 ? (
        <button type="button" onClick={() => setStep(step - 1)} className="mt-2 text-xs text-muted-foreground hover:text-foreground">
          ← Back
        </button>
      ) : null}
    </div>
  );
}

/** Safe · Balanced · Bold switch (Optimizer): sets all four dials to the preset. A custom mix highlights none.
 *  A tap asks first; confirming saves and re-plans, and onChanged lets the caller follow the run. */
export function RiskSwitch({ value, disabled, onChanged }: { value: Style; disabled?: boolean; onChanged: (r: Risk) => void }) {
  const [cur, setCur] = React.useState<Style>(value);
  React.useEffect(() => setCur(value), [value]);
  const [ask, setAsk] = React.useState<Risk | null>(null);
  const [saving, setSaving] = React.useState(false);
  const confirm = async (r: Risk) => {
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
      {(Object.keys(RISK) as Risk[]).map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={cur === r}
          title={RISK[r].blurb}
          disabled={disabled}
          onClick={() => setAsk(r === cur ? null : r)}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${
            cur === r ? "bg-sky-500/20 text-sky-200" : ask === r ? "text-foreground ring-1 ring-amber-400/60" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {RISK[r].label}
        </button>
      ))}
      {cur === "custom" ? (
        <Link href="/settings#play-style" title={styleBlurb("custom")} className="rounded-md bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-200">
          Custom
        </Link>
      ) : null}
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
      <p className="mt-0.5 text-xs text-muted-foreground">• Each dial starts from your quiz answer; change any of them, then save to re-make your plan</p>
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
                      cur[d.key] === v ? "border-sky-400/60 bg-sky-500/15 font-semibold text-sky-100" : "border-border text-muted-foreground hover:text-foreground"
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

/** My Team: the goal with shortcuts to the right features, or (until the quiz is done) a dismissible prompt. */
export function GoalStrip({ goal, quizDone }: { goal: Goal | null; quizDone: boolean }) {
  const [hidden, setHidden] = React.useState(false);
  React.useEffect(() => {
    try {
      setHidden(localStorage.getItem("style-prompt-dismissed") === "1");
    } catch {
      // storage blocked: show the prompt
    }
  }, []);
  if (goal) {
    const g = GOALS[goal];
    return (
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Your goal</span>
        <span className="font-semibold">{g.label}</span>
        <span className="flex flex-wrap gap-1.5">
          {g.links.map((l) => (
            <Link key={l.href + l.label} href={l.href} className="rounded-md border border-sky-500/40 px-2 py-0.5 text-xs text-sky-200 hover:bg-sky-500/10">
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
        • Set your play style and goal: 5 quick questions, and the advice follows your appetite for risk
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

/** Settings → Play style: the current style and goal, and the quiz. */
export function PlayStyleSection({ userId }: { userId: string }) {
  const [p, setP] = React.useState<{ dials: Dials; goal: Goal | null } | null>(null);
  const load = React.useCallback(async () => {
    const { data } = await createBrowserSupabase().from("profiles").select("*").eq("id", userId).maybeSingle();
    setP({ dials: asDials(data?.style_dials, asRisk(data?.risk)), goal: asGoal(data?.goal) });
  }, [userId]);
  React.useEffect(() => {
    void load();
  }, [load]);
  return (
    <section id="play-style" className="mt-6 scroll-mt-20 rounded-3xl border border-border bg-card p-5">
      <h2 className="font-display text-lg">Play style</h2>
      <Notes className="mb-2"><ul>
        <li>• Sets how bold the Optimizer&apos;s transfers, captain and chips are, and the shortcuts on My Team</li>
        <li>• Each quiz answer sets one dial below; Safe / Balanced / Bold on the Optimizer sets all four at once</li>
      </ul></Notes>
      {p ? (
        <>
          <PlayStyleQuiz style={styleOf(p.dials)} goal={p.goal} onSaved={load} />
          <StyleRecommendation dials={p.dials} onSwitched={load} />
          <DialsEditor key={JSON.stringify(p.dials)} dials={p.dials} onSaved={load} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </section>
  );
}
