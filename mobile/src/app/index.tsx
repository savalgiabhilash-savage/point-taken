import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { SymbolView } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { signInWithApple, signInWithGoogle, type SignInResult } from '@/lib/auth';
import { registerPush } from '@/lib/push';
import { buy, manageSubscription, purchasesLogIn, purchasesLogOut, restore, setupPurchases, type Product } from '@/lib/purchases';

// The app: pointtakenfpl.com in a WebView, with a native tab bar, native sign-in (Google, Apple), push and
// in-app purchases. The website knows it's inside the app from "PointTakenApp/<os>" in the user agent and the
// `native-app` class on <html> (it then hides its own tab bar and buying goes through the stores). The two talk
// in JSON messages: web/lib/native.ts has the list. Every website deploy reaches the app without a store update.

const SITE = (process.env.EXPO_PUBLIC_SITE_URL || 'https://app.pointtakenfpl.com').replace(/\/$/, '');
const SITE_HOST = new URL(SITE).host;
// Both addresses stay inside the app: the app host and the marketing site (pricing, legal pages) it links to.
const OWN_HOSTS = new Set([SITE_HOST, 'app.pointtakenfpl.com', 'pointtakenfpl.com']);
const BG = '#0a1024'; // the website's dark background
const INK = '#eef2ff';
const MUTED = '#8b93b5';
const ACCENT = '#22d3ee';

// Mirrors web/lib/sections.ts: a tab is active when the page is one of its pages.
const TABS = [
  { key: 'team', label: 'My Team', ios: 'tshirt', android: 'apparel', home: '/team', pages: ['/team', '/news', '/leagues', '/review'] },
  { key: 'plan', label: 'Plan', ios: 'list.clipboard', android: 'assignment', home: '/optimizer', pages: ['/optimizer', '/chips', '/best', '/rate'] },
  { key: 'players', label: 'Players', ios: 'person.2', android: 'group', home: '/players', pages: ['/players', '/player', '/ceiling', '/form', '/differentials', '/compare', '/set-pieces', '/market'] },
  { key: 'gameweek', label: 'Gameweek', ios: 'calendar', android: 'calendar_month', home: '/preview', pages: ['/preview', '/fixtures', '/lineups', '/stats'] },
  { key: 'more', label: 'More', ios: 'ellipsis', android: 'more_horiz', home: '/more', pages: ['/more', '/guide', '/lab', '/accuracy', '/pricing', '/settings', '/docs', '/control', '/privacy', '/terms', '/refunds'] },
] as const;
const tabFor = (path: string) => TABS.find((t) => t.pages.some((p) => path === p || path.startsWith(p + '/')))?.key ?? null;

type FromWeb =
  | { type: 'route'; path: string }
  | { type: 'signed-in'; userId: string; accessToken: string }
  | { type: 'signed-out' }
  | { type: 'signin'; provider: 'google' | 'apple' }
  | { type: 'buy'; product: Product }
  | { type: 'manage-subscription' }
  | { type: 'restore' }
  | { type: 'push-enable' }
  | { type: 'share'; url: string; text: string };

// Mark the page as the app's before any of its scripts run.
const BEFORE_LOAD = `document.documentElement.classList.add('native-app'); true;`;

