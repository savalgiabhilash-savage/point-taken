"use client";

import * as React from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { OPTIONAL_PAGES } from "@/lib/sections";

// Which sub-tabs this user has turned off (Settings → My tabs, or the interview's "Keep it simple"). Saved in their auth
// user_metadata.pages_off, so it follows them across devices without a database change; never set = everything on.
// A copy in localStorage lets the menu draw right away on the next visit.

const KEY = "pages-off";
const NONE: string[] = [];
let off: string[] | null = null; // null = not read yet
const subs = new Set<() => void>();

const clean = (v: unknown) => (Array.isArray(v) ? OPTIONAL_PAGES.map((p) => p.href).filter((h) => v.includes(h)) : NONE);

function set(v: unknown) {
  const next = clean(v);
  if (off && next.join() === off.join()) return;
  off = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  subs.forEach((f) => f());
}

function snapshot() {
  if (!off) {
    try { off = clean(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { off = NONE; }
    const sb = createBrowserSupabase();
    // Signed out = everything on; a failed read keeps what was there.
    sb.auth.getUser().then(({ data, error }) => { if (data.user || error?.name === "AuthSessionMissingError") set(data.user?.user_metadata?.pages_off); });
    sb.auth.onAuthStateChange((e, session) => {
      if (e === "SIGNED_OUT" || e === "SIGNED_IN" || e === "USER_UPDATED") set(session?.user?.user_metadata?.pages_off);
    });
  }
  return off;
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const usePagesOff = () => React.useSyncExternalStore(subscribe, snapshot, () => NONE);

/** Save the whole list of turned-off pages. Shows at once; goes back if it can't be saved. */
export async function savePagesOff(next: string[]) {
  const before = snapshot();
  set(next);
  const { error } = await createBrowserSupabase().auth.updateUser({ data: { pages_off: clean(next) } });
  if (error) { set(before); throw new Error("Couldn't save your tabs. Please try again."); }
}

export const turnOn = (href: string) => savePagesOff(snapshot().filter((h) => h !== href));
