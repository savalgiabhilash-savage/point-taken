"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight, Brain, CalendarRange, ChevronDown, Crown, Gauge, Layers, LineChart, Radio, ScanLine, Search,
  ShieldCheck, Sparkles, Trophy, Wand2, Award, Users, Target, Shuffle, Timer,
  Database, Coins, Newspaper, Sigma, Cpu, History, Activity, Scale, Lock, KeyRound, EyeOff, FlaskConical, Check,
  SlidersHorizontal, GitCompare, ArrowUp, ArrowDown, Menu, X, ListChecks, Bell, Gift, Smartphone, Swords, Shirt, BarChart3, Ban,
  Video, UserPlus, CircleCheck, TriangleAlert, Crosshair, Flame, TrendingUp, ListOrdered, LayoutGrid, UserMinus,
} from "lucide-react";
import { LogoMark } from "@/components/nav";
import { SiteBeacon } from "@/components/landing/site-beacon";
import { RateForm } from "@/components/rate-form";
import { HeroCanvas, type HeroPlayer } from "@/components/landing/hero-canvas";
import { FREE_FEATURES, PRODUCTS, PRO_FEATURES, REPLAY, TRIAL_DAYS } from "@/lib/pricing";
import { FAQ } from "@/lib/landing-content";
import { FutCard, ATTRS } from "@/components/fut-card";
import { fdrClass } from "@/components/compare-detail";
import type { ComparePlayer } from "@/lib/compare";
import type { Showcase } from "@/lib/landing-data";

// Public landing page (signed-out visitors at /). Matchday skin tokens only, so it matches the app. Effects are
// code-only: a scroll-assembled particle pitch (hero-canvas.tsx), a sticky three-step story with live mock
// panels, cursor-spotlight cards, counters and reveal-on-scroll. All motion stops under prefers-reduced-motion.

const START = "/login";
const PEEK = "/players";

/** Fades/slides children in the first time they scroll into view. */
function Reveal({ children, className = "", delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const done = () => { setOn(true); io.disconnect(); window.removeEventListener("scroll", past); };
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) done(); }, { rootMargin: "0px 0px -10% 0px" });
    // A jump from below the screen to above it (anchor link, fast flick) never intersects: reveal anything above.
    const past = () => { if (el.getBoundingClientRect().bottom < 0) done(); };
    io.observe(el);
    window.addEventListener("scroll", past, { passive: true });
    past();
    return () => { io.disconnect(); window.removeEventListener("scroll", past); };
  }, []);
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={`lp-reveal ${on ? "lp-in" : ""} ${className}`}>
      {children}
    </div>
  );
}

