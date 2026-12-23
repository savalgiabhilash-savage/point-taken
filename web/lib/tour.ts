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
  { tab: "plan", href: "/experts", page: "Experts", title: "What the best managers do", body: "20 FPL experts and any manager you follow: their team, what they're saying, and how each difference from your team would score for you.", targets: [], signedIn: true },
  { tab: "plan", href: "/chips", page: "Chips", title: "When to play each chip", body: "Pick a chip to see its best gameweek, the fixtures it targets, the points it should add and the main risk.", targets: ["[data-tour=chip-pick]", "[data-tour=chips]"] },
  { tab: "plan", href: "/rate", page: "Rate", title: "Rate your team", body: "A score for your squad, its weak spots, and a fix for each one.", targets: ['form[action="/rate"]'] },
  { tab: "players", href: "/players", page: "All players", title: "Find a player", body: "Everyone ranked by expected points. Search, filter by position or price, and tap a row for the reasons.", targets: ["[data-tour=player-filters]"] },
  { tab: "players", href: "/compare", page: "Compare", title: "Stuck between two players?", body: "Put two or three side by side: expected points, fixtures, minutes and attack. The best in each row is marked.", targets: ["[data-tour=compare]"] },
  { tab: "players", href: "/set-pieces", page: "Set pieces", title: "Who takes penalties", body: "One row per club: who takes the penalties, corners and free kicks, first choice first.", targets: ["main tbody tr"] },
  { tab: "players", href: "/market", page: "Prices", title: "Price rises and falls", body: "Who is about to go up or down, so you can buy before a rise and sell before a drop.", targets: ["main section li"] },
  { tab: "gameweek", href: "/preview", page: "Preview", title: "The week ahead", body: "The main picks and matches for the coming gameweek, in one read.", targets: ["[data-tour=preview]"] },
  { tab: "gameweek", href: "/best", page: "Best XI", title: "The best team this week", body: "The strongest possible team for the next gameweek if you were starting from scratch. Compare it with yours.", targets: ["[data-tour=best]"] },
  { tab: "gameweek", href: "/fixtures", page: "Fixtures", title: "Who has easy games", body: "One row per club, coloured by difficulty. This one has the easiest run, so it's at the top.", targets: ["main tbody tr"] },
  { tab: "gameweek", href: "/lineups", page: "Line-ups", title: "Who should start", body: "The predicted starting XI for every club, so you don't pick someone who'll be on the bench.", targets: ["main section[id]"] },
  { tab: "gameweek", href: "/stats", page: "Stats", title: "What really happened", body: "The numbers from the gameweeks already played.", targets: ["[data-tour=stats]"] },
  { tab: "more", href: "/more", page: "All features", title: "Find anything", body: "Every feature in the app, with a search box. If you forget where something is, start here.", targets: ["[data-tour=more-search]"] },
  { tab: "more", href: "/lab", page: "Model Lab", title: "Build your own model", body: "Change what matters most to you, test it on last season, then let it run your plan.", targets: ["[data-tour=lab-start]"] },
  { tab: "more", href: "/settings", page: "Settings", title: "Turn on alerts", body: "Get told about deadlines, injuries and changes to your plan. Choose which ones you want here.", targets: ["#notifications"], signedIn: true },
  { tab: "more", href: "/team", page: "Ask AI", title: "Ask anything", body: "This button is on every screen. Ask about captains, transfers or chips, and it answers from the app's own numbers.", targets: ["[data-tour=ask]"], fixed: true, signedIn: true },
];

/** "Show me this page" (PT-28): a short tour of one main page, started from the i in its header. Top to bottom, so the
 *  page only scrolls one way. Parts that aren't on the reader's page (no plan yet, free account) are skipped. */
const on = (tab: string, href: string, page: string, list: [title: string, body: string, ...targets: string[]][]): Stop[] =>
  list.map(([title, body, ...targets]) => ({ tab, href, page, title, body, targets }));

