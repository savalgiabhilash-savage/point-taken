import { createServerSupabase } from "@/lib/supabase/server";

// When FPL's injury / availability news was last read into the app: the flag check runs every ~20 minutes
// (worker/fpl_worker/flags.py, started by Supabase, migration 0041) and the full refresh stamps it too.
function ago(at: string): { text: string; late: boolean } {
  const mins = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000));
  const text = mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)} h ${mins % 60} min ago`;
  return { text, late: mins > 60 };
}

export async function DataFreshness() {
  const sb = await createServerSupabase();
  const { data } = await sb.from("data_status").select("at").eq("key", "flags_checked").maybeSingle();
  if (!data?.at) return null;
  const { text, late } = ago(data.at as string);
  return (
    <p className={`mt-2 text-xs ${late ? "text-amber-400" : "text-muted-foreground"}`}>
      Injury and availability news checked {text}
      {late ? "; the next check is late and will catch up" : ""}
    </p>
  );
}
