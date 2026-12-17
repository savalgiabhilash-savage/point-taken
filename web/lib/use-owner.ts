"use client";

import * as React from "react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { isOwnerUser } from "@/lib/owner";

/** True when the signed-in user is the owner (shows the Docs page in the nav). */
export function useOwner() {
  const [owner, setOwner] = React.useState(false);
  React.useEffect(() => {
    const sb = createBrowserSupabase();
    sb.auth.getUser().then(({ data }) => setOwner(isOwnerUser(data.user)));
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => setOwner(isOwnerUser(session?.user)));
    return () => sub.subscription.unsubscribe();
  }, []);
  return owner;
}
