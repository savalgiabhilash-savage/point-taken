import { Shirt, ClipboardList, Users, CalendarDays, Ellipsis, type LucideIcon } from "lucide-react";

// The app's 5 top-level tabs, one per job: my team, plan my moves, find players, this gameweek, everything else. Each has its own colour (header stripe and tag, active nav)
// and pill sub-tabs. Colours are cool hues only: green, red and amber carry data meaning in this app. Page URLs are unchanged, so old links still work.
export type Section = {
  key: string;
  label: string;
  Icon: LucideIcon;
  color: string;
  pages: { href: string; label: string; owner?: boolean }[];
};

export const SECTIONS: Section[] = [
  {
    key: "team", label: "My Team", Icon: Shirt, color: "#22d3ee",
    pages: [
      { href: "/team", label: "Squad" },
      { href: "/news", label: "News" },
      { href: "/leagues", label: "Rivals" },
      { href: "/review", label: "Review" },
    ],
  },
  {
    key: "plan", label: "Plan", Icon: ClipboardList, color: "#818cf8",
    pages: [
      { href: "/optimizer", label: "Transfers" },
      { href: "/chips", label: "Chips" },
      { href: "/best", label: "Best XI" },
      { href: "/rate", label: "Rate" },
    ],
  },
  {
    key: "players", label: "Players", Icon: Users, color: "#60a5fa",
    pages: [
      { href: "/players", label: "All players" },
      { href: "/ceiling", label: "Ceiling" },
      { href: "/form", label: "Form" },
      { href: "/differentials", label: "Differentials" },
      { href: "/compare", label: "Compare" },
      { href: "/set-pieces", label: "Set pieces" },
      { href: "/market", label: "Prices" },
    ],
  },
  {
    key: "gameweek", label: "Gameweek", Icon: CalendarDays, color: "#c084fc",
    pages: [
      { href: "/preview", label: "Preview" },
      { href: "/fixtures", label: "Fixtures" },
      { href: "/lineups", label: "Line-ups" },
      { href: "/stats", label: "Stats" },
    ],
  },
  {
    // Ask AI is the chat bubble on every screen (components/ask-bubble.tsx), not a page. The Lab's four pages share
    // one pill; its own step bar (components/lab-shell.tsx) moves between them.
    key: "more", label: "More", Icon: Ellipsis, color: "#7dd3fc",
    pages: [
      { href: "/guide", label: "Guide" },
      { href: "/lab", label: "Model Lab" },
      { href: "/accuracy", label: "Accuracy" },
      { href: "/pricing", label: "Pricing" },
      { href: "/docs", label: "Docs", owner: true }, // owner only; /docs is also gated server-side
      { href: "/control", label: "Control room", owner: true }, // owner only; gated server-side too
    ],
  },
];

export const sectionFor = (path: string) =>
  SECTIONS.find((s) => s.pages.some((p) => path === p.href || path.startsWith(p.href + "/")));

/** A section colour used as text: mixed toward the text colour so it stays readable in both themes. */
export const inkMix = (hex: string, pct = 70) => `color-mix(in srgb, ${hex} var(--ink, ${pct}%), var(--foreground))`;
export const tint = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

/** A section's pages this viewer may see (Docs only for the owner). */
export const visiblePages = (s: Section, owner: boolean) => s.pages.filter((p) => !p.owner || owner);
