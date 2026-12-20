// Service worker for push notifications (deadline reminders, injury alerts, tests).
// Payload: { title, body, url, tag, sig? } as JSON. Tapping a notification opens (or focuses) the app at `url`.

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Point Taken", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Point Taken", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag || undefined, // the same tag replaces an older notification instead of stacking
      data: { url: data.url || "/team", sig: data.sig },
      // "Have you made your changes in FPL?": answer from the notification where the browser shows buttons.
      actions: data.sig ? [{ action: "done", title: "Yes, done" }, { action: "open", title: "Not yet" }] : [],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/team", self.location.origin).href;
  const open = () =>
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    });
  if (event.action !== "done") return event.waitUntil(open());
  // Save the answer; if that fails (signed out, offline), open the page to confirm there.
  event.waitUntil(
    fetch("/api/fpl-done", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sig: event.notification.data?.sig }),
    }).then((r) => (r.ok ? undefined : open()), open),
  );
});
