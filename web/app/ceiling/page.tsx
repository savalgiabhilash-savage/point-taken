import { PlayersHeader } from "@/components/players-header";
import { CeilingBoard } from "@/components/ceiling-board";
import { loadCeiling } from "@/lib/ceiling";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta("/ceiling", "FPL Highest Ceiling Players", "FPL players ranked by how high they can score: any gameweek, or the next 3, 5, 7 and 8, with their chance of a 10+ point haul.");
export const revalidate = 1800;

// Players → Ceiling: who can score the most, highest first (lib/ceiling.ts).
export default async function CeilingPage() {
  const { players, gws } = await loadCeiling();
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
      <PlayersHeader view="/ceiling">
        <ul>
          <li>• Ceiling: the points he has at least a 1 in 10 chance of reaching</li>
          <li>• Over several gameweeks it covers the whole run together. It is lower than adding up each week&apos;s ceiling, because big weeks rarely all land</li>
          <li>• Checked on four seasons: real scores went past the ceiling about 1 time in 10, for 1 to 8 gameweeks</li>
          <li>• Good for captains, Triple Captain and chasing rivals. Your transfer plan still picks on expected points</li>
        </ul>
      </PlayersHeader>
      <CeilingBoard players={players} gws={gws} />
    </main>
  );
}
