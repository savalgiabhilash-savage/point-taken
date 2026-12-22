"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { PageHeader } from "@/components/shell";
import { REF_COOKIE, REFERRAL_CREDITS } from "@/lib/referral";
import { afterSignIn } from "@/lib/walkthrough";
import { isNativeApp, nativePlatform, toNative } from "@/lib/native";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [invited, setInvited] = React.useState(false);
  const [ios, setIos] = React.useState(false); // inside the iPhone app: offer Sign in with Apple
  // Opened inside Instagram, Facebook, TikTok etc.: Google blocks sign-in in these in-app browsers
  // ("disallowed_useragent"), so say so and offer to open the page in the phone's own browser.
  const [inApp, setInApp] = React.useState<"android" | "ios" | null>(null);

  // Arrived through a friend's invite link (/r/<code> sets the cookie).
  React.useEffect(() => {
    const t = setTimeout(() => {
      setInvited(document.cookie.split("; ").some((c) => c.startsWith(`${REF_COOKIE}=`)));
      setIos(nativePlatform() === "ios");
      const ua = navigator.userAgent;
      if (!isNativeApp() && /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|Snapchat|LinkedInApp|Line\//i.test(ua)) {
        setInApp(/Android/i.test(ua) ? "android" : "ios");
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Coming back from a sign-in or confirmation link that failed (/auth/callback sends ?error=signin or link).
  React.useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("error");
    if (!err) return;
    const text = err === "link"
      ? "That link has expired or was already used. If you've confirmed your email, log in here."
      : "Sign-in didn't finish. If you've just confirmed your email, log in here; otherwise try again.";
    const t = setTimeout(() => setMsg(text), 0);
    return () => clearTimeout(t);
  }, []);

  // Google sign-in: Supabase sends the user to Google, then back to /auth/callback, which sets the session.
  const google = async () => {
    // In the app, Google sign-in runs natively (Google blocks it inside web views); the app sends the session back.
    if (isNativeApp()) return void toNative({ type: "signin", provider: "google" });
    setLoading(true);
    setMsg(null);
    const { error } = await createBrowserSupabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/team` },
    });
    if (error) {
      setMsg(error.message);
      setLoading(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setMsg(null);
    const sb = createBrowserSupabase();
    try {
      if (mode === "signup") {
        const { error } = await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/team` },
        });
        if (error) throw error;
        setMsg(`Check your inbox: we've sent a link to ${email}. Open it to confirm your email (look in spam too). Already have an account? Log in here.`);
        setMode("signin");
      } else {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await fetch("/api/referral/claim", { method: "POST" }).catch(() => {}); // a friend's invite, if any
        router.push(afterSignIn(data.user));
        router.refresh();
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col px-4 py-16 sm:px-6">
      <PageHeader title={<>{mode === "signin" ? "Log in" : "Create account"}</>} />
      <p className="mt-1 text-sm text-muted-foreground">
        {mode === "signin" ? "Sign in to see your team and personalised picks." : "Sign up to track your own FPL team."}
      </p>
      {invited && (
        <p className="mt-4 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
          A friend invited you. Connect your FPL team after signing up and you both get {REFERRAL_CREDITS} free AI credits.
        </p>
      )}

      {inApp ? (
        <div className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
          <p>Google sign-in doesn&apos;t work inside this app&apos;s browser. Open the page in your browser, or sign up with email below.</p>
          <a
            href={inApp === "android"
              ? `intent://${window.location.host}/login#Intent;scheme=https;end`
              : `x-safari-https://${window.location.host}/login`}
            className="press mt-2 inline-flex h-9 items-center rounded-md border border-border bg-card px-3 font-semibold"
          >
            Open in browser
          </a>
          <p className="mt-1.5 text-xs text-muted-foreground">If nothing happens, tap ⋯ at the top right, then &quot;Open in external browser&quot;.</p>
        </div>
      ) : (
      <button
        type="button"
        onClick={google}
        disabled={loading}
        className="press mt-6 flex h-11 w-full items-center justify-center gap-3 rounded-md border border-border bg-white text-sm font-semibold text-[#1f1f1f] hover:bg-zinc-50 disabled:opacity-60"
      >
        <GoogleG />
        Continue with Google
      </button>
      )}
      {ios && (
        <button
          type="button"
          onClick={() => toNative({ type: "signin", provider: "apple" })}
          className="press mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-black text-sm font-semibold text-white"
        >
           Sign in with Apple
        </button>
      )}

      <div className="mt-5 flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or with email
        <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={submit} className="mt-5 space-y-3">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="h-11 w-full rounded-2xl border border-border bg-card px-4 text-base outline-none sm:text-sm focus:border-brand/60"
        />
        <input
          type="password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password (min 6 characters)"
          className="h-11 w-full rounded-2xl border border-border bg-card px-4 text-base outline-none sm:text-sm focus:border-brand/60"
        />
        <button
          type="submit"
          disabled={loading}
          className="h-11 w-full press rounded-md bg-grad glow text-sm font-bold uppercase tracking-wide hover:brightness-110 disabled:opacity-60"
        >
          {loading ? "…" : mode === "signin" ? "Log in" : "Sign up"}
        </button>
      </form>

      {msg && <p className="mt-3 text-sm text-amber-600 dark:text-amber-500">{msg}</p>}

      <button
        onClick={() => {
          setMode(mode === "signin" ? "signup" : "signin");
          setMsg(null);
        }}
        className="mt-4 text-sm text-muted-foreground hover:text-foreground"
      >
        {mode === "signin" ? "Need an account? Sign up" : "Have an account? Log in"}
      </button>
    </main>
  );
}

/** Google's standard four-colour "G" (required on Google sign-in buttons). */
function GoogleG() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
