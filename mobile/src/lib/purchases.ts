import { Linking, Platform } from 'react-native';
import Purchases, { PRODUCT_CATEGORY, PURCHASES_ERROR_CODE } from 'react-native-purchases';

// In-app purchases (App Store / Google Play) through RevenueCat. The user is logged in to RevenueCat with their
// Supabase user id, so RevenueCat's webhook (web/app/api/billing/revenuecat) credits the right account. Product
// ids must match web/lib/pricing.ts STORE_PRODUCTS and the products created in each store.
export type Product = 'pro' | 'topup' | 'season';
const STORE_ID: Record<Product, string> = { pro: 'pt_pro_monthly', topup: 'pt_topup_300', season: 'pt_season_pass' };

const KEY = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
let configured = false;

export function setupPurchases() {
  if (configured || !KEY) return;
  Purchases.configure({ apiKey: KEY });
  configured = true;
}

export async function purchasesLogIn(userId: string) {
  if (configured) await Purchases.logIn(userId).catch(() => {});
}

export async function purchasesLogOut() {
  if (configured) await Purchases.logOut().catch(() => {});
}

export type BuyResult = 'ok' | 'cancelled' | string; // string = an error message

export async function buy(product: Product): Promise<BuyResult> {
  if (!configured) return "Purchases aren't set up in this build yet.";
  try {
    const category = product === 'pro' ? PRODUCT_CATEGORY.SUBSCRIPTION : PRODUCT_CATEGORY.NON_SUBSCRIPTION;
    const [item] = await Purchases.getProducts([STORE_ID[product]], category);
    if (!item) return "That product isn't available in the store yet.";
    await Purchases.purchaseStoreProduct(item);
    return 'ok';
  } catch (e) {
    const err = e as { code?: string; userCancelled?: boolean | null; message?: string };
    if (err.userCancelled || err.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
    return err.message ?? "The purchase didn't go through.";
  }
}

export async function restore(): Promise<string> {
  if (!configured) return "Purchases aren't set up in this build yet.";
  try {
    await Purchases.restorePurchases();
    return 'Purchases restored. Your plan updates in a few seconds.';
  } catch (e) {
    return (e as { message?: string }).message ?? "Couldn't restore purchases.";
  }
}

/** Open the store's own subscription settings (cancel, change). */
export async function manageSubscription() {
  if (Platform.OS === 'ios') {
    await Purchases.showManageSubscriptions().catch(() => Linking.openURL('https://apps.apple.com/account/subscriptions'));
  } else {
    await Linking.openURL(`https://play.google.com/store/account/subscriptions?sku=${STORE_ID.pro}&package=com.pointtakenfpl.app`);
  }
}