/** Counts up to `to` once visible. */
function Counter({ to, suffix = "", decimals = 0 }: { to: number; suffix?: string; decimals?: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [v, setV] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(to); return; }
      const t0 = performance.now();
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / 1600);
        setV(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    // Scrolled straight past it: show the final number.
    const past = () => { if (el.getBoundingClientRect().bottom < 0) { io.disconnect(); window.removeEventListener("scroll", past); setV(to); } };
    io.observe(el);
    window.addEventListener("scroll", past, { passive: true });
    return () => { io.disconnect(); cancelAnimationFrame(raf); window.removeEventListener("scroll", past); };
  }, [to]);
  return <span ref={ref}>{v.toLocaleString("en-GB", { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}{suffix}</span>;
}

/** Card with a glow that follows the cursor. */
function Spot({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return <div onPointerMove={onMove} className={`lp-spot ${className}`}>{children}</div>;
}

const NAV = [
  { href: "#how", t: "How it works" },
  { href: "#model", t: "Your model" },
  { href: "#cards", t: "Try it" },
  { href: "#features", t: "Features" },
  { href: "#pricing", t: "Pricing" },
  { href: "#faq", t: "FAQ" },
];

function Header({ deadline }: { deadline: Showcase["deadline"] }) {
  const [solid, setSolid] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const on = () => setSolid(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${solid || open ? "border-b border-border/60 bg-background/70 backdrop-blur-xl" : ""}`}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-bold tracking-tight">
          <LogoMark className="size-8 drop-shadow-[0_4px_12px_rgba(34,211,238,.35)]" />
          <span className="text-grad hidden min-[420px]:inline">Point Taken</span>
        </Link>
        {/* Stops in page order; the try-it sections (cards, compare, tour) sit under "Try it" */}
        <nav aria-label="Page sections" className="ml-6 hidden gap-5 whitespace-nowrap text-sm text-muted-foreground lg:flex">
          {NAV.map((n) => <a key={n.href} href={n.href} className="hover:text-foreground">{n.t}</a>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {deadline ? <Countdown gw={deadline.gw} at={deadline.at} variant="bar" /> : null}
          <Link href={START} className="hidden shrink-0 whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground lg:block">Sign in</Link>
          <Link href={START} className="press bg-grad glow shrink-0 whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold max-sm:hidden">Start free</Link>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"}
            className="grid size-10 place-items-center rounded-md border border-border bg-card/60 lg:hidden">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <nav aria-label="Page sections" className="border-b border-border/60 bg-background/95 px-4 pb-4 backdrop-blur-xl lg:hidden">
          <div className="grid grid-cols-2 gap-2">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-md border border-border bg-card/60 px-3 py-2.5 text-sm font-medium">{n.t}</a>
            ))}
          </div>
          <Link href={START} className="press bg-grad mt-3 block rounded-md py-2.5 text-center text-sm font-semibold sm:hidden">Start free</Link>
          <Link href={START} className="mt-2 block rounded-md px-3 py-2 text-center text-sm text-muted-foreground">Already have an account? <span className="text-brand">Sign in</span></Link>
        </nav>
      ) : null}
    </header>
  );
}

/** Sticky hero: the pitch assembles as you scroll through ~2.4 screens. */
function Hero({ deadline, xi }: { deadline: Showcase["deadline"]; xi: HeroPlayer[] | null }) {
  const wrap = React.useRef<HTMLElement>(null);
  const progress = React.useRef(0);
  React.useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      const p = Math.min(1, Math.max(0, -r.top / (span || 1)));
      progress.current = p;
      el.style.setProperty("--p", p.toFixed(4));
      el.dataset.phase = p < 0.3 ? "a" : p < 0.68 ? "b" : "c";
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);

  return (
    <section ref={wrap} data-phase="a" className="lp-hero relative h-[240vh]">
      <div className="lp-stage sticky top-0 overflow-hidden">
        <div className="lp-beam lp-beam-l" />
        <div className="lp-beam lp-beam-r" />
        <div className="lp-grid absolute inset-0" />
        <HeroCanvas progress={progress} xi={xi} bare={!!xi?.every((p) => p.card)} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent" />
        {xi?.every((p) => p.card) ? <HeroCards xi={xi} /> : null}

        {/* Phase A: the promise */}
        <div className="lp-phase-a absolute inset-x-0 top-0 flex flex-col items-center px-5 pt-28 text-center sm:pt-32">
          <span className="rise inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
            <span className="live-dot size-1.5 rounded-full bg-brand" /> Fantasy Premier League, planned by numbers
          </span>
          {deadline ? <Countdown gw={deadline.gw} at={deadline.at} variant="hero" /> : null}
          <h1 className="font-display rise mt-5 max-w-4xl text-[clamp(2.6rem,8.5vw,6.5rem)] [animation-delay:80ms]">
            Your FPL team,<br /><span className="text-grad">planned to the point.</span>
          </h1>
          <p className="rise mt-5 max-w-xl text-base text-muted-foreground sm:text-lg [animation-delay:160ms]">
            Point Taken projects every player for every gameweek, then plans your transfers, captain and chips, and shows you why. Or build your own model and plan with that.
          </p>
          <div className="rise mt-7 flex flex-wrap justify-center gap-3 [animation-delay:240ms]">
            <Link href={START} className="press bg-grad glow inline-flex items-center gap-2 rounded-md px-6 py-3 font-semibold">
              Start free <ArrowRight className="size-4" />
            </Link>
            <Link href={PEEK} className="press inline-flex items-center gap-2 rounded-md border border-border bg-card/60 px-6 py-3 font-semibold backdrop-blur hover:border-brand/60">
              See this week&apos;s picks
            </Link>
          </div>
          <div className="rise mt-10 flex flex-col items-center gap-1 text-xs text-muted-foreground [animation-delay:400ms]">
            Scroll to build a squad <ChevronDown className="lp-bob size-4" />
          </div>
        </div>

        {/* Phase B / C captions */}
        <div className="lp-phase-b absolute inset-x-0 top-24 px-5 text-center sm:top-28">
          <p className="font-display text-[clamp(1.8rem,5vw,3.6rem)]">Every player. <span className="text-grad">Every gameweek.</span></p>
          <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground sm:text-base">Minutes, fixtures, form, odds and team news, turned into expected points (xPts) you can take apart.</p>
        </div>
        <div className="lp-phase-c absolute inset-x-0 top-24 px-5 text-center sm:top-28">
          <p className="font-display text-[clamp(1.8rem,5vw,3.6rem)]">The best XI. <span className="text-grad">The right captain.</span></p>
          <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground sm:text-base">
            Then a week-by-week plan for transfers and chips.{" "}
            <span className="text-foreground/70">{xi ? "This week's best 3-4-3 by projected points." : "Example XI shown."}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

// The real best 3-4-3 as full FUT cards over the pitch, back line (forwards) to front (keeper), each row a little
// bigger as it nears the camera. --cw (the keeper card's width) fits 4 rows in the space under the caption.
// Rows rise in one after another as the scroll finishes the pitch (--p from the sticky hero).
const XI_ROWS: { from: number; to: number; scale: number }[] = [
  { from: 8, to: 11, scale: 0.8 }, // FWD
  { from: 4, to: 8, scale: 0.87 }, // MID
  { from: 1, to: 4, scale: 0.93 }, // DEF
  { from: 0, to: 1, scale: 1 }, // GK
];

function HeroCards({ xi }: { xi: HeroPlayer[] }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[3vh] flex flex-col items-center gap-[1.2vh] lp-cards">
      {XI_ROWS.map((r, k) => (
        <div
          key={k}
          className="flex justify-center gap-[2vw] sm:gap-[1.6vw]"
          style={{
            opacity: `clamp(0, calc((var(--p) - ${0.66 + k * 0.05}) / 0.1), 1)`,
            transform: `translateY(calc((1 - clamp(0, calc((var(--p) - ${0.66 + k * 0.05}) / 0.1), 1)) * 40px))`,
          }}
        >
          {xi.slice(r.from, r.to).map((pl) => (
            <div key={pl.name} className="relative" style={{ width: `calc(var(--cw) * ${r.scale})` }}>
              <FutCard p={pl.card!} />
              <span className={`absolute -bottom-[0.6vh] left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[clamp(9px,0.8vw,12px)] font-bold backdrop-blur ${pl.cap ? "border-brand bg-[#0a1024]/90 text-brand" : "border-brand/40 bg-[#0a1024]/85 text-foreground"}`}>
                {pl.cap ? <span className="grid size-[1.3em] place-items-center rounded-full bg-brand text-[0.8em] text-primary-foreground">C</span> : null}
                {pl.xp.toFixed(1)} xP
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const MARQUEE = ["Your own model", "Captain pick", "Transfer plan", "Chip timing", "Season replay", "Live rank", "Rivals deep-dive", "Follow the experts", "Top 1,000", "Fixture ticker", "Differentials", "Predicted line-ups", "Best XI", "Ask AI", "Injury alerts", "Gameweek preview"];

/** What the app is, in four tiles that jump to the matching section. */
function Glance() {
  const items = [
    { icon: LineChart, t: "See every player's points", d: "Projected points for every player and gameweek, broken into parts.", href: "#engine" },
    { icon: Wand2, t: "Get your plan", d: "Transfers, hits, captain and chips for the next weeks, with reasons.", href: "#how" },
    { icon: FlaskConical, t: "Build your own model", d: "Set what counts, plan with it, test it on last season.", href: "#model", hot: true },
    { icon: Radio, t: "Follow your season", d: "Live rank, mini-leagues, rivals, alerts and Ask AI.", href: "#features" },
  ];
  return (
    <section aria-label="Point Taken at a glance" className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-16">
      <div className="grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        {items.map((x, k) => (
          <Reveal key={x.t} delay={k * 70}>
            <a href={x.href} className={`lp-glass group flex h-full items-start gap-3 p-4 transition-colors hover:border-brand/60 ${x.hot ? "border-[#c084fc]/50" : ""}`}>
              <x.icon className={`mt-0.5 size-5 shrink-0 ${x.hot ? "text-violet-700 dark:text-[#c084fc]" : "text-brand"}`} />
              <span>
                <span className="flex items-center gap-1.5 font-semibold">{x.t} <ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" /></span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{x.d}</span>
              </span>
            </a>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Marquee() {
  return (
    <div aria-hidden className="relative overflow-hidden border-y border-border/60 bg-card/30 py-4 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
      <div className="lp-marquee flex w-max gap-10 whitespace-nowrap">
        {[...MARQUEE, ...MARQUEE].map((m, i) => (
          <span key={i} className="font-display flex items-center gap-10 text-lg text-muted-foreground">
            {m} <span className="size-1.5 rounded-full bg-brand/70" />
          </span>
        ))}
      </div>
    </div>
  );
}

// ---- How it works: sticky story with a mock panel per step ----

const STEPS = [
  { k: "Connect", title: "Bring your team", body: "Sign in and add your FPL team ID, and your squad, bank, free transfers and chips sync automatically. Made transfers the app hasn't seen yet? Upload a screenshot instead.", icon: ScanLine },
  { k: "Project", title: "See every player's points", body: "Each player gets projected points for every upcoming gameweek: his chance of playing, fixture, form, bookmaker odds and the latest news. Tap any number to see the parts it's made of.", icon: LineChart },
  { k: "Plan", title: "Get the plan, with reasons", body: "The optimizer searches every legal squad to plan when to transfer, roll or take a hit, who to captain, and which week each chip earns most. Every move shows why it helps and how risky it is.", icon: Wand2 },
];

function MockConnect() {
  const squad = ["GK", "GK", "DEF", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "MID", "FWD", "FWD", "FWD"];
  return (
    <div className="space-y-4">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">FPL team ID</div>
      <div className="flex gap-2">
        <div className="flex-1 rounded-md border border-border bg-background/60 px-3 py-2.5 font-mono text-sm">
          <span className="lp-type">1234567</span><span className="lp-caret">|</span>
        </div>
        <div className="bg-grad rounded-md px-4 py-2.5 text-sm font-semibold">Sync</div>
      </div>
      <div className="grid grid-cols-5 gap-2 pt-2">
        {squad.map((s, i) => (
          <div key={i} style={{ animationDelay: `${700 + i * 70}ms` }} className="lp-pop rounded-md border border-border bg-background/50 py-2 text-center text-[11px] font-semibold text-muted-foreground">
            {s}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        {[["Bank", "£1.4m"], ["Free transfers", "2"], ["Chips", "4 left"]].map(([a, b], i) => (
          <div key={a} style={{ animationDelay: `${1800 + i * 120}ms` }} className="lp-pop rounded-md border border-border bg-background/50 p-2">
            <div className="text-muted-foreground">{a}</div><div className="mt-0.5 font-semibold">{b}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const PARTS = [
  { l: "Appearance", v: 1.9, c: "bg-zinc-400" },
  { l: "Goals", v: 1.7, c: "bg-emerald-500" },
  { l: "Assists", v: 0.9, c: "bg-sky-500" },
  { l: "Clean sheet", v: 0.3, c: "bg-teal-500" },
  { l: "Bonus", v: 0.6, c: "bg-violet-500" },
  { l: "DefCon", v: 0.4, c: "bg-amber-500" },
];

function MockProject() {
  const total = PARTS.reduce((s, p) => s + p.v, 0);
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Example midfielder · next GW</div>
          <div className="mt-1 text-sm text-muted-foreground">Home, easy fixture · 92% to start</div>
        </div>
        <div className="font-display text-5xl text-grad">{total.toFixed(1)}</div>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        {PARTS.map((p, i) => (
          <div key={p.l} style={{ width: `${(p.v / total) * 100}%`, animationDelay: `${i * 120}ms` }} className={`lp-grow h-full ${p.c}`} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        {PARTS.map((p, i) => (
          <div key={p.l} style={{ animationDelay: `${300 + i * 90}ms` }} className="lp-pop flex items-center gap-2">
            <span className={`size-2.5 rounded-full ${p.c}`} />
            <span className="text-muted-foreground">{p.l}</span>
            <span className="ml-auto font-mono">{p.v.toFixed(1)}</span>
          </div>
        ))}
      </div>
      <div className="rounded-md border border-border bg-background/50 p-3 text-xs text-muted-foreground">
        The parts always add up to the total. No black box.
      </div>
    </div>
  );
}

const PLAN = [
  { gw: "GW15", what: "Bench Boost", tag: "chip" },
  { gw: "GW16", what: "Midfielder A → Midfielder B", tag: "move" },
  { gw: "GW17", what: "Roll the transfer", tag: "roll" },
  { gw: "GW18", what: "2 transfers, no hit", tag: "move" },
  { gw: "GW19", what: "Triple Captain", tag: "chip" },
];

function MockPlan() {
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">Example plan · next 5 GWs</div>
        <div className="text-right">
          <div className="font-display text-4xl text-grad">+8.1</div>
          <div className="text-[11px] text-muted-foreground">pts vs holding</div>
        </div>
      </div>
      <ol className="relative space-y-2 pl-5 before:absolute before:inset-y-2 before:left-[7px] before:w-px before:bg-border">
        {PLAN.map((s, i) => (
          <li key={s.gw} style={{ animationDelay: `${i * 140}ms` }} className="lp-pop relative flex items-center gap-3 rounded-md border border-border bg-background/50 px-3 py-2 text-sm">
            <span className={`absolute -left-[18px] size-2.5 rounded-full ${s.tag === "chip" ? "bg-brand shadow-[0_0_10px_#22d3ee]" : s.tag === "roll" ? "bg-muted-foreground" : "bg-brand-2"}`} />
            <span className="w-12 font-mono text-xs text-muted-foreground">{s.gw}</span>
            <span className="flex-1">{s.what}</span>
            {s.tag === "chip" ? <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase text-brand">chip</span> : null}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2 rounded-md border border-border bg-background/50 p-3 text-xs">
        <Crown className="size-4 text-brand" /> <span className="text-muted-foreground">Captain GW15:</span> <span className="font-semibold">your highest-projected forward</span>
      </div>
    </div>
  );
}

function How() {
  const [active, setActive] = React.useState(0);
  const refs = React.useRef<(HTMLDivElement | null)[]>([]);
  React.useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => { if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i)); }),
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  const mocks = [<MockConnect key={0} />, <MockProject key={1} />, <MockPlan key={2} />];
  return (
    <section id="how" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">How it helps</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Three steps from <span className="text-grad">gut feel</span> to an FPL plan</h2>
      </Reveal>
      <div className="mt-8 grid gap-6 md:mt-16 md:grid-cols-2 md:gap-16">
        <div>
          {STEPS.map((s, i) => (
            <div key={s.k} data-i={i} ref={(el) => { refs.current[i] = el; }} className="flex items-center py-5 md:min-h-[70vh] md:py-0">
              <div className={`transition-all duration-500 ${active === i ? "" : "md:opacity-35"}`}>
                <div className="flex items-center gap-3">
                  <span className={`grid size-11 place-items-center rounded-lg border transition-colors ${active === i ? "bg-grad glow border-transparent" : "border-border bg-card text-muted-foreground"}`}>
                    <s.icon className="size-5" />
                  </span>
                  <span className="font-mono text-sm text-muted-foreground">0{i + 1} · {s.k}</span>
                </div>
                <h3 className="font-display mt-5 text-4xl sm:text-5xl">{s.title}</h3>
                <p className="mt-4 max-w-md text-muted-foreground">{s.body}</p>
                {/* Phones: the mock sits under its step. */}
                <div className="lp-glass mt-6 p-5 md:hidden">{mocks[i]}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden md:block">
          <div className="sticky top-[calc(50vh-13rem)]">
            <div className="lp-glass lp-border relative min-h-[26rem] p-7">
              <div className="mb-6 flex gap-1.5">
                {STEPS.map((s, i) => <span key={s.k} className={`h-1 flex-1 rounded-full transition-colors duration-500 ${i <= active ? "bg-brand" : "bg-muted"}`} />)}
              </div>
              <div key={active} className="lp-swap">{mocks[active]}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---- The engine ----

// What goes into every projection and plan. Claims here must stay true to the blueprint (data sources, model,
// optimizer) and the latest backtest report (worker/reports/backtest_*.md).
const INPUTS = [
  { icon: Database, t: "Official FPL data", d: "Every player's minutes, starts, goals, assists, xG, xA, bonus, DefCon, prices, ownership, transfers and injury flags, refreshed every 2 hours." },
  { icon: History, t: "Last season and this one", d: "Each player's full last season and this season week by week, so a hot streak is weighed against what he usually does." },
  { icon: Coins, t: "Bookmaker odds", d: "Market match odds and goal lines set the expected goals for every fixture. Anytime-scorer odds sharpen the attackers." },
  { icon: Scale, t: "Team strength model", d: "Every club's attack and defence rated from the expected goals of recent matches, home and away, then blended with the market." },
  { icon: CalendarRange, t: "Full fixture calendar", d: "Champions League, Europa, Conference, FA Cup and League Cup dates, so rotation after a midweek game is priced in." },
  { icon: Users, t: "Predicted line-ups", d: "Each club's likely XI, checked against the latest team news before every deadline." },
  { icon: Target, t: "Penalties & set pieces", d: "Who's on penalties, corners and free kicks, first to third choice." },
  { icon: Newspaper, t: "News & sentiment", d: "The latest headlines per player, read by AI as good, bad or neutral, with the source always linked." },
];

const METHOD = [
  { icon: Activity, t: "Minutes first", d: "Every projection is scaled by the chance he starts and how long he plays. A great player on the bench scores nothing." },
  { icon: Sigma, t: "Every point source", d: "Appearance, goals, assists, clean sheets, saves, bonus, DefCon, cards and goals conceded, each shown separately." },
  { icon: Gauge, t: "2,000 simulated games", d: "Each player's week is played out 2,000 times, giving his floor, his ceiling and his chance of a haul." },
  { icon: Cpu, t: "Mathematically optimal plan", d: "A solver checks every legal squad over the weeks ahead and returns the best one for your budget, transfers and chips." },
];

function Engine() {
  return (
    <section id="engine" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">The engine</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Everything that <span className="text-grad">decides points</span>, in one model</h2>
        <p className="mt-3 text-muted-foreground">
          Most tools rank players on form and fixtures. Point Taken builds each projection from eight sources of evidence, then
          solves for the best possible plan for your exact team.
        </p>
      </Reveal>

      <Reveal className="mt-10">
        <h3 className="text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground">What it reads</h3>
      </Reveal>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        {INPUTS.map((x, i) => (
          <Reveal key={x.t} delay={(i % 4) * 70}>
            <Spot className="lp-glass flex h-full gap-3 p-3 sm:block sm:p-4">
              <x.icon className="mt-0.5 size-5 shrink-0 text-brand" />
              <div>
                <div className="font-semibold sm:mt-2">{x.t}</div>
                <p className="mt-0.5 text-sm text-muted-foreground sm:mt-1">{x.d}</p>
              </div>
            </Spot>
          </Reveal>
        ))}
      </div>

      <Reveal className="mt-10">
        <h3 className="text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground">How it decides</h3>
      </Reveal>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        {METHOD.map((x, i) => (
          <Reveal key={x.t} delay={(i % 4) * 70}>
            <div className="lp-glass flex h-full gap-3 p-3 sm:block sm:p-4">
              <span className="bg-grad glow grid size-9 shrink-0 place-items-center rounded-lg"><x.icon className="size-4" /></span>
              <div>
                <div className="font-semibold sm:mt-3">{x.t}</div>
                <p className="mt-0.5 text-sm text-muted-foreground sm:mt-1">{x.d}</p>
              </div>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal className="mt-8">
        <div className="lp-glass lp-border mx-auto flex max-w-3xl flex-col items-center gap-3 p-5 text-center sm:flex-row sm:text-left">
          <ShieldCheck className="size-8 shrink-0 text-brand" />
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">Proven before it ships.</span> Every model change is replayed over three past
            seasons, week by week, and only ships if it predicts real points better than the version before. Across 89,550
            player-gameweeks its projections average out within 0.01 points of what players actually scored.
          </p>
        </div>
      </Reveal>
    </section>
  );
}

// ---- Build your own model (the Lab) ----

/** The Lab's selling point: tap a starting model and this gameweek's real top players re-rank (lib/landing-models.ts). */
function ModelSection({ data }: { data: Showcase }) {
  const demo = data.models;
  const [i, setI] = React.useState(0);
  const [auto, setAuto] = React.useState(true);
  const [seen, setSeen] = React.useState(false);
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  React.useEffect(() => {
    if (!auto || !seen || !demo) return;
    const t = setInterval(() => setI((x) => (x + 1) % demo.models.length), 3200);
    return () => clearInterval(t);
  }, [auto, seen, demo]);
  const ROW = 52;
  const model = demo?.models[i];
  // every player who appears in any model's top list, so moves animate instead of popping
  const all = demo ? [...new Map(demo.models.flatMap((m) => m.top).map((p) => [p.id, p])).values()] : [];
  const steps = [
    { n: 1, icon: SlidersHorizontal, t: "Build your model", d: "29 dials over every part of a projection, or start from 15 ready-made models: Form chaser, Fixture merchant, Bookies' favourite and more." },
    { n: 2, icon: ListChecks, t: "Set how you plan", d: "Weeks ahead, the price of a hit, most transfers a week, money in the bank, captain style and when each chip may be played." },
    { n: 3, icon: GitCompare, t: "Compare plans", d: "Your transfers, captain and chips next to Point Taken's for the same squad, each scored on both models." },
    { n: 4, icon: History, t: "Test on last season", d: "Replay your decisions over the whole of 2025/26, scored on real points, against our usual settings." },
  ];
  return (
    <section ref={ref} id="model" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-10 -z-10 mx-auto h-72 max-w-3xl rounded-full bg-[#c084fc]/10 blur-3xl" />
      <Reveal className="mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-violet-700 dark:text-[#c084fc]"><FlaskConical className="size-4" /> The Lab · Pro</p>
        <h2 className="font-display mt-3 text-[clamp(2.2rem,5.5vw,4rem)]">Think you know better? <span className="text-grad">Build your own model.</span></h2>
        <p className="mx-auto mt-4 max-w-2xl text-muted-foreground">
          Every projection is made of parts you can see. In the Lab you decide how much each one counts, then plan your
          whole team with it: transfers, captain and chips. No other FPL tool lets you do this.
        </p>
      </Reveal>

      {demo && model ? (
        <Reveal className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="lp-glass p-5 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Pick a model</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {demo.models.map((m, k) => (
                <button key={m.id} type="button" onClick={() => { setI(k); setAuto(false); }} aria-pressed={k === i}
                  className={`press rounded-xl border px-3 py-2.5 text-left transition-colors ${k === i ? "border-[#c084fc] bg-[#c084fc]/15" : "border-border bg-card/40 hover:border-[#c084fc]/60"}`}>
                  <span className="block text-sm font-semibold">{m.name}</span>
                </button>
              ))}
            </div>
            <p className="mt-4 min-h-[3rem] text-sm text-muted-foreground">{model.blurb}</p>
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#c084fc]/40 bg-[#c084fc]/10 px-3 py-2 text-sm">
              <FlaskConical className="size-4 shrink-0 text-violet-700 dark:text-[#c084fc]" />
              <span>Then every screen says <b>Planning with: {model.name}</b></span>
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Real GW{demo.gw} projections, re-ranked live with the Lab&apos;s own formula.</p>
          </div>

          <div className="lp-glass p-3 sm:p-6">
            <div className="flex items-baseline justify-between">
              <p className="font-display text-xl">GW{demo.gw} top {model.top.length}</p>
              <p className="text-xs text-muted-foreground">vs Point Taken&apos;s ranking</p>
            </div>
            <div className="relative mt-3" style={{ height: model.top.length * ROW }}>
              {all.map((p) => {
                const r = model.top.findIndex((x) => x.id === p.id);
                const on = r >= 0;
                const me = on ? model.top[r] : p;
                const move = on ? me.ptRank - (r + 1) : 0;
                return (
                  <div key={p.id} className="absolute inset-x-0 flex items-center gap-2 rounded-lg border border-border/60 bg-card/70 px-2 transition-all sm:gap-3 sm:px-3 duration-700 ease-out"
                    style={{ height: ROW - 8, transform: `translateY(${(on ? r : model.top.length) * ROW}px)`, opacity: on ? 1 : 0 }} aria-hidden={!on}>
                    <span className="w-5 text-right font-display text-lg tabular-nums text-muted-foreground">{on ? r + 1 : ""}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <b>{p.name}</b> <span className="text-xs text-muted-foreground">{p.pos}<span className="max-sm:hidden"> · {p.club}</span></span>
                      {on && r === 0 ? <Crown className="ml-1.5 inline size-4 text-amber-300" aria-label="captain" /> : null}
                    </span>
                    {model.id !== "pt" && on ? (
                      <span className={`inline-flex w-9 items-center justify-end gap-0.5 text-xs sm:w-12 tabular-nums ${move > 0 ? "text-emerald-300" : move < 0 ? "text-rose-300" : "text-muted-foreground"}`}>
                        {move > 0 ? <ArrowUp className="size-3" /> : move < 0 ? <ArrowDown className="size-3" /> : null}{move === 0 ? "–" : Math.abs(move)}
                      </span>
                    ) : <span className="w-9 sm:w-12" />}
                    <span className="w-10 text-right font-semibold tabular-nums">{me.xp.toFixed(1)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Reveal>
      ) : null}

      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((st, k) => (
          <Reveal key={st.t} delay={k * 80}>
            <div className="lp-glass h-full p-5">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-full border border-[#c084fc]/60 text-xs font-bold text-violet-700 dark:text-[#c084fc]">{st.n}</span>
                <st.icon className="size-5 text-violet-700 dark:text-[#c084fc]" />
              </div>
              <h3 className="mt-3 font-semibold">{st.t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{st.d}</p>
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link href={START} className="press bg-grad glow inline-flex items-center gap-2 rounded-md px-6 py-3 font-semibold">
          Try it free for {TRIAL_DAYS} days <ArrowRight className="size-4" />
        </Link>
        <span className="text-sm text-muted-foreground">No card. Point Taken&apos;s model stays the default.</span>
      </Reveal>
    </section>
  );
}

// ---- Features: everything in the app, grouped ----

type Feat = { icon: typeof Brain; t: string; d: string; pro?: boolean; href?: string };
const FEATURE_GROUPS: { k: string; h: string; items: Feat[] }[] = [
  { k: "Plan", h: "Plan your team", items: [
    { icon: CalendarRange, t: "Multi-week transfer plan", d: "When to move, roll or take a −4 over the next 1–8+ weeks, with your squad for every week and the why and risk of each move.", pro: true },
    { icon: Sparkles, t: "Best for this week", d: "Your best free-transfer move and captain for the next deadline." },
    { icon: Layers, t: "Chip timing", d: "The best week for Wildcard, Free Hit, Bench Boost and Triple Captain in each half, planned with your transfers.", pro: true },
    { icon: Wand2, t: "Planner", d: "Try your own moves week by week: bank, free transfers, hits and chips add up for you.", pro: true },
    { icon: Ban, t: "Lock, ban & play style", d: "Keep or avoid players, and plan Safe, Balanced or Bold.", pro: true },
    { icon: Flame, t: "Your style's version", d: "When your style costs too many points, see its own picks with haul chance and ownership, and use it this week anyway.", pro: true },
    { icon: Bell, t: "Plan-change alerts", d: "A push when team news changes your plan before the deadline.", pro: true },
    { icon: TriangleAlert, t: "Chip warnings", d: "Pick a chip and the plan tells you first if it isn't the week for it. Not ready? Not this week keeps it for later.", pro: true },
    { icon: CircleCheck, t: "Plan here, confirm in FPL", d: "Plan in the app, make the moves in FPL, and we ask before the deadline whether you've done it." },
  ] },
  { k: "Experts", h: "Follow the experts", items: [
    { icon: Trophy, t: "20 FPL experts", d: "Popular FPL creators ranked by their record, squad strength and reach, with the ones we'd follow first." },
    { icon: UserPlus, t: "Follow any manager", d: "Anyone from the overall top 50, or any team ID: their squad on a pitch, captain and latest moves." },
    { icon: GitCompare, t: "Gap check", d: "Every difference between their team and yours, what our model thinks each is worth, and the hit. Plan the ones you like.", pro: true },
    { icon: Users, t: "What the top 1,000 own", d: "Who the overall top 1,000 own that you don't, with our verdict on each, their captains and chips.", pro: true },
    { icon: Video, t: "What the experts are saying", d: "The picks from creators' latest videos for the coming weeks, with links to watch.", pro: true },
    { icon: BarChart3, t: "Scoreboard", d: "Real points over the last 5 gameweeks: you, every expert, the top-1,000 average and our Best XI." },
  ] },
  { k: "Your model", h: "Your own model", items: [
    { icon: SlidersHorizontal, t: "29 dials, 15 starting models", d: "Minutes, attack, defence, fixtures, form, odds, set pieces, ownership and value: you decide what counts.", pro: true },
    { icon: ListChecks, t: "Planning decisions", d: "Weeks ahead, hit price, transfers a week, bank, captain style and chip rules, or one of 13 planning styles.", pro: true },
    { icon: GitCompare, t: "Side by side", d: "Your plan next to Point Taken's for the same squad, scored on both models.", pro: true },
    { icon: History, t: "Season replay", d: "Your decisions played through last season on real points, week by week.", pro: true },
    { icon: BarChart3, t: "Track record", d: "How your model's picks scored against actual points, gameweek by gameweek.", pro: true },
  ] },
  { k: "Research", h: "Research every player", items: [
    { icon: LineChart, t: "Projected points", d: "Every player, every gameweek, broken into the parts it's made of." },
    { icon: Activity, t: "Ranges & haul chance", d: "A likely range for each player, on your pitch too, and how often he blanks or scores 10+." },
    { icon: Shirt, t: "Best XI & captain call", d: "The best team for the week and the top captain picks, with how far each is behind the best." },
    { icon: Scale, t: "Should I buy him?", d: "Open any player to see if he'd improve your squad, and your best swap for him." },
    { icon: Newspaper, t: "Gameweek preview", d: "Captains, transfers, differentials and injuries, written from our numbers before each deadline." },
    { icon: Gauge, t: "Fixture ticker", d: "How easy every club's next 1, 3, 5 or 8 games are, for attack or defence." },
    { icon: Search, t: "Differentials & form", d: "Low-owned players we rate highly, and who's in form." },
    { icon: Shuffle, t: "Compare players", d: "Any 2–3 players side by side over 1, 3, 5 or 8 gameweeks." },
    { icon: Users, t: "Predicted line-ups", d: "Every club's likely XI, and who's in or out since last week." },
    { icon: Target, t: "Set-piece takers", d: "Penalties, corners and free kicks at every club." },
    { icon: TrendingUp, t: "Prices", d: "Who's about to rise or fall in price, and the most bought and sold." },
    { icon: ListOrdered, t: "Gameweek stats", d: "Each gameweek's average and top score, most captained, chips played, Dream Team and season leaders." },
    { icon: History, t: "Accuracy record", d: "How our predictions and picks scored, week by week, against the top 1,000 managers too." },
  ] },
  { k: "Your season", h: "Your season", items: [
    { icon: Radio, t: "Live points & mini-leagues", d: "Live points and your rank in every league during a gameweek." },
    { icon: ListChecks, t: "This week checklist", d: "Transfers, captain, chip and bench order to set before the deadline, at the top of My Team." },
    { icon: UserMinus, t: "Benching risk", d: "A warning on players who may not start this week, with the reason, so you can pick a playing sub." },
    { icon: Newspaper, t: "News on your players", d: "Every injury, return and article about your players, and how each changed their projected points." },
    { icon: History, t: "Gameweek review", d: "After each gameweek, your choices against the app's plan, scored on real points." },
    { icon: Swords, t: "Rivals deep-dive", d: "Your chance to win your league, their threats and your edges.", pro: true },
    { icon: Crosshair, t: "Chase a rival", d: "Pick one manager and your plan aims to finish above them, with your chance to pass them.", pro: true },
    { icon: Award, t: "Rate my team", d: "A score out of 100 for any FPL team, its 3 weakest spots and an image to share." },
    { icon: Brain, t: "Ask AI", d: "Ask about captains, hits or chips. It only quotes real numbers from the app." },
    { icon: ShieldCheck, t: "Injury & deadline alerts", d: "A nudge when one of your players is flagged, and before every deadline." },
    { icon: LayoutGrid, t: "Only the pages you use", d: "Answer a few questions or switch pages on and off; the rest stay in search." },
    { icon: Smartphone, t: "On your phone", d: "Add it to your home screen and it opens full screen, like an app." },
    { icon: Gift, t: "Invite friends", d: "Free AI credits for you and a friend when they connect a team." },
  ] },
];

function Features() {
  const [g, setG] = React.useState(0);
  const group = FEATURE_GROUPS[g];
  return (
    <section id="features" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Every FPL tool in one place</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Built for the <span className="text-grad">decisions</span> that cost points</h2>
      </Reveal>
      <div role="tablist" aria-label="Feature groups" className="mx-auto mt-8 flex max-w-full gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:justify-center">
        {FEATURE_GROUPS.map((x, k) => (
          <button key={x.k} role="tab" aria-selected={k === g} type="button" onClick={() => setG(k)}
            className={`press shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${k === g ? "bg-grad glow border-transparent" : "border-border bg-card/40 text-muted-foreground hover:text-foreground"}`}>
            {x.k} <span className="ml-1 text-xs">{x.items.length}</span>
          </button>
        ))}
      </div>
      <div key={group.k} className="rise mt-6 grid gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {group.items.map((f) => (
          <Spot key={f.t} className="lp-glass flex h-full gap-3 p-3 sm:block sm:p-6">
            <f.icon className="mt-0.5 size-5 shrink-0 text-brand sm:size-6" />
            <div>
              <h3 className="flex flex-wrap items-center gap-2 font-semibold sm:mt-4 sm:text-lg">
                {f.t}
                <span className={`rounded-full border px-1.5 py-px text-[10px] font-bold uppercase tracking-wider ${f.pro ? "border-brand/50 text-brand" : "border-emerald-400/40 text-emerald-300"}`}>{f.pro ? "Pro" : "Free"}</span>
              </h3>
              <p className="mt-0.5 text-sm text-muted-foreground sm:mt-2">{f.d}</p>
            </div>
          </Spot>
        ))}
      </div>
    </section>
  );
}

function Proof() {
  const stats = [
    { n: 89550, s: "", l: "player-gameweeks the model was tested on" },
    { n: 3, s: "", l: "past seasons replayed, week by week" },
    { n: 2, s: " hrs", l: "between data refreshes, all season" },
    { n: 4, s: "", l: "chips timed in each half of the season" },
  ];
  return (
    <section className="relative overflow-hidden border-y border-border/60 py-12 sm:py-20">
      <div className="lp-grid absolute inset-0 opacity-60" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="text-center">
          <h2 className="font-display text-[clamp(1.8rem,4.5vw,3rem)]">Tested on <span className="text-grad">real results</span>, not hype</h2>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">The model is judged only against actual FPL points, and every change has to beat the last version on past seasons.</p>
        </Reveal>
        <div className="mt-12 grid grid-cols-2 gap-6 md:grid-cols-4">
          {stats.map((s, i) => (
            <Reveal key={s.l} delay={i * 90} className="text-center">
              <div className="font-display text-grad text-[clamp(2.4rem,6vw,4rem)]"><Counter to={s.n} suffix={s.s} /></div>
              <div className="mx-auto mt-1 max-w-[12rem] text-sm text-muted-foreground">{s.l}</div>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-10 text-center">
          <Link href="/accuracy" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
            See how this season&apos;s predictions scored <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}

/** Trust band: your strategy stays private. Claims must match the Privacy page (app/privacy/page.tsx). */
function Private() {
  const items = [
    { icon: Lock, t: "Encrypted", d: "In transit (HTTPS everywhere) and at rest in the database." },
    { icon: EyeOff, t: "Private to you", d: "Each account can read only its own team, plans and settings. Other users can't see your strategy." },
    { icon: KeyRound, t: "No FPL password", d: "Just your public team ID. We never sell or share your data." },
  ];
  return (
    <section className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <Reveal className="text-center">
        <h2 className="font-display text-[clamp(1.6rem,4vw,2.6rem)]">Your strategy <span className="text-grad">stays yours</span></h2>
      </Reveal>
      <div className="mt-6 grid gap-2 sm:grid-cols-3 sm:gap-3">
        {items.map((x, i) => (
          <Reveal key={x.t} delay={i * 70}>
            <div className="lp-glass flex h-full gap-3 p-4">
              <x.icon className="mt-0.5 size-5 shrink-0 text-brand" />
              <div>
                <div className="font-semibold">{x.t}</div>
                <p className="mt-0.5 text-sm text-muted-foreground">{x.d}</p>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-4 text-center">
        <Link href="/privacy" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">How we protect your data <ArrowRight className="size-4" /></Link>
      </Reveal>
    </section>
  );
}

// ---- Pricing ----

function Pricing() {
  const tiers = [
    { name: "Free", price: "$0", per: "forever", hl: false, items: FREE_FEATURES },
    { name: PRODUCTS.pro.name, price: PRODUCTS.pro.price, per: PRODUCTS.pro.per, hl: true, items: PRO_FEATURES },
    { name: PRODUCTS.pro_season.name, price: PRODUCTS.pro_season.price, per: PRODUCTS.pro_season.per, hl: false, items: ["Everything in Pro", "Pay once, nothing renews", "Best value for the rest of the season"] },
  ];
  return (
    <section id="pricing" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Pricing</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Research free. <span className="text-grad">Plan with Pro.</span></h2>
        <p className="mt-4 text-muted-foreground">
          Every projection and research page is free, plus your best move each week. Pro plans the weeks ahead: replayed over three
          seasons, planning ahead scored {REPLAY.pro - REPLAY.free} more points a season than week by week. {TRIAL_DAYS} days of Pro free when you connect your team, no card.
        </p>
      </Reveal>
      <div className="mt-14 grid gap-5 md:grid-cols-3">
        {tiers.map((t, i) => (
          <Reveal key={t.name} delay={i * 90}>
            <div className={`lp-glass relative h-full p-7 ${t.hl ? "lp-border md:-translate-y-3" : ""}`}>
              {t.hl ? <span className="bg-grad absolute -top-3 left-7 rounded-full px-3 py-0.5 text-xs font-semibold">{TRIAL_DAYS}-day free trial</span> : null}
              <div className="text-sm font-semibold text-muted-foreground">{t.name}</div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display text-5xl">{t.price}</span>
                <span className="text-sm text-muted-foreground">{t.per}</span>
              </div>
              <ul className="mt-6 space-y-2.5 text-sm">
                {t.items.map((it) => (
                  <li key={it} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand" /> {it}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-8 text-center">
        <Link href="/pricing" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">Full pricing <ArrowRight className="size-4" /></Link>
      </Reveal>
    </section>
  );
}

// ---- FAQ ----



function Faq() {
  return (
    <section id="faq" className="relative mx-auto max-w-3xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="text-center">
        <h2 className="font-display text-[clamp(2rem,5vw,3.4rem)]">Questions</h2>
      </Reveal>
      <div className="mt-10 space-y-3">
        {FAQ.map((f, i) => (
          <Reveal key={f.q} delay={i * 50}>
            <details className="lp-glass group p-5 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="relative overflow-hidden px-4 py-16 text-center sm:px-6 sm:py-28">
      <div className="lp-orb absolute left-1/2 top-1/2 size-[42rem] -translate-x-1/2 -translate-y-1/2 rounded-full" />
      <Reveal className="relative">
        <Trophy className="mx-auto size-10 text-brand" />
        <h2 className="font-display mx-auto mt-5 max-w-3xl text-[clamp(2.2rem,6vw,4.6rem)]">Next deadline&apos;s coming. <span className="text-grad">Be ready.</span></h2>
        <p className="mx-auto mt-4 max-w-md text-muted-foreground">Add your team in under a minute and get your plan for this gameweek.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href={START} className="press bg-grad glow inline-flex items-center gap-2 rounded-md px-7 py-3.5 font-semibold">
            Start free <ArrowRight className="size-4" />
          </Link>
          <Link href={PEEK} className="press inline-flex items-center rounded-md border border-border bg-card/60 px-7 py-3.5 font-semibold backdrop-blur hover:border-brand/60">
            Browse players first
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-center gap-2">
          <LogoMark className="size-6" /> <span>Point Taken · independent, not affiliated with the Premier League</span>
        </div>
        <nav className="flex gap-5 sm:ml-auto">
          <Link href="/guide" className="hover:text-foreground">Guide</Link>
          <Link href="/pricing" className="hover:text-foreground">Pricing</Link>
          <Link href="/terms" className="hover:text-foreground">Terms</Link>
          <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
          <Link href="/refunds" className="hover:text-foreground">Refunds</Link>
        </nav>
      </div>
    </footer>
  );
}

// ---- Rate my team: the first thing to try, no sign-in ----

function RateStrip() {
  return (
    <section id="rate" className="relative mx-auto max-w-4xl scroll-mt-20 px-4 pt-10 sm:px-6 sm:pt-20">
      <Reveal>
        <div className="lp-glass lp-border flex flex-col items-center gap-5 p-6 text-center sm:p-8 md:flex-row md:text-left">
          <div className="grid size-20 shrink-0 place-items-center rounded-full border-4 border-brand font-display text-3xl shadow-[0_0_30px_#22d3ee55]">?</div>
          <div className="flex-1">
            <h2 className="font-display text-3xl sm:text-4xl">Rate your team in <span className="text-grad">10 seconds</span></h2>
            <p className="mt-2 text-sm text-muted-foreground">Type your team name or ID: get a score out of 100, your 3 weakest spots and the best transfer for each. No sign-in.</p>
            <RateForm glassClass="mt-4" />
          </div>
        </div>
      </Reveal>
    </section>
  );
}

// ---- Player cards + compare (live data) ----

/** Tilts its child in 3D towards the pointer. */
function Tilt({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateY(${x * 16}deg) rotateX(${-y * 16}deg) translateY(-6px)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return (
    <div ref={ref} onPointerMove={move} onPointerLeave={leave} className={`transition-transform duration-200 ease-out will-change-transform ${className}`}>
      {children}
    </div>
  );
}

const ROWS: { k: string; l: string; get: (p: ComparePlayer) => number }[] = [
  { k: "OVR", l: "Overall", get: (p) => p.ovr },
  ...ATTRS.map((a) => ({ k: a.key, l: a.label, get: (p: ComparePlayer) => p.attrs[a.key] })),
];

function CompareGlimpse({ a, b }: { a: ComparePlayer; b: ComparePlayer }) {
  const pick = a.xp5 >= b.xp5 ? a : b;
  const gap = Math.abs(a.xp5 - b.xp5);
  const stats: { l: string; va: string; vb: string; win: number }[] = [
    { l: "Next GW xPts", va: a.xp1.toFixed(1), vb: b.xp1.toFixed(1), win: Math.sign(a.xp1 - b.xp1) },
    { l: "Next 5 GWs xPts", va: a.xp5.toFixed(1), vb: b.xp5.toFixed(1), win: Math.sign(a.xp5 - b.xp5) },
    { l: "Chance to start", va: `${Math.round(a.start * 100)}%`, vb: `${Math.round(b.start * 100)}%`, win: Math.sign(a.start - b.start) },
    { l: "Price", va: `£${a.price.toFixed(1)}m`, vb: `£${b.price.toFixed(1)}m`, win: Math.sign(b.price - a.price) },
    { l: "Owned by", va: `${a.own.toFixed(1)}%`, vb: `${b.own.toFixed(1)}%`, win: 0 },
  ];
  const tri = (on: boolean) => <span className={`text-[10px] text-brand ${on ? "" : "invisible"}`}>▲</span>;
  return (
    <div className="lp-glass lp-border p-5 sm:p-7">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
        <div className="truncate font-display text-2xl sm:text-3xl">{a.name}</div>
        <span className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground">vs</span>
        <div className="truncate font-display text-2xl sm:text-3xl">{b.name}</div>
      </div>
      <div className="mt-6 space-y-2.5">
        {ROWS.map((r, i) => {
          const va = r.get(a), vb = r.get(b);
          return (
            <div key={r.k} className="grid grid-cols-[2.2rem_1fr_5.5rem_1fr_2.2rem] items-center gap-2 text-sm">
              <span className="flex items-center justify-end gap-0.5 font-mono tabular-nums">{tri(va > vb)}{va}</span>
              <div className="flex h-2 justify-end overflow-hidden rounded-full bg-muted">
                <div style={{ width: `${va}%`, animationDelay: `${i * 80}ms` }} className={`lp-grow-l h-full rounded-full ${va >= vb ? "bg-grad" : "bg-muted-foreground/50"}`} />
              </div>
              <span className="text-center text-xs text-muted-foreground">{r.l}</span>
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                <div style={{ width: `${vb}%`, animationDelay: `${i * 80}ms` }} className={`lp-grow h-full rounded-full ${vb >= va ? "bg-grad" : "bg-muted-foreground/50"}`} />
              </div>
              <span className="flex items-center gap-0.5 font-mono tabular-nums">{vb}{tri(vb > va)}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-6 grid gap-2 sm:grid-cols-5">
        {stats.map((s) => (
          <div key={s.l} className="flex items-center justify-between rounded-md border border-border bg-background/50 px-3 py-2 sm:block sm:p-2.5 sm:text-center">
            <div className="text-[11px] text-muted-foreground">{s.l}</div>
            <div className="flex items-center justify-center gap-2 font-mono text-sm sm:mt-1">
              <span className={s.win > 0 ? "text-brand" : ""}>{s.va}</span>
              <span className="text-muted-foreground">·</span>
              <span className={s.win < 0 ? "text-brand" : ""}>{s.vb}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 space-y-2">
        {[a, b].map((p) => (
          <div key={p.id} className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
            <span className="w-24 shrink-0 truncate text-xs text-muted-foreground">{p.name}</span>
            {p.fixtures.slice(0, 5).map((f, i) => (
              <span key={i} className={`shrink-0 rounded px-2 py-1 text-[11px] font-medium ${fdrClass(f.fdr)}`}>
                <span className="mr-1">GW{f.gw}</span>{f.opp}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-md border border-brand/30 bg-brand-soft p-3 text-sm">
        <Sparkles className="size-4 text-brand" />
        <span>Over the next 5 gameweeks the model picks <b>{pick.name}</b>{gap >= 0.1 ? <> by <b>{gap.toFixed(1)} pts</b></> : null}.</span>
        <Link href={`/compare?p=${a.id},${b.id}`} className="ml-auto inline-flex items-center gap-1 font-semibold text-brand hover:underline">
          Compare any players <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

function Cards({ data }: { data: Showcase }) {
  return (
    <section id="cards" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Player cards · live</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Every player, rated <span className="text-grad">like a card</span></h2>
        <p className="mt-4 text-muted-foreground">
          An overall rating and six attributes (form, attack, defence, minutes, fixtures, value), all built from the
          same projections as the plan. These are this week&apos;s top three, straight from the model.
        </p>
      </Reveal>
      <div className="mt-14 grid grid-cols-3 justify-items-center gap-3 sm:gap-8">
        {data.cards.map((p, i) => (
          <Reveal key={p.id} delay={i * 120} className="w-full max-w-[230px]">
            <div className="lp-float" style={{ animationDelay: `${i * -1.6}s` }}><Tilt><FutCard p={p} /></Tilt></div>
          </Reveal>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap justify-center gap-2 text-[11px] text-muted-foreground">
        {[["90+", "Elite"], ["80+", "Gold"], ["70+", "Silver"], ["<70", "Bronze"]].map(([n, t]) => (
          <span key={t} className="rounded-full border border-border px-2.5 py-1">{t} {n}</span>
        ))}
      </div>
      <div className="mt-10 text-center">
        <a href="#compare" className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">Put any two head to head <ArrowRight className="size-3.5" /></a>
      </div>
    </section>
  );
}

// ---- Compare players: pick any two of this week's top players ----

const POSITIONS = ["All", "GK", "DEF", "MID", "FWD"] as const;

function PlayerSelect({ id, value, onChange, options, label }: { id: string; value: number; onChange: (v: number) => void; options: ComparePlayer[]; label: string }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full truncate rounded-md border border-border bg-background/70 px-3 py-2.5 text-sm outline-none focus:border-brand">
        {options.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.team} · {p.pos} · £{p.price.toFixed(1)}m</option>)}
      </select>
    </label>
  );
}

function CompareSection({ data }: { data: Showcase }) {
  const pool = data.pool.length >= 2 ? data.pool : data.cards;
  const byId = React.useMemo(() => new Map(pool.map((p) => [p.id, p])), [pool]);
  const [pos, setPos] = React.useState<(typeof POSITIONS)[number]>("All");
  const [ids, setIds] = React.useState<[number, number]>([data.pair[0].id, data.pair[1].id]);
  const opts = pool.filter((p) => pos === "All" || p.pos === pos);
  const best = (q: string, skip = -1) => pool.find((p) => p.pos === q && p.id !== skip);
  // Ready-made matchups from this week's data; ones that can't be built are left out.
  const presets = ([
    ["Top pick vs rival", data.pair[0], data.pair[1]],
    ["Best MID vs best FWD", best("MID"), best("FWD")],
    ["Top 2 defenders", best("DEF"), best("DEF", best("DEF")?.id)],
    ["Premium vs budget", [...pool].sort((a, b) => b.price - a.price)[0], [...pool].filter((p) => p.price <= 6.5).sort((a, b) => b.xp5 - a.xp5)[0]],
  ] as [string, ComparePlayer | undefined, ComparePlayer | undefined][]).filter((m): m is [string, ComparePlayer, ComparePlayer] => !!m[1] && !!m[2] && m[1].id !== m[2].id);
  const setPosition = (q: (typeof POSITIONS)[number]) => {
    setPos(q);
    if (q === "All") return;
    const two = pool.filter((p) => p.pos === q).slice(0, 2);
    if (two.length === 2) setIds([two[0].id, two[1].id]);
  };
  const a = byId.get(ids[0]) ?? data.pair[0];
  const b = byId.get(ids[1]) ?? data.pair[1];
  return (
    <section id="compare" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Compare players · live</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Can&apos;t decide? <span className="text-grad">Put them head to head.</span></h2>
        <p className="mt-4 text-muted-foreground">
          Pick any two of this week&apos;s top players. Ratings, projected points, minutes, price and fixtures side by side,
          and which one the model would pick. In the app you can compare any 2–3 players over 1, 3, 5 or 8 gameweeks.
        </p>
      </Reveal>
      <Reveal className="mx-auto mt-12 max-w-4xl">
        <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
          {presets.map(([label, x, y]) => {
            const on = (ids[0] === x.id && ids[1] === y.id);
            return (
              <button key={label} onClick={() => { setPos("All"); setIds([x.id, y.id]); }}
                className={`press rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-brand bg-brand-soft text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {label}
              </button>
            );
          })}
        </div>
        <div className="lp-glass mb-4 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
          <div className="flex shrink-0 gap-1" role="group" aria-label="Position">
            {POSITIONS.map((q) => (
              <button key={q} onClick={() => setPosition(q)} aria-pressed={pos === q}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${pos === q ? "bg-grad" : "text-muted-foreground hover:text-foreground"}`}>{q}</button>
            ))}
          </div>
          <PlayerSelect id="cmp-a" label="First player" value={a.id} onChange={(v) => setIds([v, v === ids[1] ? ids[0] : ids[1]])} options={opts.some((p) => p.id === a.id) ? opts : [a, ...opts]} />
          <button aria-label="Swap players" onClick={() => setIds([ids[1], ids[0]])} className="press grid size-9 shrink-0 place-items-center self-center rounded-full border border-border hover:border-brand">
            <Shuffle className="size-4" />
          </button>
          <PlayerSelect id="cmp-b" label="Second player" value={b.id} onChange={(v) => setIds([v === ids[0] ? ids[1] : ids[0], v])} options={opts.some((p) => p.id === b.id) ? opts : [b, ...opts]} />
        </div>
        <div key={`${a.id}-${b.id}`}><CompareGlimpse a={a} b={b} /></div>
      </Reveal>
    </section>
  );
}

/** Live countdown to the next FPL deadline, ticking every second. "hero": large, under the hero's tag line;
 * "bar": a compact pill in the sticky header, so it stays on screen while scrolling. Renders after mount so
 * server and client agree. Red while the deadline is pending, so it reads as "act now". */
function Countdown({ gw, at, variant }: { gw: number; at: string; variant: "hero" | "bar" }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, []);
  const ms = now == null ? 0 : new Date(at).getTime() - now;
  if (now == null || ms <= 0) return variant === "hero" ? <span className="mt-5 h-16" aria-hidden /> : null;
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000), sec = Math.floor((ms % 60_000) / 1000);
  const tone = "border-red-400/60 bg-red-500/15 text-red-800 dark:text-red-200";
  const parts: [number, string][] = [...(d ? [[d, "d"] as [number, string]] : []), [h, "h"], [m, "m"], [sec, "s"]];
  if (variant === "bar") {
    return (
      <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold sm:text-sm ${tone}`} aria-label={`Gameweek ${gw} deadline countdown`}>
        <Timer className="size-3.5 shrink-0 sm:size-4" />
        <span className="hidden 2xl:inline">GW{gw} deadline</span><span className="2xl:hidden">GW{gw}</span>
        <span className="font-mono tabular-nums">{parts.map(([v, u]) => `${String(v).padStart(2, "0")}${u}`).join(" ")}</span>
      </span>
    );
  }
  return (
    <div className={`rise mt-5 inline-flex items-center gap-3 rounded-2xl border px-4 py-2.5 backdrop-blur sm:gap-4 sm:px-6 sm:py-3 ${tone}`} role="timer" aria-label={`Gameweek ${gw} deadline countdown`}>
      <span className="flex items-center gap-2 text-left text-xs font-semibold uppercase tracking-widest sm:text-sm">
        <Timer className="size-5 sm:size-6" /><span>GW{gw}<br className="sm:hidden" /> deadline</span>
      </span>
      <span className="flex items-baseline gap-2 sm:gap-3">
        {parts.map(([v, u]) => (
          <span key={u} className="flex items-baseline">
            <span className="font-display text-3xl tabular-nums sm:text-5xl">{String(v).padStart(2, "0")}</span>
            <span className="ml-0.5 text-xs text-muted-foreground sm:text-sm">{u}</span>
          </span>
        ))}
      </span>
    </div>
  );
}

