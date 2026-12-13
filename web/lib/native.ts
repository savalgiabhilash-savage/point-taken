// The iOS / Android apps (mobile/) show this website inside a WebView and add native tabs, sign-in, push and
// in-app purchases. The app marks its WebView with "PointTakenApp/<platform>" in the user agent and the
// `native-app` class on <html> (set before the page loads). Messages go to the app as JSON through
// window.ReactNativeWebView.postMessage; the app answers by calling window.__ptNative.receive(msg).
import type { Product } from "@/lib/pricing";

export type ToNative =
  | { type: "route"; path: string }
  | { type: "signed-in"; userId: string; accessToken: string }
  | { type: "signed-out" }
  | { type: "signin"; provider: "google" | "apple" }
  | { type: "buy"; product: Product }
  | { type: "manage-subscription" }
  | { type: "restore" }
  | { type: "push-enable" }
  | { type: "share"; url: string; text: string };

export type FromNative =
  | { type: "session"; access_token: string; refresh_token: string }
  | { type: "purchased"; product: Product }
  | { type: "purchase-failed"; message: string }
  | { type: "navigate"; path: string }
  | { type: "push-enabled" }
  | { type: "notice"; message: string; error?: boolean };

type Bridge = { postMessage: (s: string) => void };

/** Running inside the iOS / Android app? (Client only.) */
export function isNativeApp(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("PointTakenApp");
}

export function nativePlatform(): "ios" | "android" | null {
  if (!isNativeApp()) return null;
  return navigator.userAgent.includes("PointTakenApp/ios") ? "ios" : "android";
}

export function toNative(msg: ToNative): boolean {
  const b = (window as unknown as { ReactNativeWebView?: Bridge }).ReactNativeWebView;
  if (!b) return false;
  b.postMessage(JSON.stringify(msg));
  return true;
}

/** Messages from the app arrive as this window event (detail = FromNative). */
export const NATIVE_EVENT = "pt-native";
