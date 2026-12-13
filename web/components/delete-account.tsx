"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/components/toast";
import { toNative } from "@/lib/native";

// Settings → Delete account: removes the account and everything stored for it, for good. Type DELETE to confirm.
export function DeleteAccount() {
  const [open, setOpen] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const del = async () => {
    setBusy(true);
    try {
      const j = await (await fetch("/api/account/delete", { method: "POST" })).json();
      if (!j.ok) return void toast(j.error ?? "Couldn't delete the account.", "error", "delete");
      toNative({ type: "signed-out" });
      window.location.href = "/";
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6 rounded-2xl border border-rose-500/30 bg-card p-5">
      <h2 className="font-display text-lg">Delete account</h2>
      <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
        <li>• Removes your account, team, plans, credits, settings and history, for good</li>
        <li>• A Pro plan bought on this website is cancelled. One bought in the iPhone or Android app must be cancelled in that store</li>
      </ul>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="press mt-3 rounded-md border border-rose-500/50 px-3 py-2 text-xs font-semibold text-rose-400">
          Delete my account
        </button>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Type DELETE"
            aria-label="Type DELETE to confirm"
            className="h-9 w-36 rounded-md border border-border bg-background px-3 text-sm"
          />
          <button type="button" onClick={del} disabled={typed !== "DELETE" || busy} className="press rounded-md bg-rose-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">
            {busy ? <Loader2 className="size-4 animate-spin" /> : "Delete for good"}
          </button>
          <button type="button" onClick={() => { setOpen(false); setTyped(""); }} className="text-xs text-muted-foreground">Cancel</button>
        </div>
      )}
    </section>
  );
}
