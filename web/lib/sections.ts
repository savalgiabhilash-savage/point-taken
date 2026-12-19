import { Shirt, ClipboardList, Users, CalendarDays, Ellipsis, type LucideIcon } from "lucide-react";
import type { Goal } from "@/lib/play-style";

// The app's 5 top-level tabs, one per job: my team, plan my moves, find players, this gameweek, everything else. Each has its own colour (header stripe and tag, active nav)
// and pill sub-tabs. Colours are cool hues only: green, red and amber carry data meaning in this app. Page URLs are unchanged, so old links still work.
export type Section = {
  key: string;
  label: string;
  Icon: LucideIcon;
  color: string;
  pages: Page[];
};
/** `views`: other addresses that are part of the same page (the four views of All players). `goals`: the page can be turned
 *  off, and "Keep it simple" keeps it only for these goals (no `goals` = always shown). */
export type Page = { href: string; label: string; owner?: boolean; views?: string[]; goals?: Goal[] };

/** All players is one page with a switch (components/players-header.tsx); each view keeps its own address. */
export const PLAYER_VIEWS = [
  { href: "/players", label: "Projected", what: "Everyone, by projected points" },
  { href: "/ceiling", label: "Ceiling", what: "Who can score the most on a good day" },
  { href: "/form", label: "In form", what: "Clubs and players doing well lately" },
  { href: "/differentials", label: "Differentials", what: "Low-owned players we rate highly" },
] as const;

export const SECTIONS: Section[] = [
  {
    key: "team", label: "My Team", Icon: Shirt, color: "#22d3ee",
    pages: [
      { href: "/team", label: "Squad" },
      { href: "/news", label: "News" },
      { href: "/leagues", label: "Rivals", goals: ["mini_league"] },
      { href: "/review", label: "Review", goals: ["mini_league", "rank"] },
    ],
  },
  {
    key: "plan", label: "Plan", Icon: ClipboardList, color: "#818cf8",
    pages: [
      { href: "/optimizer", label: "Transfers" },
      { href: "/chips", label: "Chips", goals: ["chips", "long_term", "rank"] },
      { href: "/best", label: "Best XI", goals: ["this_gw"] },
      { href: "/rate", label: "Rate", goals: ["this_gw", "rank"] },
    ],
  },
  {
    key: "players", label: "Players", Icon: Users, color: "#60a5fa",
    pages: [
      { href: "/players", label: "All players", views: PLAYER_VIEWS.map((v) => v.href) },
      { href: "/compare", label: "Compare", goals: ["long_term", "mini_league"] },
      { href: "/set-pieces", label: "Set pieces", goals: ["this_gw"] },
      { href: "/market", label: "Prices", goals: ["long_term"] },
    ],
  },
  {
    key: "gameweek", label: "Gameweek", Icon: CalendarDays, color: "#c084fc",
    pages: [
      { href: "/preview", label: "Preview" },
      { href: "/fixtures", label: "Fixtures" },
      { href: "/lineups", label: "Line-ups", goals: ["this_gw"] },
      { href: "/stats", label: "Stats", goals: ["rank"] },
    ],
  },
  {
    // Ask AI is the chat bubble on every screen (components/ask-bubble.tsx), not a page. The Lab's four pages share
    // one pill; its own step bar (components/lab-shell.tsx) moves between them.
    key: "more", label: "More", Icon: Ellipsis, color: "#7dd3fc",
    pages: [
      { href: "/more", label: "All features" },
      { href: "/guide", label: "Guide" },
      { href: "/lab", label: "Model Lab", goals: [] },
      { href: "/accuracy", label: "Accuracy", goals: [] },
      { href: "/pricing", label: "Pricing", goals: [] },
      { href: "/docs", label: "Docs", owner: true }, // owner only; /docs is also gated server-side
      { href: "/control", label: "Control room", owner: true }, // owner only; gated server-side too
    ],
  },
];

export const sectionFor = (path: string) =>
  SECTIONS.find((s) => pageFor(s.pages, path));

/** The page a path belongs to, its views and sub-pages included. */
export const pageFor = (pages: Page[], path: string) =>
  pages.find((p) => (p.views ?? [p.href]).some((h) => path === h || path.startsWith(h + "/")));

/** A section colour used as text: mixed toward the text colour so it stays readable in both themes. */
export const inkMix = (hex: string, pct = 70) => `color-mix(in srgb, ${hex} var(--ink, ${pct}%), var(--foreground))`;
export const tint = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

/** A section's pages this viewer sees: Docs only for the owner, and not the ones they turned off (lib/use-pages.ts),
 *  except while they are on it. */
export const visiblePages = (s: Section, owner: boolean, off: string[], path: string) =>
  s.pages.filter((p) => (!p.owner || owner) && (!off.includes(p.href) || pageFor([p], path)));

/** The pages that can be turned off. */
export const OPTIONAL_PAGES = SECTIONS.flatMap((s) => s.pages).filter((p) => p.goals);

/** "Keep it simple": what to turn off for these goals. */
export const pagesOffFor = (goals: Goal[]) => OPTIONAL_PAGES.filter((p) => !p.goals!.some((g) => goals.includes(g))).map((p) => p.href);
