import { api, TOKEN_KEY } from "./api";

// Device push for Provider, copied from apps/customer/lib/push.ts. It uses the same public VAPID key
// (NEXT_PUBLIC_VAPID_PUBLIC_KEY, set in .env.production as in the customer app) and registers the
// subscription with the same POST /v1/push/subscribe endpoint.

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) output[i] = rawData.charCodeAt(i);
  return output;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined" && !!VAPID_PUBLIC_KEY;
}

/** Subscribes this browser to push and registers it with the API. Returns whether it ended up subscribed. */
export async function subscribeToPush(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    if (!localStorage.getItem(TOKEN_KEY)) return false;
    await navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY as string) as BufferSource });
    }
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
    await api.subscribePush({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
    return true;
  } catch {
    return false;
  }
}
