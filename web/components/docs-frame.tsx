"use client";

// /docs: the blueprint framed under the app, in the app's Appearance setting (Dark / Light / Match device,
// localStorage "theme"). The blueprint reads data-theme on its <html> (content/architecture.html tokens).
export function DocsFrame() {
  const sync = (f: HTMLIFrameElement | null) => {
    if (!f) return;
    let mode = "dark";
    try { mode = localStorage.getItem("theme") ?? "dark"; } catch {}
    try { f.contentDocument?.documentElement.setAttribute("data-theme", mode); } catch {}
  };
  return (
    <iframe
      src="/docs/content"
      title="Point Taken Blueprint"
      ref={sync}
      onLoad={(e) => sync(e.currentTarget)}
      className="block h-[calc(100dvh-3.5rem)] w-full border-0 md:h-dvh"
    />
  );
}
