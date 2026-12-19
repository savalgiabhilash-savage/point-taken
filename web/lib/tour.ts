import { SETUP_SEEN } from "@/lib/walkthrough";

// The guided tour (components/tour.tsx): it opens each page in turn, lights up the part that matters and explains it
// in a popup. One stop per sub-tab, grouped by tab, so a new page needs a line here.
export type Stop = {
  tab: string; // key in lib/sections.ts
  href: string;
  page: string; // the sub-tab's name, as on screen
  title: string;
  body: string;
  target?: string; // what to light up; without it, the first block under the page's title
  fixed?: boolean; // the target floats on screen, so there is nothing to scroll to
  signedIn?: boolean; // only with an account
};

export const STOPS: Stop[] = [
  { tab: "team", href: "/team", page: "Squad", title: "Your squad", body: "Your 15 players with the points we expect from each next gameweek. Tap a player for their full page, or the i for why we rate them.", target: "[data-tour=squad]" },
  { tab: "team", href: "/team", page: "Squad", title: "What to do this week", body: "A checklist for the deadline: transfers, captain, chip and bench order. Set each one in the FPL app, then tick it off.", target: "[data-tour=this-week]", signedIn: true },
  { tab: "team", href: "/news", page: "News", title: "News on your players", body: "Injuries, returns and press reports for your squad, and how each one changed the player's expected points." },
  { tab: "team", href: "/leagues", page: "Rivals", title: "Your mini-league rivals", body: "Who you're chasing, who is catching you, your projected rank this week and which players would move you up." },
  { tab: "team", href: "/review", page: "Review", title: "How last week went", body: "Your own choices against the app's plan, both scored on real FPL points." },
  { tab: "plan", href: "/optimizer", page: "Transfers", title: "Who to buy and sell", body: "Your best transfers week by week, when to save one, when a −4 is worth it, and the reason for every move. Planner lets you try your own.", target: "[data-tour=transfers]" },
  { tab: "plan", href: "/chips", page: "Chips", title: "When to play each chip", body: "Pick a chip to see its best gameweek, the fixtures it targets, the points it should add and the main risk.", target: "[data-tour=chips]" },
  { tab: "plan", href: "/best", page: "Best XI", title: "The best team this week", body: "The strongest possible team for the next gameweek if you were starting from scratch. Compare it with yours." },
  { tab: "plan", href: "/rate", page: "Rate", title: "Rate your team", body: "A score for your squad, its weak spots, and a fix for each one." },
  { tab: "players", href: "/players", page: "All players", title: "Find a player", body: "Everyone ranked by expected points. Switch the view for high ceilings, players in form or low-owned picks." },
  { tab: "players", href: "/compare", page: "Compare", title: "Stuck between two players?", body: "Put two or three side by side: expected points, fixtures, minutes and attack. The best in each row is marked." },
  { tab: "players", href: "/set-pieces", page: "Set pieces", title: "Who takes penalties", body: "The penalty, corner and free-kick takers at every club." },
  { tab: "players", href: "/market", page: "Prices", title: "Price rises and falls", body: "Who is about to go up or down, so you can buy before a rise and sell before a drop." },
  { tab: "gameweek", href: "/preview", page: "Preview", title: "The week ahead", body: "The main picks and matches for the coming gameweek, in one read." },
  { tab: "gameweek", href: "/fixtures", page: "Fixtures", title: "Who has easy games", body: "Every club's next fixtures, coloured by difficulty. The easiest run is at the top." },
  { tab: "gameweek", href: "/lineups", page: "Line-ups", title: "Who should start", body: "The predicted starting XI for every club, so you don't pick someone who'll be on the bench." },
  { tab: "gameweek", href: "/stats", page: "Stats", title: "What really happened", body: "The numbers from the gameweeks already played." },
  { tab: "more", href: "/more", page: "All features", title: "Find anything", body: "Every feature in the app, with a search box. If you forget where something is, start here." },
  { tab: "more", href: "/lab", page: "Model Lab", title: "Build your own model", body: "Change what matters most to you, test it on last season, then let it run your plan." },
  { tab: "more", href: "/settings", page: "Settings", title: "Turn on alerts", body: "Get told about deadlines, injuries and changes to your plan. Choose which ones you want here.", target: "#notifications", signedIn: true },
  { tab: "more", href: "/team", page: "Ask AI", title: "Ask anything", body: "This button is on every screen. Ask about captains, transfers or chips, and it answers from the app's own numbers.", target: "[data-tour=ask]", fixed: true, signedIn: true },
];

export const TOUR_KEY = "tour";
export const TOUR_EVENT = "pt-tour";

/** Start from the first stop. Also counts as having seen setup, so My Team doesn't send a new account back to it mid-tour. */
export function startTour() {
  try {
    sessionStorage.setItem(TOUR_KEY, JSON.stringify({ i: 0, paused: false }));
    sessionStorage.setItem(SETUP_SEEN, "1");
  } catch {}
  window.dispatchEvent(new Event(TOUR_EVENT));
}
