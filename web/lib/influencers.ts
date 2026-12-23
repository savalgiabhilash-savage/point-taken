// Follow the experts: the curated FPL creators (My Team → Experts). Picked on 2026-12-23 for reach plus a checked
// rank record. Team IDs are this season's (2026/27), from Fantasy Football Scout's "Great and the Good" articles and
// Premier Fantasy Tools' most-popular managers list, each checked against the FPL API (manager name matches).
// FPL team IDs change every season: refresh this list each summer from the same two sources.
// reach: YouTube subscribers (Feedspot, 23 Dec 2026) where known; null = mainly on X, count not checked.

export type Influencer = { entry: number; name: string; channel: string; url: string | null; reach: number | null };

export const INFLUENCERS: Influencer[] = [
  { entry: 3054, name: "FPL Harry", channel: "YouTube", url: "https://www.youtube.com/@FPLHarry", reach: 253_000 },
  { entry: 41, name: "Let's Talk FPL", channel: "YouTube", url: "https://www.youtube.com/channel/UCxeOc7eFxq37yW_Nc-69deA", reach: 518_000 },
  { entry: 298, name: "FPL Focal", channel: "YouTube", url: "https://www.youtube.com/@FPLFocal", reach: 259_000 },
  { entry: 53517, name: "Ben Crellin", channel: "X", url: "https://x.com/BenCrellin", reach: null },
  { entry: 120, name: "FPL Mate", channel: "YouTube", url: "https://www.youtube.com/channel/UCweDAlFm2LnVcOqaFU4_AGA", reach: 267_000 },
  { entry: 199, name: "FPL Raptor", channel: "YouTube", url: "https://www.youtube.com/channel/UC54QLWzsMifTRjNQ02z5pCw", reach: 190_000 },
  { entry: 5133, name: "BigManBakar", channel: "X", url: "https://x.com/BigManBakar", reach: null },
  { entry: 3315, name: "Pras (The FPL Wire)", channel: "X", url: "https://x.com/pras_fpl", reach: 45_600 },
  { entry: 179777, name: "Tom Dollimore", channel: "X", url: "https://x.com/FPL_Barbossa", reach: null },
  { entry: 2076855, name: "Elevenify", channel: "Web", url: "https://elevenify.com", reach: null },
  { entry: 2712, name: "Thomas Brønsby", channel: "X", url: "https://x.com/FPL_Bronx", reach: null },
  { entry: 1519295, name: "DinhoFPL", channel: "X", url: "https://x.com/DinhoFPL", reach: null },
  { entry: 22493, name: "Huss E", channel: "X", url: "https://x.com/Hmm_kae", reach: null },
  { entry: 35633, name: "Erik Ibsen (TheFPLStudy)", channel: "FPL", url: null, reach: null },
  { entry: 14656, name: "Luke Williams", channel: "X", url: "https://x.com/dis_fpl", reach: null },
  { entry: 176749, name: "FPL General", channel: "X", url: "https://x.com/FPLGeneral", reach: null },
  { entry: 246, name: "FPL BlackBox (Az)", channel: "FPL", url: null, reach: null },
  { entry: 252, name: "Mark Sutherns", channel: "FPL", url: null, reach: null },
  { entry: 6816, name: "Lateriser", channel: "FPL", url: null, reach: null },
  { entry: 70063, name: "Holly Shand", channel: "YouTube", url: null, reach: 41_900 },
];
