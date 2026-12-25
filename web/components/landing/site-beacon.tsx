"use client";

import { useEffect } from "react";

// Sends the landing page's funnel events to /api/e: one visit on load, and a click on any link to `start`
// ("Start free" / "Sign in"). Source = ?ref= / ?utm_source=, else the referring site, else "direct".
export function SiteBeacon({ start }: { start: string }) {
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    let source = q.get("ref") || q.get("utm_source") || "";
    if (!source && document.referrer) {
      try {
        const host = new URL(document.referrer).hostname.replace(/^www\./, "");
        if (host !== location.hostname) source = host;
      } catch {}
    }
    const send = (e: "visit" | "cta_click") =>
      navigator.sendBeacon?.("/api/e", new Blob([JSON.stringify({ e, p: location.pathname, s: source || "direct" })], { type: "application/json" }));
    send("visit");
    const onClick = (ev: MouseEvent) => {
      const a = (ev.target as Element | null)?.closest?.("a");
      if (a && new URL(a.href, location.href).pathname === start) send("cta_click");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [start]);
  return null;
}
