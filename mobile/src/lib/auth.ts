import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '@/lib/supabase';

// Native sign-in. Google blocks sign-in inside web views, and the App Store requires Sign in with Apple next to
// Google, so both run here and return the session for the website (src/app/index.tsx sends it into the WebView).
export type Tokens = { access_token: string; refresh_token: string };
export type SignInResult = { tokens: Tokens } | { error: string } | { cancelled: true };

// Closes the sign-in browser window if the app was reopened from it.
WebBrowser.maybeCompleteAuthSession();

// Google: Supabase gives us Google's sign-in URL, we open it in a secure in-app browser, and Google (via
// Supabase) sends the browser back to pointtaken://auth/callback?code=…; we swap the one-time code for a session.
export async function signInWithGoogle(): Promise<SignInResult> {
  const redirectTo = Linking.createURL('auth/callback');
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data?.url) return { error: error?.message ?? 'Could not start Google sign-in.' };
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return { cancelled: true };
  const code = new URL(res.url).searchParams.get('code');
  if (!code) return { error: "Google sign-in didn't finish. Please try again." };
  const { data: s, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
  if (exErr || !s.session) return { error: exErr?.message ?? "Google sign-in didn't finish." };
  return { tokens: { access_token: s.session.access_token, refresh_token: s.session.refresh_token } };
}

// Apple (iPhone only): the system sheet gives an identity token, which Supabase verifies (Apple provider on in
// Supabase, with this app's bundle id as an authorised client id).
export async function signInWithApple(): Promise<SignInResult> {
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!cred.identityToken) return { error: 'Apple sign-in returned no token.' };
    const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
    if (error || !data.session) return { error: error?.message ?? "Apple sign-in didn't finish." };
    return { tokens: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return { cancelled: true };
    return { error: e instanceof Error ? e.message : "Apple sign-in didn't finish." };
  }
}
