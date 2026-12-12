"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight, Brain, CalendarRange, ChevronDown, Crown, Gauge, Layers, LineChart, Radio, ScanLine, Search,
  ShieldCheck, Sparkles, Trophy, Wand2,
} from "lucide-react";
import { LogoMark } from "@/components/nav";
import { HeroCanvas } from "@/components/landing/hero-canvas";
import { CREDIT_COST, FREE_CREDITS, PRODUCTS, PRO_CREDITS } from "@/lib/pricing";
import { FAQ } from "@/lib/landing-content";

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

function Header() {
  const [solid, setSolid] = React.useState(false);
  React.useEffect(() => {
    const on = () => setSolid(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${solid ? "border-b border-border/60 bg-background/70 backdrop-blur-xl" : ""}`}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <LogoMark className="size-8 drop-shadow-[0_4px_12px_rgba(34,211,238,.35)]" />
          <span className="text-grad">Point Taken</span>
        </Link>
        <nav className="ml-6 hidden gap-6 text-sm text-muted-foreground md:flex">
          <a href="#how" className="hover:text-foreground">How it works</a>
          <a href="#features" className="hover:text-foreground">Features</a>
          <a href="#pricing" className="hover:text-foreground">Pricing</a>
          <a href="#faq" className="hover:text-foreground">FAQ</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href={START} className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:block">Sign in</Link>
          <Link href={START} className="press bg-grad glow rounded-md px-4 py-2 text-sm font-semibold">Start free</Link>
        </div>
      </div>
    </header>
  );
}

/** Sticky hero: the pitch assembles as you scroll through ~2.4 screens. */
function Hero() {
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
      <div className="sticky top-0 h-dvh overflow-hidden">
        <div className="lp-beam lp-beam-l" />
        <div className="lp-beam lp-beam-r" />
        <div className="lp-grid absolute inset-0" />
        <HeroCanvas progress={progress} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent" />

        {/* Phase A: the promise */}
        <div className="lp-phase-a absolute inset-x-0 top-0 flex flex-col items-center px-5 pt-28 text-center sm:pt-32">
          <span className="rise inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
            <span className="live-dot size-1.5 rounded-full bg-brand" /> Fantasy Premier League, planned by numbers
          </span>
          <h1 className="font-display rise mt-5 max-w-4xl text-[clamp(2.6rem,8.5vw,6.5rem)] [animation-delay:80ms]">
            Your FPL team,<br /><span className="text-grad">planned to the point.</span>
          </h1>
          <p className="rise mt-5 max-w-xl text-base text-muted-foreground sm:text-lg [animation-delay:160ms]">
            Point Taken projects every player for every gameweek, then plans your transfers, captain and chips, and shows you why.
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
            Then a week-by-week plan for transfers and chips. <span className="text-foreground/70">Example XI shown.</span>
          </p>
        </div>
      </div>
    </section>
  );
}

const MARQUEE = ["Captain pick", "Transfer plan", "Chip timing", "Live rank", "Mini-leagues", "Fixture ticker", "Differentials", "Compare players", "Best XI", "Ask AI", "Injury alerts", "Screenshot import"];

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
    <section id="how" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-24 sm:px-6">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">How it helps</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Three steps from <span className="text-grad">gut feel</span> to an FPL plan</h2>
      </Reveal>
      <div className="mt-16 grid gap-10 md:grid-cols-2 md:gap-16">
        <div>
          {STEPS.map((s, i) => (
            <div key={s.k} data-i={i} ref={(el) => { refs.current[i] = el; }} className="flex min-h-[48vh] items-center md:min-h-[70vh]">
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

// ---- Features ----

const FEATURES = [
  { icon: CalendarRange, t: "Multi-week transfer plan", d: "When to move, roll or take a −4 over the weeks ahead (you pick how far), with your squad for every week.", big: true },
  { icon: Crown, t: "Captain pick", d: "Captain and vice from the best projected XI, with how safe each pick is." },
  { icon: Layers, t: "Chip timing", d: "The best week for Wildcard, Free Hit, Bench Boost and Triple Captain, and the exact moves." },
  { icon: Radio, t: "Live points & mini-leagues", d: "Live points and your rank in every league during a gameweek." },
  { icon: Brain, t: "Ask AI", d: "Ask about captains, hits and chips. It only quotes real numbers from the app." },
  { icon: Gauge, t: "Fixture ticker", d: "How easy every club's next 1, 3, 5 or 8 games are, for attack or defence." },
  { icon: Search, t: "Differentials & compare", d: "Low-owned players the model rates, and any 2–3 players side by side." },
  { icon: ShieldCheck, t: "Injury & deadline alerts", d: "A nudge when one of your players is flagged, and before every deadline." },
];

function Features() {
  return (
    <section id="features" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-24 sm:px-6">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Every FPL tool in one place</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Built for the <span className="text-grad">decisions</span> that cost points</h2>
      </Reveal>
      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <Reveal key={f.t} delay={(i % 3) * 80} className={f.big ? "sm:col-span-2" : ""}>
            <Spot className="lp-glass h-full p-6">
              <f.icon className="size-6 text-brand" />
              <h3 className="mt-4 text-lg font-semibold">{f.t}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.d}</p>
            </Spot>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ---- Proof: true numbers only ----

function Proof() {
  const stats = [
    { n: 89550, s: "", l: "player-gameweeks the model was tested on" },
    { n: 3, s: "", l: "past seasons replayed, week by week" },
    { n: 2, s: " hrs", l: "between data refreshes, all season" },
    { n: 4, s: "", l: "chips timed in each half of the season" },
  ];
  return (
    <section className="relative overflow-hidden border-y border-border/60 py-20">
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

// ---- Pricing ----

function Pricing() {
  const tiers = [
    { name: "Free", price: "$0", per: "forever", hl: false, items: ["Projections for every player", "Transfer plan, captain & chips, re-planned automatically", "Planner, fixtures, live rank", `${FREE_CREDITS} AI credits a month`] },
    { name: PRODUCTS.pro.name, price: PRODUCTS.pro.price, per: PRODUCTS.pro.per, hl: true, items: ["Everything in Free", `${PRO_CREDITS} AI credits a month`, "Cancel any time"] },
    { name: PRODUCTS.season.name, price: PRODUCTS.season.price, per: PRODUCTS.season.per, hl: false, items: ["Everything in Free", "Use your own Claude API key", "No credits needed, until 31 July"] },
  ];
  return (
    <section id="pricing" className="relative mx-auto max-w-6xl scroll-mt-20 px-4 py-24 sm:px-6">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">Pricing</p>
        <h2 className="font-display mt-3 text-[clamp(2rem,5vw,3.6rem)]">Free to plan. <span className="text-grad">Pay only for AI.</span></h2>
        <p className="mt-4 text-muted-foreground">
          Credits are only for things that cost money to run: Ask AI ({CREDIT_COST.assistant}), a screenshot import ({CREDIT_COST.team_upload}), an on-demand re-plan ({CREDIT_COST.optimize}).
        </p>
      </Reveal>
      <div className="mt-14 grid gap-5 md:grid-cols-3">
        {tiers.map((t, i) => (
          <Reveal key={t.name} delay={i * 90}>
            <div className={`lp-glass relative h-full p-7 ${t.hl ? "lp-border md:-translate-y-3" : ""}`}>
              {t.hl ? <span className="bg-grad absolute -top-3 left-7 rounded-full px-3 py-0.5 text-xs font-semibold">Most credits</span> : null}
              <div className="text-sm font-semibold text-muted-foreground">{t.name}</div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display text-5xl">{t.price}</span>
                <span className="text-sm text-muted-foreground">{t.per}</span>
              </div>
              <ul className="mt-6 space-y-2.5 text-sm">
                {t.items.map((it) => (
                  <li key={it} className="flex gap-2"><Sparkles className="mt-0.5 size-4 shrink-0 text-brand" /> {it}</li>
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
    <section id="faq" className="relative mx-auto max-w-3xl scroll-mt-20 px-4 py-24 sm:px-6">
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
    <section className="relative overflow-hidden px-4 py-28 text-center sm:px-6">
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

export function Landing() {
  return (
    <div className="lp relative overflow-x-clip">
      <Header />
      <Hero />
      <Marquee />
      <How />
      <Features />
      <Proof />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </div>
  );
}
