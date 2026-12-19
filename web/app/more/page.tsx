import { PageHeader } from "@/components/shell";
import { MoreBoard } from "@/components/more-board";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta("/more", "Every Feature in Point Taken", "Find any Point Taken feature: transfer planner, chips, captain picks, player projections, fixtures, rivals, the Model Lab and more, with a one-line description of each.");

export default function MorePage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="All features" />
      <MoreBoard />
    </main>
  );
}
