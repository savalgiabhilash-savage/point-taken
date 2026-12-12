import { redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/shell";
import { pageMeta } from "@/lib/seo";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = pageMeta(
  "/rate",
  "Rate My FPL Team: Free Score Out of 100",
  "Enter your FPL team ID and get a free score out of 100 from projected points over the next 5 gameweeks, your three weakest spots and the best transfer for each, plus an image to share.",
);

// Rate my team: enter any FPL team ID (no sign-in needed). ?id=123 goes straight to /rate/123.
export default async function RatePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  const id = Number(sp.id);
  if (Number.isInteger(id) && id > 0) redirect(`/rate/${id}`);
  let mine: number | null = null;
  try {
    const sb = await createServerSupabase();
    const { data: auth } = await sb.auth.getUser();
    if (auth.user) {
      const { data } = await sb.from("profiles").select("fpl_entry_id").eq("id", auth.user.id).maybeSingle();
      mine = (data?.fpl_entry_id as number | null) ?? null;
    }
  } catch {}
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title="Rate my team">
        <ul>
          <li>• A score out of 100 for any FPL squad: its best XI&apos;s projected points over the next 5 gameweeks vs the best XI your budget could buy</li>
          <li>• Plus your three weakest spots and the best transfer for each, and an image to share</li>
        </ul>
      </PageHeader>
      <form action="/rate" className="lp-glass mt-6 flex flex-col gap-3 p-5 sm:flex-row">
        <label className="sr-only" htmlFor="id">FPL team ID</label>
        <input id="id" name="id" inputMode="numeric" pattern="[0-9]*" required placeholder="Your FPL team ID, e.g. 1234567"
          defaultValue={mine ?? undefined}
          className="flex-1 rounded-md border border-border bg-background px-3 py-2.5 font-mono text-sm outline-none focus:border-brand" />
        <button className="press bg-grad glow rounded-md px-5 py-2.5 text-sm font-semibold">Rate it</button>
      </form>
      <p className="mt-3 text-xs text-muted-foreground">
        Find your team ID in the address of your Points page on the FPL website: fantasy.premierleague.com/entry/<b>1234567</b>/event/15.
        {mine ? <> Yours is filled in. <Link href={`/rate/${mine}`} className="text-brand hover:underline">Rate it now</Link>.</> : null}
      </p>
    </main>
  );
}
