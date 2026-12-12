"use client";

import * as React from "react";
import { Check, Link2 } from "lucide-react";

/** Share a link: native share sheet where there is one, plus X, WhatsApp and copy. */
export function ShareButtons({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = React.useState(false);
  const enc = encodeURIComponent;
  const btn = "press inline-flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-3 py-1.5 text-sm hover:text-foreground";
  return (
    <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
      <button
        className="press bg-grad rounded-md px-3 py-1.5 text-sm font-semibold"
        onClick={async () => {
          if (navigator.share) { try { await navigator.share({ url, text }); return; } catch { return; } }
          await navigator.clipboard.writeText(`${text} ${url}`);
          setCopied(true);
        }}
      >
        Share
      </button>
      <a className={btn} target="_blank" rel="noopener noreferrer" href={`https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`}>X</a>
      <a className={btn} target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${enc(`${text} ${url}`)}`}>WhatsApp</a>
      <button className={btn} onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
        {copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />} {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
