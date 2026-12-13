"use client";

import * as React from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { ShareButtons } from "@/components/share-buttons";
import { REFERRAL_CAP, REFERRAL_CREDITS } from "@/lib/referral";

// Settings → Invite friends: the user's invite link and how many friends have joined / earned credits
// (my_referral(), migration 0028).
type Ref = { code: string; joined: number; rewarded: number; credits_earned: number; cap: number };

export function InviteFriends() {
  const [ref, setRef] = React.useState<Ref | null | undefined>(undefined);
  React.useEffect(() => {
    createBrowserSupabase().rpc("my_referral").then(({ data, error }) => setRef(error ? null : (data as Ref)));
  }, []);
  if (ref === undefined) return null;

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-lg">Invite friends</h2>
      <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
        <li>• When a friend signs up with your link and connects their FPL team, you both get {REFERRAL_CREDITS} AI credits</li>
        <li>• Top-up credits: they never expire. You can earn for up to {REFERRAL_CAP} friends</li>
      </ul>
      {ref ? (
        <>
          <p className="mt-3 break-all rounded-md border border-border bg-background/60 px-3 py-2 text-sm tabular-nums">
            pointtakenfpl.com/r/{ref.code}
          </p>
          <div className="mt-3">
            <ShareButtons
              url={`https://pointtakenfpl.com/r/${ref.code}`}
              text={`I plan my FPL team with Point Taken. Join with my link and we both get ${REFERRAL_CREDITS} free AI credits:`}
            />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {ref.joined} joined · {ref.rewarded} connected a team · {ref.credits_earned} credits earned
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">• Invites aren&apos;t switched on yet (migration 0028).</p>
      )}
    </section>
  );
}
