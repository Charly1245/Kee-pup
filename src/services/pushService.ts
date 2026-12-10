import { registerSW } from 'virtual:pwa-register';
import { auth } from '../firebase';

let swRegistered = false;

export function initPwaServiceWorker(): void {
  if (swRegistered || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swRegistered = true;
  registerSW({
    immediate: true,
  });
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface PushDeviceStatus {
  supported: boolean;
  permission: NotificationPermission;
  subscribedOnThisDevice: boolean;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getPushDeviceStatus(): Promise<PushDeviceStatus> {
  if (!isPushSupported()) {
    return {
      supported: false,
      permission: 'default',
      subscribedOnThisDevice: false,
    };
  }
  initPwaServiceWorker();
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (!reg) {
      return {
        supported: true,
        permission: Notification.permission,
        subscribedOnThisDevice: false,
      };
    }
    const existingSub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      permission: Notification.permission,
      subscribedOnThisDevice: Boolean(existingSub),
    };
  } catch {
    return {
      supported: true,
      permission: Notification.permission,
      subscribedOnThisDevice: false,
    };
  }
}

export async function enableOutOfAppPushNotifications(): Promise<{
  subscribed: boolean;
  subscribedDevicesCount: number;
}> {
  if (!isPushSupported()) {
    throw new Error('This browser does not support background Web Push notifications.');
  }
  initPwaServiceWorker();

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error(
      'Notification permission was not granted. Please allow notifications in your browser settings.',
    );
  }

  const reg = await navigator.serviceWorker.ready;
  const headers = await getAuthHeaders();

  const keyRes = await fetch('/api/notifications/vapid-public-key', { headers });
  const keyData = (await keyRes.json()) as { publicKey?: string; error?: string };
  if (!keyRes.ok || !keyData.publicKey) {
    throw new Error(keyData.error || 'Could not retrieve push configuration key from server.');
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
    });
  }

  const saveRes = await fetch('/api/notifications/subscribe', {
    method: 'POST',
    headers,
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  const saveData = (await saveRes.json()) as {
    ok?: boolean;
    subscribedDevicesCount?: number;
    error?: string;
  };
  if (!saveRes.ok) {
    throw new Error(saveData.error || 'Failed to register device for out-of-app notifications.');
  }

  return {
    subscribed: true,
    subscribedDevicesCount: saveData.subscribedDevicesCount || 1,
  };
}

export async function disableOutOfAppPushNotifications(): Promise<{
  subscribedDevicesCount: number;
}> {
  if (!isPushSupported()) {
    return { subscribedDevicesCount: 0 };
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  const endpoint = sub?.endpoint || '';
  if (sub) {
    await sub.unsubscribe();
  }
  const headers = await getAuthHeaders();
  const res = await fetch('/api/notifications/subscribe', {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ endpoint }),
  });
  const data = (await res.json()) as { subscribedDevicesCount?: number };
  return { subscribedDevicesCount: data.subscribedDevicesCount || 0 };
}

export async function sendTestOutOfAppPush(): Promise<{ ok: boolean; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/notifications/test', {
    method: 'POST',
    headers,
  });
  const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to send test out-of-app notification.');
  }
  return { ok: true, message: data.message || 'Test push notification sent.' };
}