/** Phone-only bar with the two main actions, shown once the hero has scrolled away. */
function MobileCta() {
  const [show, setShow] = React.useState(false);
  React.useEffect(() => {
    const on = () => setShow(window.scrollY > window.innerHeight * 2.2 && window.innerHeight + window.scrollY < document.body.scrollHeight - 400);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <div className={`fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-border/60 bg-background/85 p-3 backdrop-blur-xl transition-transform duration-300 sm:hidden ${show ? "translate-y-0" : "translate-y-full"}`}>
      <a href="#rate" className="flex-1 rounded-md border border-border py-2.5 text-center text-sm font-semibold">Rate my team</a>
      <Link href={START} className="press bg-grad flex-1 rounded-md py-2.5 text-center text-sm font-semibold">Start free</Link>
    </div>
  );
}

// ---- Feature tour: live where we have it, labelled examples where it's about your own team ----

function TourTicker({ data }: { data: Showcase }) {
  return (
    <div>
      <div className="mb-3 text-xs text-muted-foreground">Easiest next 5 fixtures, live · green easy, red hard</div>
      <div className="space-y-1.5">
        {data.ticker.map((r, i) => (
          <div key={r.team} style={{ animationDelay: `${i * 90}ms` }} className="lp-pop grid grid-cols-[3rem_repeat(5,1fr)] items-center gap-1.5">
            <span className="text-sm font-semibold">{r.team}</span>
            {r.fixtures.map((f, j) => (
              <span key={j} className={`truncate rounded px-1 py-1.5 text-center text-[11px] font-medium ${fdrClass(f.fdr)}`}>{f.opp}</span>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-[3rem_repeat(5,1fr)] gap-1.5 text-center font-mono text-[10px] text-muted-foreground">
        <span />{data.gws.map((g) => <span key={g}>GW{g}</span>)}
      </div>
    </div>
  );
}

function TourDiffs({ data }: { data: Showcase }) {
  return (
    <div>
      <div className="mb-3 text-xs text-muted-foreground">Under 10% owned, highest projected over the next 5 GWs · live</div>
      <div className="space-y-2">
        {data.diffs.map((d, i) => (
          <div key={d.id} style={{ animationDelay: `${i * 90}ms` }} className="lp-pop flex items-center gap-3 rounded-md border border-border bg-background/50 px-3 py-2.5 text-sm">
            <span className="w-9 rounded bg-muted px-1.5 py-0.5 text-center text-[10px] font-semibold">{d.pos}</span>
            <span className="flex-1 truncate font-medium">{d.name} <span className="text-muted-foreground">· {d.team}</span></span>
            <span className="hidden font-mono text-xs text-muted-foreground sm:inline">£{d.price.toFixed(1)}m</span>
            <span className="w-14 text-right font-mono text-xs text-muted-foreground">{d.own.toFixed(1)}%</span>
            <span className="w-12 text-right font-display text-xl text-grad">{d.xp5.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const LEAGUE = [
  { n: "Priya", pts: 71, cap: "FWD", mv: 1 },
  { n: "You", pts: 68, cap: "MID", mv: 2, me: true },
  { n: "Jordan", pts: 64, cap: "FWD", mv: -2 },
  { n: "Sam", pts: 59, cap: "MID", mv: 0 },
  { n: "Alex", pts: 52, cap: "FWD", mv: -1 },
];

function TourLeague() {
  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><span className="live-dot" /> Example mini-league, mid-gameweek</div>
      <div className="space-y-1.5">
        {LEAGUE.map((r, i) => (
          <div key={r.n} style={{ animationDelay: `${i * 90}ms` }} className={`lp-pop grid grid-cols-[1.5rem_1fr_3rem_3rem_2rem] items-center gap-2 rounded-md border px-3 py-2.5 text-sm ${r.me ? "border-brand/50 bg-brand-soft" : "border-border bg-background/50"}`}>
            <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
            <span className={r.me ? "font-semibold" : ""}>{r.n}</span>
            <span className="text-[11px] text-muted-foreground">C: {r.cap}</span>
            <span className="text-right font-mono">{r.pts}</span>
            <span className={`text-right text-xs ${r.mv > 0 ? "text-emerald-400" : r.mv < 0 ? "text-rose-400" : "text-muted-foreground"}`}>{r.mv > 0 ? `▲${r.mv}` : r.mv < 0 ? `▼${-r.mv}` : "–"}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-md border border-border bg-background/50 p-3 text-xs text-muted-foreground">
        Live points, your projected overall rank and every mini-league, updated during the gameweek.
      </div>
    </div>
  );
}

function TourAsk({ data }: { data: Showcase }) {
  const [a, b] = data.pair;
  const top = a.xp1 >= b.xp1 ? a : b, other = top === a ? b : a;
  return (
    <div className="space-y-3 text-sm">
      <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-grad px-4 py-2.5">Captain {a.name} or {b.name} this week?</div>
      <div style={{ animationDelay: "400ms" }} className="lp-pop max-w-[90%] rounded-2xl rounded-bl-sm border border-border bg-background/60 px-4 py-3">
        <p><b>{top.name}</b>: {top.xp1.toFixed(1)} projected points next gameweek vs {other.xp1.toFixed(1)} for {other.name}, with a {Math.round(top.start * 100)}% chance to start. Next opponent: {top.fixtures[0]?.opp ?? "–"}.</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {["Players · xPts", "Fixtures", "Your plan"].map((c) => <span key={c} className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">{c}</span>)}
        </div>
      </div>
      <div className="text-xs text-muted-foreground">Answers use this week&apos;s real numbers (above) and cite where they came from. Uses AI credits.</div>
    </div>
  );
}

const CHIPS = [
  { c: "Bench Boost", gw: "GW15", gain: "+6.2", why: "Double gameweek for two of your bench" },
  { c: "Free Hit", gw: "GW16", gain: "+4.2", why: "Blank week: only 7 of your XI play" },
  { c: "Triple Captain", gw: "GW19", gain: "+3.8", why: "Your best forward plays twice" },
  { c: "Wildcard", gw: "Second half", gain: "save", why: "Keep for later: no week beats rolling transfers yet" },
];

function TourChips() {
  return (
    <div>
      <div className="mb-3 text-xs text-muted-foreground">Example chip plan, timed together with transfers</div>
      <div className="space-y-2">
        {CHIPS.map((c, i) => (
          <div key={c.c} style={{ animationDelay: `${i * 110}ms` }} className="lp-pop flex items-center gap-3 rounded-md border border-border bg-background/50 px-3 py-2.5">
            <Layers className="size-4 shrink-0 text-brand" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{c.c} <span className="font-mono text-xs text-muted-foreground">· {c.gw}</span></div>
              <div className="truncate text-xs text-muted-foreground">{c.why}</div>
            </div>
            <span className="font-display text-xl text-grad">{c.gain}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TourAlerts() {
  const notes = [
    { t: "Injury flag", b: "One of your defenders is 50% to play. Your plan has a replacement ready.", ago: "2m" },
    { t: "Deadline in 2 hours", b: "Plan ready: 1 transfer, captain set. Tap to review.", ago: "1h" },
    { t: "Plan updated", b: "New team news moved your captain pick. See why.", ago: "3h" },
  ];
  return (
    <div className="mx-auto max-w-sm space-y-2.5">
      <div className="mb-1 text-center text-xs text-muted-foreground">Example notifications on your phone</div>
      {notes.map((n, i) => (
        <div key={n.t} style={{ animationDelay: `${i * 160}ms` }} className="lp-pop flex gap-3 rounded-2xl border border-border bg-background/70 p-3 shadow-lg backdrop-blur">
          <LogoMark className="size-9 shrink-0" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="flex items-center"><span className="font-semibold">{n.t}</span><span className="ml-auto text-[11px] text-muted-foreground">{n.ago}</span></div>
            <div className="text-muted-foreground">{n.b}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Tour({ data }: { data: Showcase }) {
  const tabs = [
    { k: "Fixtures", icon: Gauge, h: "Fixture ticker", d: "How easy every club's next 1, 3, 5 or 8 games are, separately for attack and defence, from opponents' current form.", el: <TourTicker data={data} />, href: "/fixtures" },
    { k: "Differentials", icon: Search, h: "Differentials", d: "Low-owned players the model rates highly, with why: fixtures, minutes, underlying stats and form.", el: <TourDiffs data={data} />, href: "/differentials" },
    { k: "Live", icon: Radio, h: "Live points & mini-leagues", d: "Follow the gameweek: live points, projected rank and where you stand in every league.", el: <TourLeague />, href: START },
    { k: "Ask AI", icon: Brain, h: "Ask AI", d: "Ask about captains, hits or chips in plain words. Answers quote the app's own numbers, never guesses.", el: <TourAsk data={data} />, href: START },
    { k: "Chips", icon: Layers, h: "Chip timing", d: "The week each chip earns most, planned together with your transfers, with the squad it needs.", el: <TourChips />, href: START },
    { k: "Alerts", icon: ShieldCheck, h: "Injury & deadline alerts", d: "A push when one of your players is flagged, and a nudge before every deadline.", el: <TourAlerts />, href: START },
  ];
  const [i, setI] = React.useState(0);
  const [auto, setAuto] = React.useState(true);
  const [seen, setSeen] = React.useState(false); // rotate only while the tour is on screen
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  React.useEffect(() => {
    if (!auto || !seen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % tabs.length), 6000);
    return () => clearInterval(t);
  }, [auto, seen, tabs.length]);
  const t = tabs[i];
  return (
    <section ref={ref} id="tour" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-24">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">A closer look</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Take the <span className="text-grad">tour</span></h2>
      </Reveal>
      <Reveal className="mt-10">
        <div role="tablist" className="mx-auto flex max-w-3xl flex-wrap justify-center gap-2">
          {tabs.map((x, j) => (
            <button
              key={x.k} role="tab" aria-selected={i === j}
              onClick={() => { setI(j); setAuto(false); }}
              className={`press relative inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-3.5 py-1.5 text-sm transition-colors ${i === j ? "border-transparent bg-grad font-semibold" : "border-border bg-card/60 text-muted-foreground hover:text-foreground"}`}
            >
              <x.icon className="size-3.5" /> {x.k}
              {i === j && auto && seen ? <span key={i} className="lp-progress absolute inset-x-0 bottom-0 h-0.5 bg-white/70" /> : null}
            </button>
          ))}
        </div>
        <div className="lp-glass lp-border mt-8 grid gap-8 p-6 sm:p-8 md:grid-cols-[1fr_1.4fr]">
          <div key={`t${i}`} className="lp-swap flex flex-col">
            <t.icon className="size-7 text-brand" />
            <h3 className="font-display mt-4 text-3xl sm:text-4xl">{t.h}</h3>
            <p className="mt-3 text-muted-foreground">{t.d}</p>
            <Link href={t.href} className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline md:mt-auto">
              {t.href === START ? "Start free to use it" : `Open ${t.k.toLowerCase()}`} <ArrowRight className="size-3.5" />
            </Link>
          </div>
          <div key={`p${i}`} className="lp-swap min-h-[18rem]">{t.el}</div>
        </div>
      </Reveal>
    </section>
  );
}

export function Landing({ showcase }: { showcase: Showcase | null }) {
  return (
    <div className="lp relative overflow-x-clip">
      <SiteBeacon start={START} />
      <Header deadline={showcase?.deadline ?? null} />
      <Hero deadline={showcase?.deadline ?? null} xi={showcase?.heroXi ?? null} />
      <Marquee />
      <Glance />
      <RateStrip />
      <How />
      {showcase?.models ? <ModelSection data={showcase} /> : null}
      <Engine />
      {showcase ? <Cards data={showcase} /> : null}
      {showcase ? <CompareSection data={showcase} /> : null}
      {showcase ? <Tour data={showcase} /> : null}
      <Features />
      <Proof />
      <Private />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
      <MobileCta />
    </div>
  );
}
