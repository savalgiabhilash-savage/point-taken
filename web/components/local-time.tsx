"use client";

import * as React from "react";

// Every time the app shows goes through here, in the viewer's own time zone with its name ("19 Dec, 16:30 IST").
// The server doesn't know the zone, so it renders UTC (labelled) and the browser swaps it in as the page loads.
// useSyncExternalStore with a no-op subscribe never re-rendered after hydration, so times stayed in UTC;
// a mount effect swaps the zone in reliably.
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

function zoneName(d: Date, timeZone: string): string {
  // en-GB only knows UK names ("GMT+5:30" for India), so ask the viewer's own region, then India, for a short name.
  for (const l of [navigatorLanguage(), "en-IN", "en-GB"]) {
    const n = new Intl.DateTimeFormat(l, { timeZone, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value;
    if (n && !/^(GMT|UTC)[+-]/.test(n)) return n;
  }
  return new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}
const navigatorLanguage = () => (typeof navigator !== "undefined" && navigator.language?.startsWith("en") ? navigator.language : "en-GB");

/** `show`: "datetime" (default), "date" or "time". `weekday` / `year` add those parts. */
export function LocalTime({ at, show = "datetime", weekday, year }: { at: string; show?: "datetime" | "date" | "time"; weekday?: boolean; year?: boolean }) {
  const [timeZone, setTimeZone] = React.useState("UTC");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the zone is only known in the browser
  React.useEffect(() => setTimeZone(browserZone()), []);
  const d = new Date(at);
  const text = d.toLocaleString("en-GB", {
    timeZone,
    ...(show !== "time" ? { day: "numeric", month: "short", ...(weekday ? { weekday: "short" } : {}), ...(year ? { year: "numeric" } : {}) } as const : {}),
    ...(show !== "date" ? { hour: "2-digit", minute: "2-digit" } as const : {}),
  });
  return <time dateTime={at}>{text}{show !== "date" ? ` ${timeZone === "UTC" ? "UTC" : zoneName(d, timeZone)}` : ""}</time>;
}
