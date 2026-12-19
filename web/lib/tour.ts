import { SETUP_SEEN } from "@/lib/walkthrough";

// The guided tour (components/tour.tsx): it opens each page in turn, lights up the part that matters and explains it
// in a popup. One stop per sub-tab, grouped by tab, so a new page needs a line here.
export type Stop = {
  tab: string; // key in lib/sections.ts
  href: string;
  page: string; // the sub-tab's name, as on screen
  title: string;
  body: string;
  targets: string[]; // what to box, best first; with none on the page, the first block under its title. Pick one small thing
  // the text is about, not a whole table or pitch: the box and the popup have to share a phone screen
  fixed?: boolean; // the target floats on screen, so there is nothing to scroll to
  signedIn?: boolean; // only with an account
};

export const STOPS: Stop[] = [
  { tab: "team", href: "/team", page: "Squad", title: "Your squad", body: "Each player shows the points we expect next gameweek. Tap a name for their full page, or the i for why we rate them.", targets: ["[data-tour=squad] [data-tour=player]", "[data-tour=squad]"] },
  { tab: "team", href: "/team", page: "Squad", title: "What to do this week", body: "Your checklist for the deadline: transfers, captain, chip and bench. Set each one in the FPL app, then tick it off here.", targets: ["[data-tour=this-week] li", "[data-tour=this-week]"], signedIn: true },
  { tab: "team", href: "/news", page: "News", title: "News on your players", body: "Injuries, returns and press reports for your squad, and how each one changed the player's expected points.", targets: ["main section li", 'nav[aria-label="Filter news"]'] },
  { tab: "team", href: "/leagues", page: "Rivals", title: "Your mini-league rivals", body: "Who you're chasing, who is catching you, your projected rank this week and which players would move you up.", targets: ["[data-tour=rivals]", "main > p:has(a)"] },
  { tab: "team", href: "/review", page: "Review", title: "How last week went", body: "Your own choices against the app's plan, both scored on real FPL points.", targets: ["[data-tour=review]", "main > p:has(a)"] },
  { tab: "plan", href: "/optimizer", page: "Transfers", title: "Who to buy and sell", body: "Your best transfers week by week, when to save one, when a −4 is worth it, and the reason for every move. Planner lets you try your own.", targets: ["[data-tour=transfers] li", "[data-tour=transfers]"] },
  { tab: "plan", href: "/chips", page: "Chips", title: "When to play each chip", body: "Pick a chip to see its best gameweek, the fixtures it targets, the points it should add and the main risk.", targets: ["[data-tour=chip-pick]", "[data-tour=chips]"] },
  { tab: "plan", href: "/best", page: "Best XI", title: "The best team this week", body: "The strongest possible team for the next gameweek if you were starting from scratch. Compare it with yours.", targets: ["[data-tour=best]"] },
  { tab: "plan", href: "/rate", page: "Rate", title: "Rate your team", body: "A score for your squad, its weak spots, and a fix for each one.", targets: ['form[action="/rate"]'] },
  { tab: "players", href: "/players", page: "All players", title: "Find a player", body: "Everyone ranked by expected points. Switch the view for high ceilings, players in form or low-owned picks.", targets: ['nav[aria-label="Show players by"]'] },
  { tab: "players", href: "/compare", page: "Compare", title: "Stuck between two players?", body: "Put two or three side by side: expected points, fixtures, minutes and attack. The best in each row is marked.", targets: ["[data-tour=compare]"] },
  { tab: "players", href: "/set-pieces", page: "Set pieces", title: "Who takes penalties", body: "One row per club: who takes the penalties, corners and free kicks, first choice first.", targets: ["main tbody tr"] },
  { tab: "players", href: "/market", page: "Prices", title: "Price rises and falls", body: "Who is about to go up or down, so you can buy before a rise and sell before a drop.", targets: ["main section li"] },
  { tab: "gameweek", href: "/preview", page: "Preview", title: "The week ahead", body: "The main picks and matches for the coming gameweek, in one read.", targets: ["[data-tour=preview]"] },
  { tab: "gameweek", href: "/fixtures", page: "Fixtures", title: "Who has easy games", body: "One row per club, coloured by difficulty. This one has the easiest run, so it's at the top.", targets: ["main tbody tr"] },
  { tab: "gameweek", href: "/lineups", page: "Line-ups", title: "Who should start", body: "The predicted starting XI for every club, so you don't pick someone who'll be on the bench.", targets: ["main section[id]"] },
  { tab: "gameweek", href: "/stats", page: "Stats", title: "What really happened", body: "The numbers from the gameweeks already played.", targets: ["[data-tour=stats]"] },
  { tab: "more", href: "/more", page: "All features", title: "Find anything", body: "Every feature in the app, with a search box. If you forget where something is, start here.", targets: ["[data-tour=more-search]"] },
  { tab: "more", href: "/lab", page: "Model Lab", title: "Build your own model", body: "Change what matters most to you, test it on last season, then let it run your plan.", targets: ["[data-tour=lab-start]"] },
  { tab: "more", href: "/settings", page: "Settings", title: "Turn on alerts", body: "Get told about deadlines, injuries and changes to your plan. Choose which ones you want here.", targets: ["#notifications"], signedIn: true },
  { tab: "more", href: "/team", page: "Ask AI", title: "Ask anything", body: "This button is on every screen. Ask about captains, transfers or chips, and it answers from the app's own numbers.", targets: ["[data-tour=ask]"], fixed: true, signedIn: true },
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
