import { getFirebaseDb, getFirebaseMessaging, VAPID_KEY } from './config';

const LAST_DEVICE_ID_KEY = 'trackflow-last-device-id';

async function deriveDeviceId(token: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(token);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  // Simple deterministic fallback hash
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `dev-${(hash >>> 0).toString(16)}`;
}

export async function registerPushNotifications(uid: string): Promise<string> {
  if (typeof Notification === 'undefined') {
    throw new Error('Notifications are not supported in this browser.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was denied.');
  }
  if (!VAPID_KEY) {
    throw new Error('Missing VITE_FIREBASE_VAPID_KEY in .env.local for FCM push.');
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) {
    throw new Error('Firebase Messaging is not supported on this device/browser.');
  }

  const { getToken } = await import('firebase/messaging');
  const { doc, setDoc } = await import('firebase/firestore');

  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  });

  if (!token) {
    throw new Error('Could not obtain a push notification token.');
  }

  const firestore = await getFirebaseDb();
  if (!firestore) throw new Error('Firestore is not initialized.');

  const deviceId = await deriveDeviceId(token);
  try {
    localStorage.setItem(LAST_DEVICE_ID_KEY, deviceId);
  } catch {
    // ignore storage errors
  }

  await setDoc(doc(firestore, 'users', uid, 'devices', deviceId), {
    token,
    platform: /android/i.test(navigator.userAgent)
      ? 'android'
      : /iphone|ipad|ipod/i.test(navigator.userAgent)
        ? 'ios'
        : 'desktop',
    userAgent: navigator.userAgent.slice(0, 480),
    updatedAt: new Date().toISOString(),
  });

  return token;
}

export async function unregisterPushDevice(uid: string): Promise<void> {
  const firestore = await getFirebaseDb();
  const messaging = await getFirebaseMessaging();

  let deviceId: string | null = null;
  try {
    deviceId = localStorage.getItem(LAST_DEVICE_ID_KEY);
    localStorage.removeItem(LAST_DEVICE_ID_KEY);
  } catch {
    // ignore
  }

  if (firestore && deviceId) {
    try {
      const { deleteDoc, doc } = await import('firebase/firestore');
      await deleteDoc(doc(firestore, 'users', uid, 'devices', deviceId));
    } catch {
      // ignore cleanup failures
    }
  }

  if (messaging) {
    try {
      const { deleteToken } = await import('firebase/messaging');
      await deleteToken(messaging);
    } catch {
      // ignore cleanup failures
    }
  }
}
