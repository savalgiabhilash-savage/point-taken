import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Same Supabase project and accounts as the website. The app is a native shell around pointtakenfpl.com
// (src/app/index.tsx): this client only runs the native sign-in (Google, Apple), then hands the session to the
// website inside the WebView, which owns it from then on (cookies). It keeps nothing itself and never
// refreshes, so the two sides can't race to rotate the same refresh token. AsyncStorage holds only the PKCE
// verifier during a Google sign-in.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabase = createClient(url, anon, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});

/** A client that acts as the signed-in user (RLS applies), from the website's current access token. */
export const asUser = (accessToken: string) =>
  createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
