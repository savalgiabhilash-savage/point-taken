import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell";
import { previewGws } from "@/lib/preview";

export const revalidate = 1800;
export const metadata = { title: "FPL gameweek preview", description: "Point Taken's weekly FPL preview: captains, transfers, differentials, fixtures and injuries, from our projections.", alternates: { canonical: "/preview" } };

// The latest preview; until the first one is written, a short note.
export default async function PreviewIndex() {
  const gws = await previewGws();
  if (gws.length) redirect(`/preview/${gws[0]}`);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Gameweek preview" />
      <p className="mt-4 text-sm text-muted-foreground">The first preview appears about two days before the next deadline. Meanwhile, see the <Link href="/best" className="text-brand hover:underline">Best XI</Link>.</p>
    </main>
  );
}
