import list from "@/lib/influencers.json";

// Follow the experts: the curated FPL creators (My Team → Experts), kept in influencers.json so the worker
// (worker/fpl_worker/experts.py) reads the same list. Picked on 2026-12-23 for reach plus a checked rank record. Team
// IDs are this season's (2026/27), from Fantasy Football Scout's "Great and the Good" articles and Premier Fantasy
// Tools' most-popular managers list, each checked against the FPL API (manager name matches). FPL team IDs change
// every season: refresh the list each summer from the same two sources.
// reach: YouTube subscribers (Feedspot, 23 Dec 2026) where known; null = mainly on X, count not checked.
// youtube: channel ID, for its public video feed (the worker reads new videos' titles and descriptions for picks).

export type Influencer = { entry: number; name: string; channel: string; url: string | null; reach: number | null; youtube: string | null };

export const INFLUENCERS: Influencer[] = list;
