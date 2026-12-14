"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, History } from "lucide-react";
import { toast } from "@/components/toast";
import type { SavedModel } from "@/components/model-lab";

// Lab › Replay (client parts): start a replay of a saved model's decisions, and refresh while one runs.

export function ReplayButtons({ models }: { models: SavedModel[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const start = async (m: SavedModel) => {
    setBusy(m.id);
    try {
      const res = await fetch("/api/lab/replay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: m.name, model_id: m.id, decisions: m.decisions }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { toast(d.error ?? "Couldn't start", "error", "lab"); return; }
      toast("Replay started · 15–30 min", "loading", "lab");
      router.refresh();
    } finally {
      setBusy(null);
    }
  };
  if (!models.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {models.map((m) => (
        <button key={m.id} type="button" disabled={!!busy} onClick={() => start(m)}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#c084fc]/60 bg-[#c084fc]/10 px-3 text-sm disabled:opacity-40">
          {busy === m.id ? <Loader2 className="size-4 animate-spin" /> : <History className="size-4" />}Replay “{m.name}”
        </button>
      ))}
    </div>
  );
}

export function RefreshWhileRunning({ running }: { running: boolean }) {
  const router = useRouter();
  React.useEffect(() => {
    if (!running) return;
    const i = setInterval(() => router.refresh(), 30_000);
    return () => clearInterval(i);
  }, [running, router]);
  return null;
}
