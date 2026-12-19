"use client";

import { Notes } from "@/components/notes";
import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "@/components/toast";
import { confetti } from "@/components/confetti";
import { PRODUCTS, type Product } from "@/lib/pricing";
import { NATIVE_EVENT, isNativeApp, toNative, type FromNative } from "@/lib/native";

// Settings → Plan & credits: plan, credits left, buy buttons (Dodo Payments checkout), manage subscription,
// and the user's own Claude key for the Own-key pass. Also exports BuyButton, used on the Pricing page.

type State = {
  owner: boolean; plan: "free" | "pro" | "own_key"; pro: boolean; own_key: boolean; allowance: number; used: number;
  monthly_left: number; topup: number; left: number; pro_until: string | null; pro_status: string | null;
  own_key_until: string | null; can_manage: boolean; has_key: boolean; key_last4: string | null;
  pay_source?: "dodo" | "app_store" | "play_store" | null;
  access?: boolean; trial?: boolean; trial_until?: string | null;
  view_as?: "free" | "pro" | null; // owner only (migration 0032): see the app as a free user or as Pro
};
export type BillingInfo = { signedIn: boolean; canBuy: boolean; mode: "off" | "test" | "live"; state?: State | null };

export function useBilling() {
  const [info, setInfo] = React.useState<BillingInfo | null>(null);
  const load = React.useCallback(() => {
    fetch("/api/billing/state").then((r) => r.json()).then(setInfo).catch(() => setInfo(null));
  }, []);
  React.useEffect(load, [load]);
  // In the app: after an in-app purchase the store's webhook updates billing within seconds; re-read twice.
  React.useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<FromNative>).detail.type !== "purchased") return;
      load();
      setTimeout(load, 4000);
    };
    window.addEventListener(NATIVE_EVENT, on);
    return () => window.removeEventListener(NATIVE_EVENT, on);
  }, [load]);
  return { info, reload: load };
}

export function BuyButton({ product, info, label, className }: { product: Product; info: BillingInfo | null; label?: string; className?: string }) {
  const [busy, setBusy] = React.useState(false);
  if (!info) return null;
  if (!info.signedIn) {
    return <Link href="/login" className={className}>Log in to buy</Link>;
  }
  // In the iOS / Android app, purchases go through the App Store / Google Play (store rules), via the app.
  if (isNativeApp()) {
    return (
      <button type="button" onClick={() => toNative({ type: "buy", product })} className={className}>
        {label ?? `Buy ${PRODUCTS[product].name}`}
      </button>
    );
  }
  if (!info.canBuy) return <span className="text-xs text-muted-foreground">Coming soon</span>;
  const buy = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/billing/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ product }) });
      const j = await res.json();
      if (j.url) window.location.href = j.url;
      else toast(j.error ?? "Couldn't start checkout.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={buy} disabled={busy} className={className}>
      {busy ? <Loader2 className="mx-auto size-4 animate-spin" /> : (label ?? `Buy ${PRODUCTS[product].name}`)}
    </button>
  );
}

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const btn = "press inline-flex min-h-10 items-center whitespace-nowrap rounded-md border border-border bg-secondary px-3 py-2 text-xs font-semibold hover:border-brand/60 disabled:opacity-60";
const submit = "press bg-grad inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-md px-4 text-sm font-semibold disabled:opacity-60";

