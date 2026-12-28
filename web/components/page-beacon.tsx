"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";

// Records which pages signed-in users open (migration 0050, track_page → page_views; read in the Control room).
// Dynamic segments are folded so a path never names a player, team or league: /player/123-salah → /player/[slug].
const DYNAMIC: [RegExp, string][] = [
  [/^\/player\/[^/]+/, "/player/[slug]"],
  [/^\/experts\/[^/]+/, "/experts/[entry]"],
  [/^\/form\/[^/]+/, "/form/[team]"],
  [/^\/preview\/\d+/, "/preview/[gw]"],
  [/^\/accuracy\/gw\/\d+/, "/accuracy/gw/[gw]"],
  [/^\/rate\/[^/]+/, "/rate/[id]"],
  [/^\/r\/[^/]+/, "/r/[code]"],
];
const fold = (p: string) => DYNAMIC.reduce((s, [re, to]) => s.replace(re, to), p);

export function PageBeacon() {
  const path = usePathname();
  useEffect(() => {
    if (!path) return;
    const sb = createBrowserSupabase();
    sb.auth.getSession().then(({ data }) => {
      if (data.session) sb.rpc("track_page", { p: fold(path) }).then(() => {}, () => {}); // fails quietly before 0050 runs
    });
  }, [path]);
  return null;
}
