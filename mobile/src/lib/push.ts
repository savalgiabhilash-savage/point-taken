import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { asUser } from '@/lib/supabase';

// Native push. The phone's Expo push token is saved as a push_subscriptions row (endpoint "expo:<token>",
// migration 0029) for the signed-in user; the worker (worker/fpl_worker/notify.py) sends deadline reminders,
// plan changes and injury alerts to it through Expo's push service, with a `url` to open.

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Ask for permission if needed (ask = false: only if already granted) and save this phone for the user. */
export async function registerPush(accessToken: string, userId: string, ask: boolean): Promise<'on' | 'denied' | 'unavailable'> {
  if (!Device.isDevice) return 'unavailable'; // simulators have no push token
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Alerts', importance: Notifications.AndroidImportance.HIGH });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return 'unavailable';
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { error } = await asUser(accessToken)
      .from('push_subscriptions')
      .upsert({ user_id: userId, endpoint: `expo:${token}`, p256dh: '', auth: '' }, { onConflict: 'endpoint', ignoreDuplicates: true });
    return error ? 'unavailable' : 'on';
  } catch {
    return 'unavailable';
  }
}