export function PlanCredits() {
  const { info, reload } = useBilling();
  const [key, setKey] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const st = info?.state;
  // Back from a Pro checkout (return_url ?paid=1) with Pro now on: celebrate once, then drop the flag from the URL.
  const paidPro = !!st?.pro;
  React.useEffect(() => {
    const u = new URL(window.location.href);
    if (!paidPro || u.searchParams.get("paid") !== "1") return;
    confetti();
    u.searchParams.delete("paid");
    window.history.replaceState(null, "", u.toString());
  }, [paidPro]);

  if (!info) return null;
  if (!st) {
    return (
      <section className="mt-6 rounded-2xl border border-border bg-card p-5">
        <h2 className="font-display text-lg">Plan &amp; credits</h2>
        <p className="mt-1 text-sm text-muted-foreground">• Plans aren&apos;t switched on yet (migration 0021).</p>
      </section>
    );
  }

  const saveKey = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/billing/key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
      const j = await res.json();
      toast(j.ok ? "Key saved" : (j.error ?? "Couldn't save the key."));
      if (j.ok) { setKey(""); reload(); }
    } finally {
      setSaving(false);
    }
  };
  const removeKey = async () => {
    const j = await (await fetch("/api/billing/key", { method: "DELETE" })).json();
    toast(j.ok ? "Key removed" : (j.error ?? "Couldn't remove the key."));
    reload();
  };

  const openPortal = async () => {
    const j = await (await fetch("/api/billing/portal", { method: "POST" })).json();
    if (j.url) window.open(j.url, "_blank", "noopener");
    else toast(j.error ?? "Couldn't open the subscription portal.");
  };

  const planName = st.owner ? "Owner (no charge)" : st.pro ? (st.pro_status === "season" ? "Pro season pass" : st.pro_status === "code" ? "Pro (access code)" : "Pro") : st.trial ? "Pro trial" : st.own_key ? "Own key" : "Free";
  const planSub = st.pro
    ? st.pro_status === "season" || st.pro_status === "code" ? `until ${date(st.pro_until)}` : `${st.pro_status === "cancelled" ? "ends" : "renews"} ${date(st.pro_until)}`
    : st.trial ? `ends ${date(st.trial_until ?? null)}` : st.own_key ? `until ${date(st.own_key_until)}` : undefined;
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg">Plan &amp; credits</h2>
        <Link href="/pricing" className="text-xs text-sky-300 hover:underline">See plans</Link>
      </div>
      <Notes label="What Pro and credits cover" className="mt-1"><ul>
        <li>• Pro unlocks the full transfer plan, chips, Planner, lock / ban, rivals deep-dive and plan-change alerts</li>
        <li>• Credits pay for what costs us money: Ask AI (1), screenshot import (2), Optimize my squad (1)</li>
      </ul></Notes>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Plan" value={planName} sub={planSub} />
        <Tile label="Credits left" value={st.owner ? "∞" : String(st.left)} sub={st.owner ? undefined : `${st.monthly_left} of ${st.allowance} this month + ${st.topup} top-up`} />
        <Tile label="Resets" value="1st of the month" sub="top-ups never expire" />
      </div>

      {st.owner ? <OwnerView view={st.view_as ?? "pro"} /> : null}

      {!st.owner ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!st.pro ? <BuyButton product="pro" info={info} label={`Go Pro · ${PRODUCTS.pro.price}/mo`} className={btn} /> : null}
          {!st.pro ? <BuyButton product="pro_season" info={info} label={`Season pass · ${PRODUCTS.pro_season.price}`} className={btn} /> : null}
          <BuyButton product="topup" info={info} label={`Top up ${PRODUCTS.topup.price}`} className={btn} />
          {!st.own_key ? <BuyButton product="season" info={info} label={`Own-key pass ${PRODUCTS.season.price}`} className={btn} /> : null}
          {st.pro && (st.pay_source === "app_store" || st.pay_source === "play_store") ? (
            isNativeApp() ? (
              <button type="button" onClick={() => toNative({ type: "manage-subscription" })} className={btn}>Manage subscription</button>
            ) : (
              <span className="text-xs text-muted-foreground">Pro was bought in the app: manage it in {st.pay_source === "app_store" ? "the App Store" : "Google Play"} on your phone</span>
            )
          ) : null}
          {st.can_manage && st.pay_source !== "app_store" && st.pay_source !== "play_store" && !isNativeApp() ? (
            <button type="button" onClick={openPortal} className={btn}>Manage subscription ↗</button>
          ) : null}
          {isNativeApp() ? (
            <button type="button" onClick={() => toNative({ type: "restore" })} className={btn}>Restore purchases</button>
          ) : null}
        </div>
      ) : null}

      {!st.owner && !st.pro ? <RedeemCode onDone={reload} /> : null}

      <div className="mt-4 border-t border-border/60 pt-3">
        <h3 className="text-sm font-semibold">Your own Claude API key</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          • With the Own-key pass, Ask AI and screenshot imports run on your key (billed by Anthropic to you) and use no credits. Stored encrypted; never shown again.
        </p>
        {st.has_key ? (
          <div className="mt-2 flex items-center gap-2 text-sm">
            <span className="tabular-nums">sk-ant-…{st.key_last4}</span>
            {!st.own_key ? <span className="text-xs text-amber-300">needs the Own-key pass to be used</span> : <span className="text-xs text-emerald-300">in use</span>}
            <button type="button" onClick={removeKey} className="ml-auto text-xs text-muted-foreground hover:text-foreground">Remove</button>
          </div>
        ) : (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => { e.preventDefault(); saveKey(); }}
          >
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="sk-ant-…"
              className="h-10 flex-1 rounded-xl border border-border bg-background px-3 text-base outline-none sm:text-sm focus:border-brand/60"
            />
            <button type="submit" disabled={saving || !key.trim()} className={submit}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : "Save key"}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}

/** Access code (migration 0033): gives this account Pro until the code's date, for a limited number of accounts. */
function RedeemCode({ onDone }: { onDone: () => void }) {
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const redeem = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/billing/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const j = await res.json();
      if (!j.ok) { toast(j.error ?? "Couldn't use that code."); return; }
      if (!j.already) confetti();
      toast(j.already ? "This code is already on your account" : `Pro is on until ${date(j.pro_until ?? null)} · your plan is re-made in ~2 min`);
      setCode("");
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <h3 className="text-sm font-semibold">Have an access code?</h3>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); redeem(); }}>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX"
          aria-label="Access code"
          className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-base uppercase outline-none sm:text-sm focus:border-brand/60"
        />
        <button type="submit" disabled={busy || !code.trim()} className={submit}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : "Redeem"}
        </button>
      </form>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-background/40 px-3 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** Owner only: switch between seeing the app as a free user and as Pro (api/owner-view, migration 0032). */
function OwnerView({ view }: { view: "free" | "pro" }) {
  const [busy, setBusy] = React.useState(false);
  const pick = async (v: "free" | "pro") => {
    if (v === view) return;
    setBusy(true);
    try {
      const j = await (await fetch("/api/owner-view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ view: v }) })).json();
      if (!j.ok) { toast(j.error ?? "Couldn't switch."); return; }
      toast(`Viewing as ${v === "free" ? "a free user" : "Pro"}${j.replanning ? " · your plan is re-made in ~2 min" : ""}`);
      setTimeout(() => window.location.reload(), 800);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm">
      <span className="text-muted-foreground">Owner: see the app as</span>
      <div className="inline-flex overflow-hidden rounded-md border border-border">
        {(["free", "pro"] as const).map((v) => (
          <button key={v} type="button" disabled={busy} aria-pressed={view === v} onClick={() => pick(v)}
            className={`px-3 py-1 text-xs ${view === v ? "bg-brand-soft font-semibold" : "text-muted-foreground"}`}>{v === "free" ? "Free user" : "Pro"}</button>
        ))}
      </div>
      <span className="text-xs text-muted-foreground">Only you see this. Free view stores this week&apos;s plan only, like a free account.</span>
    </div>
  );
}
