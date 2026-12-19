"use client";

import * as React from "react";
import { afterSignIn } from "@/lib/walkthrough";
import { usePathname, useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { toast } from "@/components/toast";
import { PRODUCTS } from "@/lib/pricing";
import { NATIVE_EVENT, isNativeApp, toNative, type FromNative } from "@/lib/native";

// Inside the iOS / Android app only (renders nothing): tells the app the current page (its tab bar follows)
// and who is signed in (for push and in-app purchases), and takes the app's messages: a session after native
// sign-in (Google and Apple sign in natively; Google blocks sign-in inside web views), purchase results and
// "go to this page" (a tapped notification). The web page owns the session after that.
export function NativeBridge() {
  const router = useRouter();
  const path = usePathname();

  React.useEffect(() => {
    if (!isNativeApp()) return;
    const sb = createBrowserSupabase();
    (window as unknown as { __ptNative: { receive: (m: FromNative) => void } }).__ptNative = {
      receive: async (m) => {
        window.dispatchEvent(new CustomEvent<FromNative>(NATIVE_EVENT, { detail: m }));
        if (m.type === "session") {
          const { data, error } = await sb.auth.setSession({ access_token: m.access_token, refresh_token: m.refresh_token });
          if (error) toast(`Sign-in didn't finish: ${error.message}`, "error", "native-signin");
          else {
            router.push(afterSignIn(data.user, window.location.pathname === "/login" ? "/team" : window.location.pathname));
            router.refresh();
          }
        } else if (m.type === "navigate" && m.path.startsWith("/")) {
          router.push(m.path);
        } else if (m.type === "purchased") {
          toast(`${PRODUCTS[m.product].name}: thank you! It's on your account now.`, "success", "native-buy");
        } else if (m.type === "purchase-failed") {
          toast(m.message, "error", "native-buy");
        } else if (m.type === "notice") {
          toast(m.message, m.error ? "error" : "success", "native-notice");
        }
      },
    };
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => {
      if (session) toNative({ type: "signed-in", userId: session.user.id, accessToken: session.access_token });
      else toNative({ type: "signed-out" });
    });
    return () => sub.subscription.unsubscribe();
  }, [router]);

  React.useEffect(() => {
    if (isNativeApp()) toNative({ type: "route", path });
  }, [path]);

  return null;
}
