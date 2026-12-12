import { FREE_CREDITS } from "@/lib/pricing";

// Landing FAQ: shown on the page and published as FAQPage structured data (app/page.tsx), so both stay identical.
export const FAQ = [
  { q: "Is this the official FPL app?", a: "No. Point Taken is independent and not affiliated with the Premier League. It reads the public FPL data, the same numbers the official game uses." },
  { q: "Can anyone see my team or my plans?", a: "Other users can't. Your plans, planner, locked and banned players and settings are private to your account: the database only lets each account read its own rows. Everything is encrypted in transit (HTTPS) and at rest, and a Claude key you save is encrypted again on top. We never sell or share your data. (FPL itself shows every team's picks publicly once each deadline passes.)" },
  { q: "Do I have to give my FPL password?", a: "No. You only add your public FPL team ID (it's in the address of your Points page). Your FPL login stays with you." },
  { q: "Is there a free FPL transfer planner?", a: "Yes. Point Taken's transfer plan is free: it plans when to make transfers, roll a free transfer or take a −4 hit over the gameweeks ahead, re-planned automatically after every data refresh. A manual planner lets you try your own moves too." },
  { q: "Does it help with FPL chips?", a: "Yes. It times Wildcard, Free Hit, Bench Boost and Triple Captain for each half of the season, together with your transfers, and shows the exact squad and the points each chip is expected to add." },
  { q: "What is xPts?", a: "Expected points: how many FPL points a player is likely to score in a gameweek, built from his chance of playing, the fixture, his underlying stats, bookmaker odds and team news. Every number breaks down into its parts." },
  { q: "How good are the predictions?", a: "Every change to the model is tested on three past seasons and judged only against actual points. The Accuracy page shows how this season's predictions scored, week by week." },
  { q: "What's free and what costs credits?", a: `Projections, plans, the planner, fixtures and live rank are free. Credits are only for AI: free accounts get ${FREE_CREDITS} a month.` },
  { q: "Does it work on my phone?", a: "Yes. Add it to your home screen and it opens full screen like an app, with deadline reminders and injury alerts." },
];
