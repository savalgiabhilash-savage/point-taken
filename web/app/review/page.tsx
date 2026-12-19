import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { myReviews, type MyReview } from "@/lib/my-review";
import { PageHeader } from "@/components/shell";
import { ReviewBody } from "@/components/review-body";

export const dynamic = "force-dynamic";
export const metadata = { title: "Gameweek review", robots: { index: false } };

// Gameweek review (lib/my-review.ts): the team you played against the app's last plan before the deadline, in real points.
export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ gw?: string }> }) {
  const { gw } = await searchParams;
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  const wrap = (body: React.ReactNode) => (
    <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Gameweek review">
        <ul>
          <li>• Your team against the app&apos;s last plan before that deadline, both scored on real FPL points</li>
          <li>• Auto-subs, captain, chips and hits are counted for both</li>
          <li>• Each week the app plans from the team you really had, so every gameweek is a fresh comparison</li>
          <li>• One week is mostly luck. The season total says more</li>
        </ul>
      </PageHeader>
      {body}
    </main>
  );
  const note = (c: React.ReactNode) => wrap(<p className="mt-4 text-sm text-muted-foreground">{c}</p>);

  if (!auth.user) return note(<><Link href="/login" className="text-brand hover:underline">Log in</Link> and connect your FPL team to see how your choices did.</>);
  const { data: prof } = await sb.from("profiles").select("fpl_entry_id").eq("id", auth.user.id).maybeSingle();
  const entry = (prof?.fpl_entry_id as number | null) ?? null;
  if (!entry) return note(<>Connect your FPL team in <Link href="/settings#team" className="text-brand hover:underline">Settings</Link> to see how your choices did.</>);

  let all: MyReview[];
  try {
    all = await myReviews(sb, auth.user.id, entry);
  } catch {
    return wrap(<p className="mt-4 text-sm text-amber-400">Couldn&apos;t load your results from FPL. Try again in a minute.</p>);
  }
  if (!all.length) return note("Your first review appears once a gameweek you had a plan for has finished.");
  return wrap(<ReviewBody all={all} r={all.find((x) => String(x.gw) === gw) ?? all[0]} />);
}
