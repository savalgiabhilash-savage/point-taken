"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BuyVerdict } from "@/lib/should-buy";

// "Should he be in your team?" at the foot of the player page. The page itself is cached and public, so this asks
// /api/should-buy for the signed-in user's answer; signed out (or before it loads), it shows the sign-up box.
export function ShouldBuy({ id, name }: { id: number; name: string }) {
  const [v, setV] = useState<BuyVerdict | null>(null);
  useEffect(() => {
    fetch(`/api/should-buy?id=${id}`).then((r) => (r.ok ? r.json() : null)).then(setV).catch(() => setV(null));
  }, [id]);

  if (!v || v.kind === "signed_out") {
    return (
      <Box title="Should he be in your team?" plain>
        <p className="max-w-md text-sm text-muted-foreground">Connect your FPL team and Point Taken plans your transfers, captain and chips around players like {name}. Free.</p>
        <div className="flex gap-2">
          <Link href="/login" className="press bg-grad glow rounded-md px-5 py-2.5 text-sm font-semibold">Start free</Link>
          <Link href="/rate" className="rounded-md border border-border px-5 py-2.5 text-sm">Rate my team</Link>
        </div>
      </Box>
    );
  }
  if (v.kind === "no_team") {
    return (
      <Box title="Should he be in your team?" plain>
        <p className="max-w-md text-sm text-muted-foreground">Add your FPL Team ID and we&apos;ll check {name} against your own squad.</p>
        <Link href="/settings" className="press bg-grad glow rounded-md px-5 py-2.5 text-sm font-semibold">Add my Team ID</Link>
      </Box>
    );
  }
  const pts = (x: number) => `${x.toFixed(1)} pts`;
  const planLink = <Link href="/optimizer" className="rounded-md border border-border px-5 py-2.5 text-sm">See my plan</Link>;
  if (v.kind === "owned") {
    return (
      <Box title={v.sellGw ? `Your plan sells him in GW${v.sellGw}` : "Keep him"}>
        <p className="max-w-md text-sm text-muted-foreground">
          {v.sellGw
            ? `${name} is in your squad. Your plan swaps him${v.sellFor ? ` for ${v.sellFor}` : ""} in GW${v.sellGw}.`
            : `${name} is in your squad and your plan keeps him for every week it covers. ${pts(v.xp)} over the next 5 GWs.`}
        </p>
        {planLink}
      </Box>
    );
  }
  if (v.kind === "planned") {
    return (
      <Box title={`Yes: your plan buys him in GW${v.gw}`}>
        <p className="max-w-md text-sm text-muted-foreground">{name} is already in your transfer plan{v.forName ? `, replacing ${v.forName}` : ""}.</p>
        {planLink}
      </Box>
    );
  }
  const title = { yes: "Worth a look", close: "Close call", no: "Not for your team", cant: "Not possible right now" }[v.verdict];
  const body =
    v.verdict === "cant"
      ? v.reason ?? `There's no way to fit ${name} into your squad this week.`
      : v.out && v.gain != null
        ? v.gain > 0
          ? `Your best like-for-like swap is ${v.out.name} → ${name}: +${v.gain.toFixed(1)} pts over the next 5 GWs (${pts(v.xp)} vs ${pts(v.out.xp)}). ` +
            (v.verdict === "yes"
              ? "Your plan prefers other moves, so check it before using a transfer."
              : "That's about what a free transfer is worth, so holding is fine.")
          : `Your best swap would be ${v.out.name} → ${name}, but ${v.out.name} projects ${pts(v.out.xp)} over the next 5 GWs, ${Math.abs(v.gain).toFixed(1)} more than ${name} (${pts(v.xp)}).`
        : "";
  return (
    <Box title={title}>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      {planLink}
    </Box>
  );
}

function Box({ title, plain, children }: { title: string; plain?: boolean; children: React.ReactNode }) {
  return (
    <div className="lp-glass mt-10 flex flex-col items-center gap-3 p-6 text-center">
      {plain ? null : <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Should he be in your team?</p>}
      <p className="font-display text-2xl">{title}</p>
      {children}
    </div>
  );
}