export default function App() {
  const web = useRef<WebView>(null);
  const ready = useRef(false); // the page's bridge is listening (it posted its first "route")
  const queue = useRef<object[]>([]);
  const user = useRef<{ id: string; token: string } | null>(null);
  const askedPush = useRef(false);
  const [startUrl, setStartUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>('team');
  const [offline, setOffline] = useState(false);
  const canGoBack = useRef(false);

  const send = useCallback((msg: object) => {
    if (!ready.current) return void queue.current.push(msg);
    web.current?.injectJavaScript(`window.__ptNative&&window.__ptNative.receive(${JSON.stringify(msg)});true;`);
  }, []);

  // Start page: a tapped notification's page if the app was opened from one, else My Team.
  useEffect(() => {
    setupPurchases();
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        const url = r?.notification.request.content.data?.url;
        setStartUrl(`${SITE}${typeof url === 'string' && url.startsWith('/') ? url : '/team'}`);
      })
      .catch(() => setStartUrl(`${SITE}/team`));
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const url = r.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) send({ type: 'navigate', path: url });
    });
    return () => sub.remove();
  }, [send]);

  // Android back button: back in the page history first.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  const signIn = async (provider: 'google' | 'apple') => {
    const r: SignInResult = provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
    if ('tokens' in r) send({ type: 'session', ...r.tokens });
    else if ('error' in r) send({ type: 'notice', message: r.error, error: true });
  };

  const onMessage = async (e: WebViewMessageEvent) => {
    let m: FromWeb;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    switch (m.type) {
      case 'route':
        if (!ready.current) {
          ready.current = true;
          queue.current.splice(0).forEach(send);
        }
        setTab(tabFor(m.path));
        break;
      case 'signed-in': {
        const first = user.current?.id !== m.userId;
        user.current = { id: m.userId, token: m.accessToken };
        if (first) {
          purchasesLogIn(m.userId);
          // Ask for notifications once, right after sign-in; later launches just refresh the token if allowed.
          const r = await registerPush(m.accessToken, m.userId, !askedPush.current);
          askedPush.current = true;
          if (r === 'on') send({ type: 'push-enabled' });
        }
        break;
      }
      case 'signed-out':
        user.current = null;
        purchasesLogOut();
        break;
      case 'signin':
        await signIn(m.provider);
        break;
      case 'push-enable': {
        if (!user.current) return send({ type: 'navigate', path: '/login' });
        const r = await registerPush(user.current.token, user.current.id, true);
        if (r === 'on') send({ type: 'push-enabled' });
        else send({ type: 'notice', error: true, message: r === 'denied' ? 'Notifications are off for Point Taken in your phone settings.' : "Couldn't turn notifications on." });
        break;
      }
      case 'buy': {
        if (!user.current) return send({ type: 'navigate', path: '/login' });
        const r = await buy(m.product);
        if (r === 'ok') send({ type: 'purchased', product: m.product });
        else if (r !== 'cancelled') send({ type: 'purchase-failed', message: r });
        break;
      }
      case 'restore':
        send({ type: 'notice', message: await restore() });
        break;
      case 'manage-subscription':
        await manageSubscription();
        break;
      case 'share':
        await Share.share({ message: `${m.text} ${m.url}` }).catch(() => {});
        break;
    }
  };

  const goTab = (t: (typeof TABS)[number]) => {
    Haptics.selectionAsync().catch(() => {});
    setTab(t.key);
    send({ type: 'navigate', path: t.home });
  };

  if (!startUrl) return <View style={styles.root} />;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      {offline ? (
        <View style={styles.offline}>
          <Text style={styles.offTitle}>You&apos;re offline</Text>
          <Text style={styles.offBody}>Point Taken needs a connection for live projections and your plan.</Text>
          <Pressable style={styles.retry} onPress={() => { setOffline(false); web.current?.reload(); }}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
      <WebView
        ref={web}
        source={{ uri: startUrl }}
        style={[styles.web, offline && styles.hidden]}
        applicationNameForUserAgent={`PointTakenApp/${Platform.OS}`}
        injectedJavaScriptBeforeContentLoaded={BEFORE_LOAD}
        onMessage={onMessage}
        onLoadStart={() => { ready.current = false; }}
        onError={() => setOffline(true)}
        onNavigationStateChange={(s) => { canGoBack.current = s.canGoBack; }}
        // Links to other sites open in the browser; the app stays on (app.)pointtakenfpl.com.
        onShouldStartLoadWithRequest={(req) => {
          if (!/^https?:/.test(req.url)) return true;
          if (OWN_HOSTS.has(new URL(req.url).host)) return true;
          WebBrowser.openBrowserAsync(req.url).catch(() => {});
          return false;
        }}
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        sharedCookiesEnabled
        decelerationRate="normal"
        startInLoadingState
        renderLoading={() => <ActivityIndicator style={styles.loading} color={ACCENT} />}
        onContentProcessDidTerminate={() => web.current?.reload()}
        onRenderProcessGone={() => web.current?.reload()}
      />
      <SafeAreaView edges={['bottom']} style={styles.bar}>
        <View style={styles.tabs} accessibilityRole="tablist">
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <Pressable key={t.key} onPress={() => goTab(t)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                <SymbolView name={{ ios: t.ios, android: t.android }} size={22} tintColor={on ? ACCENT : MUTED} />
                <Text numberOfLines={1} style={[styles.label, { color: on ? ACCENT : MUTED }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
  hidden: { display: 'none' },
  loading: { position: 'absolute', top: '45%', alignSelf: 'center' },
  bar: { backgroundColor: '#111a33', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#26304f' },
  tabs: { flexDirection: 'row', height: 56 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  offline: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  offTitle: { color: INK, fontSize: 20, fontWeight: '700' },
  offBody: { color: MUTED, fontSize: 15, textAlign: 'center' },
  retry: { marginTop: 8, backgroundColor: ACCENT, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 12 },
  retryText: { color: '#06132a', fontWeight: '700' },
});
