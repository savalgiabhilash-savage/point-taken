"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SECTIONS, sectionFor, inkMix, tint, visiblePages, pageFor } from "@/lib/sections";
import { useOwner } from "@/lib/use-owner";
import { usePagesOff } from "@/lib/use-pages";
import { AccountMenu } from "@/components/auth-button";
import { ChevronDown } from "lucide-react";
import { CommandButton } from "@/components/command-box";
import { ActiveModelChip } from "@/components/active-model";
import { NewsBadge } from "@/components/player-news";
import { NotificationBell } from "@/components/notification-bell";

/**
 * The logo: a captain's "C" on a slanted broadcast tag, with the ball as its full stop: "Captain. Full stop."
 * The weekly call every FPL manager agonises over, made decisively. Same artwork as app/icon.svg.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = React.useId();
  return (
    <svg aria-hidden viewBox="0 0 512 512" className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <rect x="62" y="20" width="388" height="472" rx="40" fill={`url(#${id})`} transform="translate(256 256) skewX(-12) translate(-256 -256)" />
      <path d="M 330 168 A 112 112 0 1 0 330 344" fill="none" stroke="#0a1024" strokeWidth="64" />
      <circle cx="362" cy="256" r="34" fill="#0a1024" />
      <path d="M 362 241 l 14.3 10.4 -5.5 16.8 h -17.6 l -5.5 -16.8 z" fill="#22d3ee" opacity=".9" />
    </svg>
  );
}

function Logo() {
  return (
    // "/" sends signed-in users to My Team and shows visitors the home page
    <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap font-display text-lg">
      <LogoMark className="size-8 drop-shadow-[0_4px_12px_rgba(34,211,238,.35)]" />
      <span className="text-grad">Point Taken</span>
    </Link>
  );
}

// One nav item, shared by the phone bar and the desktop sidebar: icon + condensed-caps label. Active: the tab's
// colour (mixed toward the text colour for contrast), a soft tint, and a scoreboard-style indicator bar (top
// edge on the phone bar, left edge in the sidebar).
function Item({
  s,
  active,
  vertical,
  open,
  onSelect,
}: {
  s: (typeof SECTIONS)[number];
  active: boolean;
  vertical: boolean;
  open?: boolean;
  onSelect?: () => void;
}) {
  const { Icon } = s;
  return (
    <Link
      href={s.pages[0].href}
      onClick={onSelect}
      aria-expanded={open}
      aria-current={active ? "page" : undefined}
      className={`press relative flex items-center rounded-lg font-display transition-colors ${
        vertical ? "min-h-11 gap-3 px-3 text-[17px] tracking-wide" : "min-h-14 min-w-0 flex-auto flex-col justify-center gap-0.5 text-xs min-[400px]:text-[13px]"
      } ${active ? "" : "text-muted-foreground hover:text-foreground"}`}
      style={active ? { color: inkMix(s.color, 80), backgroundColor: tint(s.color, 0.12) } : undefined}
    >
      {active && (
        <span
          aria-hidden
          className={vertical ? "absolute inset-y-2 left-0 w-1 rounded-r" : "absolute inset-x-4 top-0 h-[3px] rounded-b"}
          style={{ backgroundColor: s.color, boxShadow: `0 0 12px ${tint(s.color, 0.8)}` }}
        />
      )}
      <Icon aria-hidden className="size-5" />
      {s.label}
      {open !== undefined ? (
        <ChevronDown aria-hidden className={`ml-auto size-4 opacity-60 transition-transform ${open ? "" : "-rotate-90"}`} />
      ) : null}
    </Link>
  );
}

/** Desktop and tablet (md+): a left sidebar with the app name, the 4 tabs with every page listed under each,
 *  and the account menu. */
/** No app menu here: the public landing page has its own header, and first-time setup is one thing at a time. */
const BARE = ["/", "/welcome", "/setup"];

export function Sidebar() {
  const path = usePathname();
  const owner = useOwner();
  const off = usePagesOff();
  const cur = sectionFor(path);
  // Tabs start collapsed; the one you select (or are on) opens to show its pages. Accordion: one open at a time.
  const [openKey, setOpenKey] = React.useState<string | null>(cur?.key ?? null);
  // Moving to another tab's page opens that tab (adjusted during render, not in an effect).
  const [seenKey, setSeenKey] = React.useState(cur?.key);
  if (seenKey !== cur?.key) {
    setSeenKey(cur?.key);
    setOpenKey(cur?.key ?? null);
  }
  if (BARE.includes(path)) return null;
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-border bg-sidebar/70 px-3 py-5 md:flex lg:w-60">
      <div className="px-2"><Logo /></div>
      <div className="mt-6 flex items-center gap-2">
        <div className="min-w-0 flex-1"><CommandButton /></div>
        <NotificationBell />
      </div>
      <nav aria-label="Main" className="mt-4 flex min-h-0 flex-col gap-1 overflow-y-auto [scrollbar-width:none]">
        {SECTIONS.map((s) => (
          <div key={s.key}>
            <Item s={s} active={cur?.key === s.key} vertical open={openKey === s.key} onSelect={() => setOpenKey(s.key)} />
            <ul className={`mb-2 ml-[1.375rem] mt-0.5 border-l border-border pl-3 ${openKey === s.key ? "" : "hidden"}`}>
              {visiblePages(s, owner, off, path).map((p, _i, all) => {
                const on = pageFor(all, path)?.href === p.href;
                return (
                  <li key={p.href}>
                    <Link
                      href={p.href}
                      aria-current={on ? "page" : undefined}
                      className={`flex min-h-9 items-center rounded-md px-2 text-sm ${on ? "font-semibold" : "text-muted-foreground hover:text-foreground"}`}
                      style={on ? { color: inkMix(s.color) } : undefined}
                    >
                      {p.label}
                      {p.href === "/news" ? <NewsBadge /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="mt-auto space-y-2 pt-3">
        {/* Which model every plan on screen comes from (Point Taken's unless a Lab model is active) */}
        <ActiveModelChip />
        <AccountMenu placement="side" />
      </div>
    </aside>
  );
}

/** Phones: a slim top bar (app name + account) and a floating glass tab bar at the bottom. */
export function MobileTop() {
  const path = usePathname();
  if (BARE.includes(path)) return null;
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/70 bg-background/80 px-3 backdrop-blur-xl md:hidden">
      {/* Logo, with the planning model as a small line under the wordmark; the icons on the right never shrink, so the
          account button always fits on a 360px screen. */}
      <div className="flex min-w-0 items-center gap-2">
        <Link href="/" aria-label="Point Taken home" className="shrink-0">
          <LogoMark className="size-8 drop-shadow-[0_4px_12px_rgba(34,211,238,.35)]" />
        </Link>
        <div className="min-w-0">
          <Link href="/" className="block truncate font-display text-lg leading-tight"><span className="text-grad">Point Taken</span></Link>
          <ActiveModelChip compact />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <CommandButton compact />
        <NotificationBell placement="top" />
        <AccountMenu placement="top" />
      </div>
    </header>
  );
}

export function MobileTabs() {
  const path = usePathname();
  const cur = sectionFor(path);
  if (BARE.includes(path)) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-3 bottom-[max(.75rem,env(safe-area-inset-bottom))] z-40 flex gap-0.5 rounded-2xl border border-border bg-card/85 p-1.5 shadow-[0_12px_40px_-12px_rgba(0,0,0,.6)] backdrop-blur-xl native:hidden md:hidden"
    >
      {SECTIONS.map((s) => <Item key={s.key} s={s} active={cur?.key === s.key} vertical={false} />)}
    </nav>
  );
}
