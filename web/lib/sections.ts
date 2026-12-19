import { Shirt, Search, Sparkles, FlaskConical, LifeBuoy, type LucideIcon } from "lucide-react";

// The app's 5 top-level tabs, one per job (MECE). Each has its own colour (header stripe and tag, active nav)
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
      { href: "/team", label: "Live & squad" },
      { href: "/news", label: "News" },
      { href: "/optimizer", label: "Transfers" },
      { href: "/chips", label: "Chips" },
      { href: "/leagues", label: "Rivals" },
      { href: "/rate", label: "Rate" },
      { href: "/review", label: "Review" },
    ],
  },
  {
    key: "scout", label: "Scout", Icon: Search, color: "#60a5fa",
    pages: [
      { href: "/players", label: "Players" },
      { href: "/ceiling", label: "Ceiling" },
      { href: "/form", label: "Form" },
      { href: "/differentials", label: "Differentials" },
      { href: "/fixtures", label: "Fixtures" },
      { href: "/compare", label: "Compare" },
      { href: "/lineups", label: "Line-ups" },
      { href: "/set-pieces", label: "Set pieces" },
      { href: "/market", label: "Market" },
      { href: "/stats", label: "Stats" },
    ],
  },
  {
    key: "predict", label: "Predict", Icon: Sparkles, color: "#818cf8",
    pages: [
      { href: "/best", label: "Best XI" },
      { href: "/preview", label: "Preview" },
      { href: "/accuracy", label: "Accuracy" },
    ],
  },
  {
    // Model Lab (Pro): your own model and planning decisions. Every decision screen says which model made it.
    key: "lab", label: "Lab", Icon: FlaskConical, color: "#c084fc",
    pages: [
      { href: "/lab", label: "My model" },
      { href: "/lab/decisions", label: "Decisions" },
      { href: "/lab/plans", label: "Side by side" },
      { href: "/lab/replay", label: "Replay" },
    ],
  },
  {
    // Ask AI is the chat bubble on every screen (components/ask-bubble.tsx), not a page.
    key: "help", label: "Help", Icon: LifeBuoy, color: "#7dd3fc",
    pages: [
      { href: "/guide", label: "Guide" },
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
