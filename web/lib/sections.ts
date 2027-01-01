import { Shirt, ClipboardList, Users, Ellipsis, type LucideIcon } from "lucide-react";
import type { Goal, Need } from "@/lib/play-style";

// The app's 4 top-level tabs, one per job: my team this week, plan my moves, find players, everything else. Each has its own colour (header stripe and tag, active nav)
// and pill sub-tabs. Colours are cool hues only: green, red and amber carry data meaning in this app. Page URLs are unchanged, so old links still work.
export type Section = {
  key: string;
  label: string;
  Icon: LucideIcon;
  color: string;
  pages: Page[];
};
/** `views`: other addresses that are part of the same page (the four views of All players). `needs`: the page can be turned
 *  off, and the interview keeps it only for these goals or answers (no `needs` = always shown: one main page per tab). */
export type Page = { href: string; label: string; owner?: boolean; views?: string[]; needs?: (Goal | Need)[] };

/** All players is one page with a switch (components/players-header.tsx); each view keeps its own address. */
export const PLAYER_VIEWS: (Page & { what: string })[] = [
  { href: "/players", label: "Projected", what: "Everyone, by projected points" },
  { href: "/ceiling", label: "Ceiling", what: "Who can score the most on a good day", needs: ["ceiling"] },
  { href: "/form", label: "In form", what: "Clubs and players doing well lately", needs: ["form"] },
  { href: "/differentials", label: "Differentials", what: "Low-owned players we rate highly", needs: ["low_owned"] },
];

export const SECTIONS: Section[] = [
  {
    // This gameweek lives with your team: the preview is what's coming for your squad, Rivals what it means in your leagues.
    key: "team", label: "My Team", Icon: Shirt, color: "#22d3ee",
    pages: [
      { href: "/team", label: "Squad" },
      { href: "/preview", label: "This GW" },
      { href: "/leagues", label: "Rivals", needs: ["mini_league"] },
      { href: "/news", label: "News", needs: ["news"] },
      { href: "/review", label: "Review", needs: ["review"] },
      { href: "/notifications", label: "Notifications" },
    ],
  },
  {
    key: "plan", label: "Plan", Icon: ClipboardList, color: "#818cf8",
    pages: [
      { href: "/optimizer", label: "Transfers" },
      { href: "/chips", label: "Chips", needs: ["chips"] },
      { href: "/best", label: "Best XI", needs: ["best"] },
      { href: "/experts", label: "Experts", needs: ["experts"] },
      { href: "/rate", label: "Rate", needs: ["rate"] },
    ],
  },
  {
    key: "players", label: "Players", Icon: Users, color: "#60a5fa",
    pages: [
      { href: "/players", label: "All players", views: PLAYER_VIEWS.map((v) => v.href) },
      { href: "/fixtures", label: "Fixtures", needs: ["fixtures"] },
      { href: "/lineups", label: "Line-ups", needs: ["lineups"] },
      { href: "/compare", label: "Compare", needs: ["compare"] },
      { href: "/set-pieces", label: "Set pieces", needs: ["set_pieces"] },
      { href: "/market", label: "Prices", needs: ["prices"] },
      { href: "/stats", label: "Stats", needs: ["stats"] },
    ],
  },
  {
    // Ask AI is the chat bubble on every screen (components/ask-bubble.tsx), not a page. The Lab's four pages share
    // one pill; its own step bar (components/lab-shell.tsx) moves between them.
    key: "more", label: "More", Icon: Ellipsis, color: "#7dd3fc",
    pages: [
      { href: "/more", label: "All features" },
      { href: "/guide", label: "Guide" },
      { href: "/accuracy", label: "Accuracy", needs: ["accuracy"] },
      { href: "/lab", label: "Model Lab", needs: ["lab"] },
      { href: "/pricing", label: "Pricing", needs: [] },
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
export const OPTIONAL_PAGES = SECTIONS.flatMap((s) => s.pages).flatMap((p) => (p.href === "/players" ? PLAYER_VIEWS : [p])).filter((p) => p.needs);

/** A section's switches: its pages, with the views of All players listed as well. */
export const switchesOf = (s: Section): Page[] =>
  s.pages.filter((p) => !p.owner).flatMap((p) => (p.href === "/players" ? [p, ...PLAYER_VIEWS.filter((v) => v.needs)] : [p]));

/** What to turn off for these goals and interview answers. */
export const pagesOffFor = (wants: (Goal | Need)[]) => OPTIONAL_PAGES.filter((p) => !p.needs!.some((n) => wants.includes(n))).map((p) => p.href);
