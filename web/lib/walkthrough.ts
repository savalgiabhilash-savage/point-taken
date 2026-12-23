// Onboarding walkthrough (shown once to new signed-in users) and "What's new" release notes (one card per
// release, opening a walkthrough of its features). What each user has seen is kept in their Supabase auth
// user_metadata (onboarded, seen_release), so it follows them across devices without a migration.
// Adding a feature: add a release at the top of RELEASES (newest first) with a new id.

export type Step = { icon: string; title: string; body: string; href?: string; cta?: string };
export type Release = { id: string; date: string; title: string; steps: Step[] };

export const RELEASES: Release[] = [
  {
    id: "2026-12-23b",
    date: "23 Dec 2026",
    title: "Experts: the crowd, their tips and a scoreboard",
    steps: [
      { icon: "Shirt", title: "Tap an expert", body: "Their latest squad on a pitch with our projections, the moves they made, their record, and what they're saying for the coming weeks: the picks from their latest videos, with links.", href: "/experts", cta: "Open Experts" },
      { icon: "Users", title: "What the top 1,000 own", body: "The overall top 1,000 (or the 20 experts) as a crowd: who they own that you don't, with our verdict on each, their captains, the most bought and sold, and the chips they played.", href: "/experts?tab=top", cta: "Open Top 1,000" },
      { icon: "Target", title: "Scoreboard", body: "Actual points over the last 5 gameweeks: you, every expert, the top-1,000 average and our Best XI.", href: "/experts?tab=scoreboard", cta: "Open Scoreboard" },
    ],
  },
  {
    id: "2026-12-23a",
    date: "23 Dec 2026",
    title: "Follow the experts",
    steps: [
      { icon: "Users", title: "Follow top managers", body: "20 FPL experts with their record and squad strength, sorted by who we'd follow first. Or follow anyone from the overall top 50, or any team ID. See their squad and captain, and a gap check: each difference from your team, what our model thinks it's worth, and its hit. Plan the moves you like.", href: "/experts", cta: "Open Experts" },
    ],
  },
  {
    id: "2026-12-22a",
    date: "22 Dec 2026",
    title: "Not this week",
    steps: [
      { icon: "Layers", title: "Not ready for this week's chip?", body: "When the plan plays a chip this week, tap Not this week on Transfers. The plan keeps it and finds a later week. Undo puts it back.", href: "/optimizer#chip", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-20l",
    date: "20 Dec 2026",
    title: "Plan here, confirm in FPL",
    steps: [
      { icon: "Bell", title: "Have you made your changes in FPL?", body: "With deadline reminders on, we ask in the last hour before the deadline, and once more near it. Tap Yes under This week when you've set your team in FPL and we stop asking.", href: "/team#fpl-done", cta: "Open This week" },
      { icon: "Layers", title: "Change your mind about a chip", body: "Pick a chip on Transfers to plan around it. Tap it again to take it off. Nothing changes in FPL until you play it there.", href: "/optimizer#chip", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-20k",
    date: "20 Dec 2026",
    title: "A warning before you play a chip",
    steps: [
      { icon: "Layers", title: "The plan speaks up first", body: "Pick a chip on Transfers and, if the plan advises against it, you'll see why and what it's expected to cost. You can still go ahead.", href: "/optimizer", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-20j",
    date: "20 Dec 2026",
    title: "Clearer chip verdicts",
    steps: [
      { icon: "Layers", title: "One verdict per chip", body: "Each chip box now says what to do, then the week and points behind it. If no week is worth it, it says so. Your GW20–38 chips are checked in every week to GW38.", href: "/chips", cta: "See my chips" },
    ],
  },
  {
    id: "2026-12-20i",
    date: "20 Dec 2026",
    title: "Only what you want to see",
    steps: [
      { icon: "Target", title: "A better interview", body: "It now asks what you do when choosing players, before a deadline and after the games. Each answer adds one page, and you check your tabs before saving. Choose my tabs again leaves your play style and plan as they are.", href: "/settings#play-style", cta: "Choose my tabs" },
      { icon: "Sparkles", title: "Show me this page", body: "Tap the i by a page's title for a short tour of that page. It's on My Team, Transfers, Chips, All players, Fixtures and Rivals.", href: "/team", cta: "Open My Team" },
    ],
  },
  {
    id: "2026-12-20h",
    date: "20 Dec 2026",
    title: "Your tabs, and honest chips",
    steps: [
      { icon: "Target", title: "Only the pages you use", body: "Switch any page on or off in Settings. What you turn off stays in search and under More.", href: "/settings#my-tabs", cta: "Choose my tabs" },
      { icon: "Layers", title: "Chips: what they're really worth", body: "\"Hold\" is now \"Keep for later\". Wildcard shows what it does for the weeks after it, and each chip says how often past ones went wrong. Free Hit's gain is lowered, because one-week teams usually score less than projected.", href: "/chips", cta: "Open Chips" },
    ],
  },
  {
    id: "2026-12-20g",
    date: "20 Dec 2026",
    title: "A guided tour of the app",
    steps: [
      { icon: "Sparkles", title: "Let us show you around", body: "The tour now opens each part of the app, lights up what matters and explains it in a popup. Jump between tabs, stop to look around, or close it at any point.", href: "/setup?step=tour", cta: "Start the tour" },
    ],
  },
  {
    id: "2026-12-20f",
    date: "20 Dec 2026",
    title: "Set up in three steps",
    steps: [
      { icon: "Sparkles", title: "A simpler start", body: "New accounts now connect a team, answer five questions and take a tour. Every step can be skipped.", href: "/guide", cta: "Open the Guide" },
    ],
  },
  {
    id: "2026-12-20e",
    date: "20 Dec 2026",
    title: "The same chip reasons on every screen",
    steps: [
      { icon: "Layers", title: "Why this chip, wherever you see it", body: "Transfers, This week and Best XI now show the main reasons and the main risk for your next chip, with a link straight to its full case. Ask AI answers chip questions from the same facts.", href: "/optimizer", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-20d",
    date: "20 Dec 2026",
    title: "Find anything in one place",
    steps: [
      { icon: "Search", title: "The new More page", body: "Every feature in the app, grouped, with one line on what it does. Type what you want to do and it finds the page. The Model Lab and the tour are there too.", href: "/more", cta: "Open More" },
    ],
  },
  {
    id: "2026-12-20c",
    date: "20 Dec 2026",
    title: "One page for every player",
    steps: [
      { icon: "Search", title: "Switch how you see players", body: "All players now has four views: Projected, Ceiling, In form and Differentials. Same information, one place. Old links still work.", href: "/players", cta: "Open All players" },
    ],
  },
  {
    id: "2026-12-20b",
    date: "20 Dec 2026",
    title: "Tabs that match what you want to do",
    steps: [
      { icon: "Layers", title: "Five clearer tabs", body: "My Team, Plan, Players, Gameweek and More. Transfers, chips, Best XI and Rate are now together in Plan.", href: "/optimizer", cta: "Open Plan" },
      { icon: "Search", title: "Where did it go?", body: "Nothing was removed. Fixtures, line-ups, preview and stats are in Gameweek; the Model Lab and Accuracy are in More. Or search for any page by name.", href: "/guide", cta: "See the full map" },
    ],
  },
  {
    id: "2026-12-20",
    date: "20 Dec 2026",
    title: "The full case for every chip",
    steps: [
      { icon: "Layers", title: "Why this chip, why this week", body: "Every chip now shows its reasons and main risk, every week side by side, the fixtures it targets and where the gain comes from.", href: "/chips", cta: "Open Chips" },
      { icon: "Layers", title: "Your next set of chips", body: "Chips for GW20–38 now show early, so you can plan ahead. Chips you've already used no longer look available.", href: "/chips", cta: "See the next set" },
    ],
  },
  {
    id: "2026-12-19h",
    date: "19 Dec 2026",
    title: "Your own squad is back after a Free Hit",
    steps: [
      { icon: "Wand2", title: "Plans start from your real team", body: "Once a Free Hit week's deadline passes, transfers are planned from the squad you had before it, not the one-week team.", href: "/optimizer", cta: "See my plan" },
    ],
  },
  {
    id: "2026-12-19g",
    date: "19 Dec 2026",
    title: "How good are our picks?",
    steps: [
      { icon: "Gauge", title: "Our picks, scored", body: "Accuracy now opens with the decisions: our Best XI against the average manager, our top 20, and our captain against the one most managers chose. Good weeks and bad.", href: "/accuracy", cta: "See the record" },
      { icon: "Search", title: "Chance of 10+ on every card", body: "Player cards now show the chance of 10 or more points next gameweek.", href: "/form", cta: "See cards" },
    ],
  },
  {
    id: "2026-12-19f",
    date: "19 Dec 2026",
    title: "All your mini-leagues in one place",
    steps: [
      { icon: "Users", title: "Pick your leagues", body: "Set your goal to Beat my mini-league and tick the leagues you want to win. Your plan stays on the most expected points, which wins leagues most often.", href: "/settings#play-style", cta: "Pick leagues" },
      { icon: "Gauge", title: "My leagues on Rivals", body: "Rank, gap, projected rank and chance to win for each, plus the players who help or hurt you most.", href: "/leagues", cta: "Open Rivals" },
    ],
  },
  {
    id: "2026-12-19e",
    date: "19 Dec 2026",
    title: "Ceilings, team totals and richer rivals",
    steps: [
      { icon: "Search", title: "Highest ceiling", body: "Who can score the most, highest first: any gameweek, or the next 3, 5, 7 or 8.", href: "/ceiling", cta: "See ceilings" },
      { icon: "Shirt", title: "Totals on every pitch", body: "Your team's projected points at the top of every pitch, with last week's points beside it on My Team.", href: "/team", cta: "Open My Team" },
      { icon: "Gauge", title: "Rivals and fixtures, richer", body: "Projected points and rank for everyone in your league this week, and each club's xG scored and conceded over the last and next 3 gameweeks.", href: "/leagues", cta: "Open Rivals" },
      { icon: "Bell", title: "News that says something", body: "Each news item now tells you what its own article reports, not a general line about the player." },
    ],
  },
  {
    id: "2026-12-19d",
    date: "19 Dec 2026",
    title: "See how your choices did",
    steps: [
      { icon: "Gauge", title: "Gameweek review", body: "After each gameweek, your team against the app's plan in real points: transfers, captain, line-up, chip and hits, and where you gain or lose most over the season.", href: "/review", cta: "Open my review" },
      { icon: "Bell", title: "Told when your plan changes", body: "If an update changes your transfers, captain, chip, Free Hit team or line-up, one notification says exactly what changed (Pro).", href: "/settings#notifications", cta: "Check my alerts" },
      { icon: "Search", title: "Less to read", body: "Explanations now sit behind a small i. Tap it when you want the detail; numbers, decisions and warnings stay in view." },
    ],
  },
  {
    id: "2026-12-19c",
    date: "19 Dec 2026",
    title: "Your whole team on one screen, and how to move up",
    steps: [
      { icon: "Shirt", title: "A new pitch", body: "Your XI and bench now fit one phone screen, with club shirts, opponents, points scored and points projected. Tap a card for the full player page; tap the i for why he's picked.", href: "/team", cta: "Open My Team" },
      { icon: "Gauge", title: "How to move up your league", body: "Rivals: pick any manager to see your chance to pass them and what to do this week: captain, transfers, chips, and where your squads differ.", href: "/leagues", cta: "Open Rivals" },
      { icon: "Search", title: "Differentials, tidied up", body: "The best overall, safest, most explosive and best-value picks first, then every pick as a player card. All the numbers are under All details.", href: "/differentials", cta: "See differentials" },
    ],
  },
  {
    id: "2026-12-19b",
    date: "19 Dec 2026",
    title: "Why each move on Rate my team",
    steps: [
      { icon: "Gauge", title: "The reasons behind every weak spot", body: "Each suggested move now says why the player is a weak spot, where the extra points come from, what you gain, what could go wrong, and the two players week by week.", href: "/rate", cta: "Rate my team" },
      { icon: "Shirt", title: "A steadier Free Hit team", body: "Near-equal players no longer swap in and out every few hours. Your Free Hit team changes only for a clearly better one, or when a player in it is flagged and should go." },
    ],
  },
  {
    id: "2026-12-19",
    date: "19 Dec 2026",
    title: "Your Free Hit on Best XI",
    steps: [
      { icon: "Shirt", title: "One Free Hit team everywhere", body: "With a Free Hit active, Best XI opens on your own team, the same one as Transfers, and says how and why it differs from the £100m team.", href: "/best", cta: "Open Best XI" },
      { icon: "Bell", title: "Red means flagged by FPL", body: "A headline about a player's fitness now shows as amber \"fitness news\". Red \"injury\" is only for players FPL has flagged." },
    ],
  },
  {
    id: "2026-12-18b",
    date: "18 Dec 2026",
    title: "Your news, saved",
    steps: [
      { icon: "Bell", title: "News tab", body: "Every injury, return and article about your squad, Free Hit team and planned buys, kept by gameweek, with how each one changed his projected points. Tapping an alert opens that player's news.", href: "/news", cta: "Open News" },
      { icon: "Search", title: "News first on every player", body: "Tap the i on any player: his news this gameweek is now at the top, with the source and time." },
    ],
  },
  {
    id: "2026-12-18",
    date: "18 Dec 2026",
    title: "Points first, and a recommended style",
    steps: [
      { icon: "Target", title: "Recommended style", body: "Transfers, Settings and the quiz now show the style that scored most in 4-season replays, how yours compares, and a one-tap switch. A style can no longer cost you more than 0.5 expected points a gameweek.", href: "/optimizer", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-17b",
    date: "17 Dec 2026",
    title: "Injury news in 20 minutes",
    steps: [
      { icon: "Bell", title: "Injury & news alerts", body: "FPL flags, downgrades and returns now reach you within about 20 minutes, for your squad, your Free Hit team and every player your plan buys, plus new articles about them.", href: "/settings#notifications", cta: "Notification settings" },
    ],
  },
  {
    id: "2026-12-17",
    date: "17 Dec 2026",
    title: "Tell us the chip you've played",
    steps: [
      { icon: "Layers", title: "Chip played this GW", body: "Activated a Free Hit, Wildcard, Bench Boost or Triple Captain in FPL? Pick it on Transfers and the plan, pitch and captain are rebuilt around it.", href: "/optimizer", cta: "Open Transfers" },
    ],
  },
  {
    id: "2026-12-15b",
    date: "15 Dec 2026",
    title: "Prices, stats and a clearer accuracy page",
    steps: [
      { icon: "Target", title: "Prices", body: "Who's about to rise or fall in price (FPL's own predictor: tonight, tomorrow or in 2 days), price changes since the deadline, and the most bought and sold.", href: "/market", cta: "Open Prices" },
      { icon: "Layers", title: "Stats", body: "Each gameweek's average and highest score, most captained, chips played and the Dream Team, plus season leaders for points, goals, DefCon, bonus and more.", href: "/stats", cta: "Open Stats" },
      { icon: "Gauge", title: "Accuracy, in plain words", body: "Our top 20 picks against the average player, our Best XI against FPL's average manager, and how often we put two players in the right order.", href: "/accuracy", cta: "See accuracy" },
    ],
  },
  {
    id: "2026-12-15",
    date: "15 Dec 2026",
    title: "The Lab: your model, your decisions",
    steps: [
      { icon: "Brain", title: "A Lab tab of its own", body: "Model Lab moved to its own tab with four steps: build your model, set how you plan, compare plans, test on last season.", href: "/lab", cta: "Open the Lab" },
      { icon: "Target", title: "Your planning decisions", body: "Weeks ahead, the price of a hit, most transfers a week, money in the bank, captain style and when each chip may be played. Start from 13 planning styles.", href: "/lab/decisions", cta: "Set decisions" },
      { icon: "Layers", title: "Side by side and replay", body: "See your plan next to ours, and replay your decisions over last season on real points.", href: "/lab/replay", cta: "Try a replay" },
      { icon: "Wand2", title: "Model shown everywhere", body: "Transfers, Chips and This week now say which model made the plan: yours, or Point Taken's.", href: "/optimizer", cta: "See my plan" },
    ],
  },
  {
    id: "2026-12-14",
    date: "14 Dec 2026",
    title: "Pro, with a 7-day free trial",
    steps: [
      { icon: "Sparkles", title: "Free: best for this week", body: "Every research page stays free, plus your best free-transfer move and captain each week.", href: "/optimizer", cta: "See this week" },
      { icon: "Brain", title: "Pro: Model Lab", body: "Build your own model: decide how much minutes, fixtures, form, odds, set pieces, ownership and value count, start from 15 ready-made models, compare with ours and plan your team with it.", href: "/lab", cta: "Open the Lab" },
      { icon: "Target", title: "Pro: your full plan", body: "The multi-week transfer plan, chip timing, Planner, lock / ban, rivals deep-dive and plan alerts. Free for 7 days when you connect your team; then $3.99 a month or $19.99 for the season.", href: "/pricing", cta: "See Pro" },
    ],
  },
  {
    id: "2026-12-13",
    date: "13 Dec 2026",
    title: "Invite friends, earn credits",
    steps: [
      { icon: "Users", title: "Invite friends", body: "Share your invite link. When a friend signs up with it and connects their FPL team, you both get 20 AI credits that never expire.", href: "/settings#invite", cta: "Get my link" },
    ],
  },
  {
    id: "2026-12-12b",
    date: "12 Dec 2026",
    title: "Rivals, lock / ban, previews, player pages and weekly report cards",
    steps: [
      { icon: "Brain", title: "Gameweek preview", body: "Captains, transfers, differentials, fixtures and injuries for the week ahead, written from our numbers about two days before each deadline.", href: "/preview", cta: "Read the preview" },
      { icon: "Users", title: "Mini-league rivals", body: "Every rival's captain, chips left and the players that decide your league, with your chance to win it.", href: "/leagues", cta: "See my rivals" },
      { icon: "Wand2", title: "Lock / ban in the optimizer", body: "Force a player into your plan or keep one out, then re-plan for free.", href: "/optimizer", cta: "Open Transfers" },
      { icon: "Search", title: "Player pages", body: "Every player's projected points for 5 gameweeks and how each is built, fixtures and news. Search a player to open one.", href: "/players", cta: "Open Players" },
      { icon: "Target", title: "We said / it happened", body: "A shareable card each gameweek: what we projected against what actually happened, hits and misses included.", href: "/accuracy", cta: "See Accuracy" },
    ],
  },
  {
    id: "2026-12-12",
    date: "12 Dec 2026",
    title: "Rate my team, line-ups, set pieces and smarter alerts",
    steps: [
      { icon: "Gauge", title: "Rate my team", body: "Any FPL team ID gets a score out of 100, its 3 weakest spots with the best transfer for each, and an image to share.", href: "/rate", cta: "Rate my team" },
      { icon: "Users", title: "Predicted line-ups", body: "Every club's predicted XI for the next gameweek, who's new and who's dropped, with your players highlighted.", href: "/lineups", cta: "See line-ups" },
      { icon: "Target", title: "Set pieces", body: "Penalty, corner and free-kick takers at every club, first to third choice.", href: "/set-pieces", cta: "See set pieces" },
      { icon: "Bell", title: "Plan-change alerts", body: "In the last 48 hours before a deadline, a push if team news changes your transfers, captain or chip. The deadline reminder now names your chip too.", href: "/settings#notifications", cta: "Notification settings" },
    ],
  },
];

export const LATEST_RELEASE = RELEASES[0].id;
export const WALKTHROUGH_EVENT = "pt-walkthrough";
/** "new" opens What's new; "pending" / "done" tell the Finish setting up card where first-time setup stands. */
export type WalkthroughSignal = "new" | "pending" | "done";
export function openWalkthrough(which: WalkthroughSignal) {
  window.dispatchEvent(new CustomEvent(WALKTHROUGH_EVENT, { detail: which }));
}

/** sessionStorage: setup was opened in this visit, so My Team doesn't send the user back to it. */
export const SETUP_SEEN = "pt-setup-seen";
/** Where a sign-in lands: accounts that haven't finished setup go there instead of My Team. */
export const afterSignIn = (user: { user_metadata?: Record<string, unknown> } | null | undefined, dest = "/team") =>
  dest === "/team" && user && !user.user_metadata?.onboarded ? "/setup" : dest;