export const PAGE_TOURS: Record<string, Stop[]> = {
  "/team": on("team", "/team", "Squad", [
    ["Your team's total", "The points we expect from your starting XI next gameweek, with the captain counted twice.", "[data-tour=pitch-total]"],
    ["Each player", "The number under a name is the points we expect. C is your captain, V your vice. Tap the name for their page, or the i for the reasons.", "[data-tour=squad] [data-tour=player]"],
    ["What to do this week", "Transfers, captain, chip and bench, in order. Set each one in the FPL app, then tick it off here.", "[data-tour=this-week] li"],
    ["Live points", "Your points while games are on, where you should finish, and your projected rank in each league.", "#live section"],
    ["Money and chips", "What your squad is worth, what you have left to spend and how many chips remain.", "[data-tour=team-facts]"],
    ["Last check before the deadline", "Tells you if someone on your bench should start, or if another captain is now better.", "[data-tour=deadline-check]"],
  ]),
  "/optimizer": on("plan", "/optimizer", "Transfers", [
    ["Try your own moves", "Planner lets you make transfers yourself and see what they do to your points.", "[data-tour=planner]"],
    ["Change the plan", "Choose how many weeks to look ahead and your play style, and keep or rule out players. Then run it again.", "[data-tour=plan-controls]"],
    ["Your team, week by week", "Step through the weeks to see your squad after each planned transfer.", "[data-tour=plan-weeks]"],
    ["What the plan is worth", "Extra points compared with keeping the squad you have now. Points paid for extra transfers are already taken off.", "[data-tour=plan-gain]"],
    ["Why this plan", "The main reasons, and why this captain over the next best.", "[data-tour=plan-why]"],
    ["Each week's moves", "Who goes out, who comes in and what it gains. \"Roll\" means save the transfer for later.", "[data-tour=transfers] li"],
  ]),
  "/chips": on("plan", "/chips", "Chips", [
    ["Pick a chip", "Each one shows the verdict, then the best week behind it and the points it should add.", "[data-tour=chip-pick]"],
    ["Play it or keep it", "The call for the chip you picked, and how clear-cut it is.", "[data-tour=chip-call]"],
    ["The case for that week", "The main reasons to play it then, and the biggest risk.", "[data-tour=chip-why]"],
    ["Compare the weeks", "Every week you could play it, side by side. Tap one to see its case.", "[data-tour=chip-weeks]"],
    ["The full detail", "Open any of these for the fixtures it targets, where the points come from, what it costs you and the risks.", "[data-tour=chips] details.group\\/more"],
  ]),
  "/players": on("players", "/players", "All players", [
    ["Other ways to rank players", "Each button ranks them differently. Projected is the points we expect.", 'nav[aria-label="Show players by"]'],
    ["Narrow it down", "Search a name or club, or filter by position, team and price.", "[data-tour=player-filters]"],
    ["Sort by any column", "Tap a heading to sort by it, and again to reverse. On a phone, swipe sideways for more columns.", "main thead tr"],
    ["Open a player", "Tap a row to see where the points come from, the news and the next fixtures.", "main tbody tr"],
  ]),
  "/fixtures": on("gameweek", "/fixtures", "Fixtures", [
    ["Choose the view", "Rate fixtures overall, for attackers or for defenders, and choose how many weeks to show.", "[data-tour=fixture-view]"],
    ["What the colours mean", "Green is an easy game and red a hard one, compared with every fixture shown.", "[data-tour=fixture-colours]"],
    ["One row per club", "Run is how easy the games are together, out of 10. The easiest run is at the top. On a phone, swipe for expected goals.", "main tbody tr"],
    ["One game", "The opponent, with H for home and A for away. Tap it for the details.", "main tbody tr td button"],
  ]),
  "/leagues": on("team", "/leagues", "Rivals", [
    ["Your leagues together", "The leagues you chose to beat, side by side.", "[data-tour=my-leagues]"],
    ["Switch league", "Everything below is about the league you pick here.", "[data-tour=league-pick]"],
    ["Where you stand", "Your rank, the gap to first and the weeks left to close it.", "[data-tour=rivals]"],
    ["One rival at a time", "Pick any manager to see your chance of finishing above them and what to do this week.", "#route"],
    ["The table", "Your league with projected points and rank for the coming week. On a phone, swipe sideways for captains and chips.", "[data-tour=league-table] tbody tr"],
    ["Who could hurt you", "Threats are expected to gain your rivals more than you. Edges are expected to gain you more than them.", "[data-tour=threats]"],
  ]),
};

const there = (s: Stop) => s.targets.some((t) => [...document.querySelectorAll(t)].some((el) => el.getBoundingClientRect().height > 0));

/** Which of a page's stops are on screen right now (positions in its PAGE_TOURS list). */
export const pageStops = (path: string): number[] => (PAGE_TOURS[path] ?? []).flatMap((s, n) => (there(s) ? [n] : []));

export function startPageTour(path: string) {
  try { sessionStorage.setItem(TOUR_KEY, JSON.stringify({ i: 0, paused: false, page: path, only: pageStops(path) })); } catch {}
  window.dispatchEvent(new Event(TOUR_EVENT));
}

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
