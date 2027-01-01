import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import * as logger from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

const db = getFirestore();
const messaging = getMessaging();

const MAX_PER_USER_PER_RUN = 10;
const FETCH_TIMEOUT_MS = 5_000;
const CONCURRENCY = 10;

interface CloudSettings {
  pushEnabled?: boolean;
  whatsappEnabled?: boolean;
  whatsappProvider?: 'callmebot' | 'webhook';
  whatsappPhone?: string;
  whatsappApiKey?: string;
  whatsappWebhookUrl?: string;
  timeZone?: string;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  // Unwrap IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }

  const family = net.isIP(clean);
  if (family === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // unspecified, RFC1918, loopback
    if (a === 169 && b === 254) return true; // link-local / GCP metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (family === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

async function validatePublicHttpsWebhook(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook URL must not contain credentials.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Webhook URL must use standard HTTPS port 443.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    net.isIP(host) !== 0
  ) {
    throw new Error('Webhook hostname is not permitted.');
  }

  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error('Webhook hostname could not be resolved.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Webhook resolves to a private or reserved IP address.');
    }
  }
  return parsed;
}

function formatDateInTimeZone(iso: unknown, timeZone?: string): string | null {
  if (typeof iso !== 'string' || !iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timeZone || 'UTC',
    });
  } catch {
    return d.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    });
  }
}

async function sendWhatsApp(settings: CloudSettings, text: string): Promise<void> {
  if (!settings.whatsappEnabled) return;
  const provider = settings.whatsappProvider ?? 'callmebot';
  const safeText = text.slice(0, 500);

  if (provider === 'callmebot') {
    const phone = (settings.whatsappPhone ?? '').replace(/[^\d+]/g, '');
    const apiKey = (settings.whatsappApiKey ?? '').trim();
    if (!phone || !apiKey) return;
    const url = new URL('https://api.callmebot.com/whatsapp.php');
    url.searchParams.set('phone', phone);
    url.searchParams.set('text', safeText);
    url.searchParams.set('apikey', apiKey);
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    await res.body?.cancel();
    return;
  }

  const webhookRaw = (settings.whatsappWebhookUrl ?? '').trim();
  if (!webhookRaw) return;
  const webhookUrl = await validatePublicHttpsWebhook(webhookRaw);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.whatsappApiKey?.trim()) {
    headers['Authorization'] = `Bearer ${settings.whatsappApiKey.trim()}`;
  }
  const res = await fetch(webhookUrl.toString(), {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      phone: (settings.whatsappPhone ?? '').slice(0, 24),
      message: safeText,
      source: 'trackflow-cloud',
      timestamp: new Date().toISOString(),
    }),
  });
  await res.body?.cancel();
}

async function sendPushToUser(uid: string, title: string, body: string): Promise<void> {
  const devicesSnap = await db.collection('users').doc(uid).collection('devices').get();
  if (devicesSnap.empty) return;

  const validDevices = devicesSnap.docs
    .map((d) => ({ ref: d.ref, token: String(d.data().token ?? '').trim() }))
    .filter((d) => d.token.length > 0);
  if (validDevices.length === 0) return;

  const safeTitle = title.slice(0, 120);
  const safeBody = body.slice(0, 300);

  for (let i = 0; i < validDevices.length; i += 500) {
    const chunk = validDevices.slice(i, i + 500);
    const res = await messaging.sendEachForMulticast({
      tokens: chunk.map((d) => d.token),
      notification: { title: safeTitle, body: safeBody },
      webpush: {
        notification: {
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
        },
        fcmOptions: { link: '/' },
      },
    });

    const staleDeletes: Promise<unknown>[] = [];
    res.responses.forEach((r, idx) => {
      const code = r.error?.code;
      if (
        code === 'messaging/invalid-registration-token' ||
        code === 'messaging/registration-token-not-registered'
      ) {
        staleDeletes.push(chunk[idx].ref.delete());
      }
    });
    if (staleDeletes.length > 0) await Promise.allSettled(staleDeletes);
  }
}

