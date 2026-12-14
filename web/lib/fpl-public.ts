// FPL's own public data, read server-side (the browser can't call the FPL API: CORS) and cached by Next.
// Used where we show what the official game shows: gameweek averages, transfers and prices, Dream Team.
const FPL = "https://fantasy.premierleague.com/api";
const UA = "Mozilla/5.0 point-taken (FPL assistant)";

export async function fplGet<T>(path: string, revalidate = 1800): Promise<T | null> {
  try {
    const res = await fetch(`${FPL}/${path}`, { headers: { "User-Agent": UA, Accept: "application/json" }, next: { revalidate } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export type FplEvent = {
  id: number; finished: boolean; is_current: boolean; is_next: boolean; deadline_time: string;
  average_entry_score: number; highest_score: number | null; most_selected: number | null; most_transferred_in: number | null;
  most_captained: number | null; most_vice_captained: number | null; top_element: number | null;
  top_element_info: { id: number; points: number } | null; transfers_made: number;
  chip_plays: { chip_name: string; num_played: number }[];
};
export type FplElement = {
  id: number; web_name: string; team: number; element_type: number; now_cost: number; status: string;
  selected_by_percent: string; form: string; points_per_game: string; total_points: number; event_points: number;
  transfers_in_event: number; transfers_out_event: number; cost_change_event: number; cost_change_start: number;
  minutes: number; starts: number; goals_scored: number; assists: number; clean_sheets: number; goals_conceded: number;
  saves: number; bonus: number; bps: number; defensive_contribution?: number; yellow_cards: number; red_cards: number;
  expected_goals: string; expected_assists: string; expected_goal_involvements: string; expected_goals_conceded: string;
  // FPL's own price predictor (2026/27): progress toward the next change in % (±100 = it changes), and projections
  // for tonight (offset 0) and the next two nights. Locked while FPL holds the price (e.g. just after a change).
  price_change_percent?: string | null; price_change_locked_until?: string | null; price_change_calibrating?: boolean;
  price_change_projections?: { offset: number; projected_percent: string; likelihood: number }[] | null;
  ict_index: string; dreamteam_count: number; in_dreamteam: boolean; chance_of_playing_next_round: number | null; news: string;
};
export type FplTeam = { id: number; short_name: string; name: string };
export type Bootstrap = { total_players: number; events: FplEvent[]; elements: FplElement[]; teams: FplTeam[]; element_types: { id: number; singular_name_short: string }[] };

export const fplBootstrap = () => fplGet<Bootstrap>("bootstrap-static/");
