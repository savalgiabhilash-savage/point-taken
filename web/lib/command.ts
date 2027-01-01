// App search (Ctrl+K, the search box at the top of the sidebar / the search icon on phones): finds features,
// players and clubs by name and opens the right place. No AI: plain matching against this index, so it is
// instant and free. Add a row here whenever a feature is added (blueprint: "App search").

export type Feature = { href: string; label: string; where: string; desc: string; words: string; owner?: boolean };

export const FEATURES: Feature[] = [
  // My Team
  { href: "/team", label: "Squad", where: "My Team › Squad", desc: "Your squad on a pitch, live points, rank and this week's to-do", words: "live & squad total projected points last week points my team squad live points rank score gameweek bench lineup line-up league mini-league" },
  { href: "/team", label: "Ask AI", where: "My Team (top) or the chat button", desc: "Ask anything about your team: answers use your squad, plan and the model's numbers", words: "ask ai assistant chat question help advice claude should i" },
  { href: "/team", label: "This week checklist", where: "My Team", desc: "Transfers, captain, chip and bench order to set before the deadline", words: "this week checklist todo to-do deadline captain vice bench order" },
  { href: "/team", label: "Player summary (the i)", where: "Any team pitch (tap the i on a shirt)", desc: "Each player's expected points, start chance, how his week could go, and 5-8 key facts (goal threat, penalties, fixture, rotation, price)", words: "range likely points blank haul floor ceiling chance 10+ odds variance honest key facts penalties rotation goal threat" },
  { href: "/team", label: "Benching risk", where: "My Team and Transfers (amber R on a shirt)", desc: "Players who may not start this week, with the reason (e.g. taken off early last game), so you can pick a playing sub", words: "benching risk bench rotation rotated benched not start starting dropped subbed off minutes nailed r tag" },
  { href: "/team", label: "Upload a team screenshot", where: "My Team", desc: "Load your squad from a screenshot to plan with unsynced transfers", words: "upload screenshot image photo import team" },
  { href: "/news", label: "News", where: "My Team › News", desc: "Every injury, return and article about your players, kept by gameweek; or all players", words: "news injury injuries injured flag flagged suspended doubt alerts notifications feed article returns available team news latest" },
  { href: "/optimizer", label: "Transfer plan", where: "Plan › Transfers", desc: "The optimizer's multi-week transfers: when to move, roll or take a −4", words: "transfer transfers optimizer optimise optimize plan hit hits roll buy sell replace" },
  { href: "/optimizer", label: "Squad week by week", where: "Plan › Transfers", desc: "Your 15 for every plan week with fixtures, the optimizer's moves applied", words: "week by week squad future pitch next weeks fixtures plan squads" },
  { href: "/optimizer", label: "Plan horizon", where: "Plan › Transfers", desc: "How many weeks to plan over (8 recommended) and how accurate each is", words: "horizon weeks ahead accuracy recommended long term" },
  { href: "/optimizer", label: "Why and risks of each move", where: "Plan › Transfers", desc: "Reason and risks for every transfer, hit, captain, chip and roll", words: "why reason risk risks rationale payback pays back hit worth it danger blank rotation explain" },
  { href: "/optimizer", label: "Captain pick", where: "Plan › Transfers", desc: "Captain and vice for this gameweek from your plan", words: "captain captaincy armband vice triple" },
  { href: "/optimizer?view=planner", label: "Planner", where: "Plan › Transfers", desc: "Plan your own transfers week by week: bank, free transfers, hits, chips", words: "planner plan my own manual transfers budget bank free transfers ft hits sandbox" },
  { href: "/chips", label: "Chips", where: "Plan › Chips", desc: "Which chip to play when, and the exact moves for each week", words: "chip chips wildcard wc free hit freehit fh bench boost bb triple captain tc" },
  // Plan, Players and Gameweek
  { href: "/rate", label: "Rate my team", where: "Plan › Rate", desc: "A score out of 100 for any FPL team, its 3 weakest spots with the reasons for each move, and an image to share", words: "rate my team rating score grade review weakest share" },
  { href: "/notifications", label: "Notifications", where: "My Team › Notifications (and the bell)", desc: "Every alert sent to you, each with what it was about, why, and the numbers behind it", words: "notifications bell alerts log history push plan changed why reason deadline reminder line-up risk" },
  { href: "/lineups", label: "Predicted line-ups", where: "Players › Line-ups", desc: "Every club's predicted starting XI for the next gameweek", words: "line-ups lineups predicted xi starting eleven team news starters benched rotation" },
  { href: "/set-pieces", label: "Set pieces", where: "Players › Set pieces", desc: "Penalty, corner and free-kick takers at every club", words: "set pieces set-pieces penalty penalties pens corners free kicks freekicks takers" },
  { href: "/market", label: "Prices", where: "Players › Prices", desc: "Price rises and falls, FPL's price predictor, most transferred in and out", words: "market price prices price change rise fall predictor transfers in out most transferred bought sold value" },
  { href: "/chips", label: "Why this chip week", where: "Plan › Chips", desc: "The case for each chip: fixtures targeted, every week compared, where the gain comes from, risks", words: "why chip reason case fixture swing targets compare weeks next set second half gw20 hold save" },
  { href: "/stats", label: "Stats", where: "Players › Stats", desc: "Gameweek average, highest score, most captained, chips played, Dream Team and season leaders", words: "stats statistics gameweek average highest score most captained chips played dream team team of the week leaders goals assists bonus bps defcon" },
  { href: "/best", label: "Captain call", where: "Plan › Best XI", desc: "The top captain picks with their likely range and chance of 10+ points", words: "captain call range haul chance ceiling floor 10+ probability odds of scoring" },
  { href: "/players", label: "Should I buy this player?", where: "Any player's page › Should he be in your team?", desc: "Open a player (search his name) and the bottom of his page checks him against your squad", words: "should i buy buy sell transfer in worth it get him bring in swap for my team verdict" },
  { href: "/players", label: "All players", where: "Players › All players", desc: "Every player ranked by projected points, with the breakdown", words: "scout explorer players xpts projections stats table all players cheap budget price ownership" },
  { href: "/ceiling", label: "Highest ceiling", where: "Players › All players › Ceiling", desc: "Players ranked by how high they can score: any gameweek, or the next 3, 5, 7 or 8", words: "ceiling highest ceiling upside explosive haul hauls 10+ big score triple captain punt max points potential" },
  { href: "/form", label: "In form", where: "Players › All players › In form", desc: "Clubs and players in form over the last 6 games; hot picks", words: "form in form hot picks trending streak" },
  { href: "/differentials", label: "Differentials", where: "Players › All players › Differentials", desc: "Low-owned players the model rates highly", words: "differential differentials low owned punt punts template" },
  { href: "/fixtures", label: "Fixture ticker", where: "Players › Fixtures", desc: "How easy each club's next fixtures are: attack, defence or overall", words: "xg xgc expected goals scored conceded last 3 next 3 fixture fixtures ticker difficulty fdr easy hard schedule run" },
  { href: "/fixtures?view=defence", label: "Clean-sheet fixtures", where: "Players › Fixtures", desc: "Fixture ticker on the Defence view, for keepers and defenders", words: "clean sheet clean sheets defence defense defenders keepers goalkeepers" },
  { href: "/fixtures?view=attack", label: "Attacking fixtures", where: "Players › Fixtures", desc: "Fixture ticker on the Attack view, for forwards and midfielders", words: "attack attacking goals forwards strikers midfielders" },
  { href: "/compare", label: "Compare players", where: "Players › Compare", desc: "2 or 3 players side by side", words: "compare vs versus head to head or which" },
  // More of Plan, the Lab, Gameweek and My Team
  { href: "/best", label: "Best XI", where: "Plan › Best XI", desc: "The best possible team this gameweek; your Free Hit team first when it's active", words: "free hit team best xi best team dream team eleven" },
  { href: "/lab", label: "Model Lab", where: "More › Model Lab", desc: "Build your own projection model with 29 dials and 15 starting models, compare it with ours, score it and plan with it (Pro)", words: "model lab my own model build custom weights factors dials presets fixture merchant form chaser bookies template differential defcon set piece regression value clean sheet compare score plan with my model" },
  { href: "/lab/decisions", label: "Planning decisions", where: "More › Model Lab", desc: "How your plan is made: weeks ahead, hits, rolls, captain style, bank and chip rules, with 13 planning styles (Pro)", words: "decisions planning style horizon hits roll bank captain safe differential haul chips save wildcard free hit rules max transfers" },
  { href: "/lab/plans", label: "Side by side plans", where: "More › Model Lab", desc: "Your plan next to the one Point Taken would make for the same squad (Pro)", words: "side by side compare plans my plan vs point taken difference" },
  { href: "/lab/replay", label: "Replay my decisions", where: "More › Model Lab", desc: "Test your planning decisions on last season, scored on real points (Pro)", words: "replay backtest test last season history simulate decisions" },
  { href: "/preview", label: "Gameweek preview", where: "My Team › This GW", desc: "This week's captains, transfers, differentials, fixtures and injuries, written from our numbers", words: "preview gameweek preview weekly article captains transfers differentials fixtures injuries blog" },
  { href: "/experts", label: "Follow the experts", where: "Plan › Experts", desc: "Follow any FPL manager (overall top 50, or search by team name or ID): their squad, captain, and a gap check of each difference from your team with our model's verdict and the hit; plan the moves you pick. Tap a name for their pitch and what they're saying for the coming weeks (picks from their videos). Top 1,000: what the overall top 1,000 or the experts own, captain, buy and sell with our verdict. Scoreboard: actual points for you, the experts, the top 1,000 and our Best XI", words: "top 1000 crowd consensus template ownership captaincy most bought sold chips tips videos youtube picks what are experts saying scoreboard leaderboard pitch latest squad follow experts influencers youtubers creators fpl harry lets talk fpl priority recommendation sort top managers top 10k overall leaders copy match squad team id influencers gap check template what are the best managers doing follow manager" },
  { href: "/leagues", label: "Mini-league rivals", where: "My Team › Rivals", desc: "Your chosen leagues side by side and who helps or hurts you in them; how to move up: what to do to pass any manager in your league; rivals' captains, chips left and your chance to win", words: "my leagues compare leagues choose leagues projected points projected rank this week move up climb overtake pass rank target rivals mini league mini-league league h2h chance to win captains chips threats differentials" },
  { href: "/review", label: "Gameweek review", where: "My Team › Review", desc: "Your choices against the app's plan each gameweek, in real points, and where you gain or lose most", words: "review gameweek review my choices decisions vs app recommended recommendation analysis performance how did i do captain transfers bench hindsight post mortem" },
  { href: "/optimizer", label: "Chip for this GW", where: "Plan › Transfers", desc: "Pick a chip and the plan is built around it; tap it again to take it off", words: "chip played remove uncheck cancel undo active activated free hit freehit fh wildcard wc bench boost bb triple captain tc already used this week" },
  { href: "/optimizer#chip", label: "Not this week (chip)", where: "Plan › Transfers", desc: "Keep the chip the plan plays this week for a later week; Undo puts it back", words: "not this week skip chip later postpone delay save keep hold free hit wildcard bench boost triple captain" },
  { href: "/optimizer", label: "Lock / ban players", where: "Plan › Transfers", desc: "Force a player into your plan or keep one out, then re-plan", words: "lock ban force exclude keep must have avoid optimizer plan" },
  { href: "/accuracy", label: "We said / it happened", where: "More › Accuracy", desc: "A shareable card per gameweek: our predictions against actual points", words: "we said it happened gameweek review weekly accuracy card hits misses share" },
  { href: "/accuracy", label: "Accuracy", where: "More › Accuracy", desc: "How our Best XI, top picks, captain and projections scored against actual points, the top 1,000 and the best possible", words: "top 1000 crowd report card captain record crowd best xi record accuracy accurate predictions track record how good" },
  // More & settings
  { href: "/more", label: "All features", where: "More › All features", desc: "Every feature in the app, grouped by tab, with a search box", words: "more all features every feature list map where find menu sitemap" },
  { href: "/setup?step=tour", label: "Take the tour", where: "More › Guide", desc: "Opens each page and explains it in a popup", words: "tour walkthrough onboarding welcome tutorial start where is everything tabs" },
  { href: "/guide#tour", label: "Show me this page", where: "The i by a page's title", desc: "A short tour of the page you're on: My Team, Transfers, Chips, All players, Fixtures or Rivals", words: "show me this page tour help explain how does this page work info i" },
  { href: "/setup", label: "Set up", where: "Settings", desc: "Connect your team and answer a few questions, step by step", words: "setup set up first time start onboarding connect team quiz interview again" },
  { href: "/guide#tour", label: "What's new", where: "More › Guide", desc: "The latest changes to the app", words: "what's new whats new updates release new features changelog" },
  { href: "/guide", label: "Guide", where: "More › Guide", desc: "How the app works and what every number means", words: "guide help how works explain faq install" },
  { href: "/pricing", label: "Pricing", where: "More › Pricing", desc: "Free vs Pro, the 7-day trial, Pro season pass, Own-key pass, credit top-ups", words: "pricing price plans pro upgrade subscribe subscription buy pay payment cost credits top-up topup own key season pass trial free trial paywall unlock" },
  { href: "/settings#plan", label: "Plan & credits", where: "Settings", desc: "Your plan, credits left, buy credits, manage subscription, your own Claude key", words: "plan credits balance left top-up topup subscription manage cancel billing own key api key claude key anthropic" },
  { href: "/settings#plan", label: "Redeem access code", where: "Settings", desc: "Enter an access code to unlock Pro", words: "access code redeem promo voucher coupon unlock pro free friends" },
  { href: "/settings#delete-account", label: "Delete account", where: "Settings", desc: "Delete your account and all its data, for good", words: "delete remove close account erase data gdpr privacy" },
  { href: "/settings#invite", label: "Invite friends", where: "Settings", desc: "Your invite link: you both get 20 AI credits and you get 7 more Pro trial days when they connect their team", words: "invite friends referral refer share link free credits earn bonus code trial days" },
  { href: "/settings#team", label: "FPL team ID & sync", where: "Settings", desc: "Connect your FPL team and sync it", words: "sync fpl id entry connect account team id refresh" },
  { href: "/settings#team", label: "Find my team ID", where: "Settings", desc: "Find your FPL team by its name or your name, or follow the steps to find your team ID on the FPL website", words: "find team id where is my id team name search manager name lost id how to find entry link" },
  { href: "/optimizer", label: "Your style's version", where: "Plan › Transfers", desc: "When points first picks Balanced: your style's own picks, haul chance and cost, and Use my style this week", words: "bold version style version haul ceiling differential use bold this week points first same squad as balanced" },
  { href: "/leagues", label: "Chase a rival", where: "My Team › Rivals", desc: "Plan to finish above one manager: leans to players they don't own when you trail, covers theirs when you lead, with your chance to pass them", words: "chase rival beat pass mini league differential cover catch up overtake" },
  { href: "/settings#play-style", label: "Play style", where: "Settings", desc: "Safe, Balanced or Bold; take the quiz, switch, or fine-tune four dials", words: "recommended style recommendation which style best play style risk safe balanced bold custom quiz goal appetite dials captain hits differentials template" },
  { href: "/settings#my-tabs", label: "My tabs", where: "Settings", desc: "Choose which pages show in your tabs; turn any on or off", words: "my tabs interview questions choose pages hide show turn off on customise customize menu simple everything remove add" },
  { href: "/settings#appearance", label: "Appearance", where: "Settings", desc: "Dark, Light or Match device", words: "theme dark light mode appearance colour" },
  { href: "/settings#notifications", label: "Notifications", where: "Settings", desc: "Deadline reminders, alerts when an update changes your plan, and injury & news alerts for your squad, Free Hit team and planned buys", words: "notifications push alerts reminders deadline injury news flag doubtful planned buys free hit plan change" },
  { href: "/settings#ai-usage", label: "AI usage", where: "Settings", desc: "Your Ask AI use and its estimated cost (owner only)", words: "ai usage cost tokens spend", owner: true },
  { href: "/control", label: "Control room", where: "More › Control room", desc: "Users, costs, capacity and admin links", words: "control room admin costs capacity users dashboard links stack", owner: true },
  { href: "/docs", label: "Docs (blueprint)", where: "More › Docs", desc: "How the whole app is built", words: "docs blueprint architecture model documentation", owner: true },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const wordsOf = (q: string) => fold(q).split(/[^a-z0-9-]+/).filter((w) => w.length >= 2);

/** Features matching the typed words: a word counts if it starts a word of the label or keywords; label hits
 *  count double, and the whole phrase appearing ("free hit") adds 3. Sorted by score, then their order above. */
export function searchFeatures(q: string, owner: boolean): Feature[] {
  const ws = wordsOf(q);
  if (!ws.length) return [];
  return FEATURES.filter((f) => owner || !f.owner)
    .map((f, i) => {
      const label = ` ${fold(f.label)} `;
      const hay = ` ${fold(f.words)} ${fold(f.where)} `;
      const phrase = ` ${ws.join(" ")}`;
      const score = ws.reduce((s, w) => s + (label.includes(` ${w}`) ? 2 : hay.includes(` ${w}`) ? 1 : 0), 0)
        + (ws.length > 1 && (label.includes(phrase) || hay.includes(phrase)) ? 3 : 0);
      return { f, i, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.f);
}

/** Names (players, clubs) matching the typed text: every typed word starts a word of the name. */
export function nameMatches<T>(q: string, items: T[], names: (t: T) => string[]): T[] {
  const ws = wordsOf(q);
  if (!ws.length) return [];
  return items.filter((t) => {
    const hay = ` ${names(t).map(fold).join(" ")} `;
    return ws.every((w) => hay.includes(` ${w}`));
  });
}