async function claimReminder(
  docRef: FirebaseFirestore.DocumentReference,
  isVault: boolean,
  nowIso: string,
): Promise<FirebaseFirestore.DocumentData | null> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) return null;
    const data = snap.data() ?? {};
    if (data.reminderFired === true) return null;
    tx.update(docRef, { reminderFired: true, updatedAt: nowIso });
    if (data.deleted === true) return null;
    if (isVault ? data.status === 'done' : data.completed === true) return null;
    return data;
  });
}

async function runWithConcurrency<T>(items: T[], worker: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.allSettled(items.slice(i, i + CONCURRENCY).map(worker));
  }
}

/**
 * Runs every minute to deliver due reminders via FCM Push and WhatsApp
 * with atomic claim transactions, SSRF protection, and per-user rate caps.
 */
export const dispatchDueReminders = onSchedule(
  {
    schedule: 'every 1 minutes',
    timeoutSeconds: 55,
    maxInstances: 1,
  },
  async () => {
    const nowIso = new Date().toISOString();

    const [dueTasksSnap, dueVaultSnap] = await Promise.all([
      db
        .collectionGroup('tasks')
        .where('reminderFired', '==', false)
        .where('reminderAt', '<=', nowIso)
        .limit(100)
        .get(),
      db
        .collectionGroup('vaultItems')
        .where('reminderFired', '==', false)
        .where('reminderAt', '<=', nowIso)
        .limit(100)
        .get(),
    ]);

    const settingsCache = new Map<string, CloudSettings>();
    const userCounts = new Map<string, number>();

    const getSettings = async (uid: string): Promise<CloudSettings> => {
      const cached = settingsCache.get(uid);
      if (cached) return cached;
      const snap = await db.collection('users').doc(uid).collection('meta').doc('settings').get();
      const data = (snap.exists ? snap.data() : {}) as CloudSettings;
      settingsCache.set(uid, data);
      return data;
    };

    const jobs: Array<{ ref: FirebaseFirestore.DocumentReference; isVault: boolean; uid: string }> = [];

    for (const snap of dueTasksSnap.docs) {
      const uid = snap.ref.parent.parent?.id;
      if (!uid) continue;
      const count = userCounts.get(uid) ?? 0;
      if (count >= MAX_PER_USER_PER_RUN) continue;
      userCounts.set(uid, count + 1);
      jobs.push({ ref: snap.ref, isVault: false, uid });
    }

    for (const snap of dueVaultSnap.docs) {
      const uid = snap.ref.parent.parent?.id;
      if (!uid) continue;
      const count = userCounts.get(uid) ?? 0;
      if (count >= MAX_PER_USER_PER_RUN) continue;
      userCounts.set(uid, count + 1);
      jobs.push({ ref: snap.ref, isVault: true, uid });
    }

    await runWithConcurrency(jobs, async (job) => {
      try {
        const data = await claimReminder(job.ref, job.isVault, nowIso);
        if (!data) return;

        const settings = await getSettings(job.uid);
        const rawTitle = String(data.title ?? (job.isVault ? 'Saved link reminder' : 'Task reminder')).slice(0, 100);
        const title = job.isVault ? `TrackFlow Event: ${rawTitle}` : `TrackFlow: ${rawTitle}`;
        const formatted = formatDateInTimeZone(
          job.isVault ? data.eventDate : data.dueDate,
          settings.timeZone,
        );
        const body = formatted
          ? `${job.isVault ? 'Event on' : 'Due at'} ${formatted}`
          : job.isVault
            ? String(data.url ?? 'Open TrackFlow Vault').slice(0, 200)
            : `${String(data.horizon ?? 'Task')} reminder`;

        await Promise.allSettled([
          settings.pushEnabled ? sendPushToUser(job.uid, title, body) : Promise.resolve(),
          sendWhatsApp(settings, `${title}\n${body}`),
        ]);
      } catch (err) {
        logger.error('Failed to dispatch reminder', { path: job.ref.path, err });
      }
    });
  },
);
