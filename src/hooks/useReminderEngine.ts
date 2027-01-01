import { useCallback, useEffect, useRef, useState } from 'react';
import { db, type AppSettings } from '../db/database';
import { sendWhatsAppAlert } from '../utils/whatsapp';

export interface ActiveReminder {
  id: string;
  source: 'task' | 'vault';
  title: string;
  subtitle: string;
  dueAt?: string;
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.38);
    });

    // Release AudioContext so browsers don't hit context limits after ~6 reminders.
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Audio playback can fail without prior user gesture
  }
}

function showBrowserNotification(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: `trackflow-${title}`,
    });
  } catch {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
          }),
        )
        .catch(() => {});
    }
  }
}

export function useReminderEngine(settings?: AppSettings, isCloudSignedIn = false) {
  const [activeReminders, setActiveReminders] = useState<ActiveReminder[]>([]);
  const checkingRef = useRef(false);

  const checkReminders = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;

    try {
      const nowIso = new Date().toISOString();

      const [dueTasks, dueVault] = await Promise.all([
        db.tasks
          .where('reminderAt')
          .belowOrEqual(nowIso)
          .filter((t) => Boolean(t.reminderAt) && !t.deleted && !t.completed && !t.reminderFired)
          .toArray(),
        db.vaultItems
          .where('reminderAt')
          .belowOrEqual(nowIso)
          .filter((v) => Boolean(v.reminderAt) && !v.deleted && v.status !== 'done' && !v.reminderFired)
          .toArray(),
      ]);

      if (dueTasks.length === 0 && dueVault.length === 0) return;

      const triggered: ActiveReminder[] = [];

      for (const task of dueTasks) {
        await db.tasks.update(task.id, { reminderFired: true, updatedAt: nowIso });
        const subtitle = task.dueDate
          ? `Due ${new Date(task.dueDate).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
          : `${task.horizon} task reminder`;
        triggered.push({
          id: task.id,
          source: 'task',
          title: task.title,
          subtitle,
          dueAt: task.dueDate,
        });
        if (settings?.notificationsEnabled) {
          showBrowserNotification(`Reminder: ${task.title}`, subtitle);
        }
        // Only send WhatsApp locally when NOT signed into Cloud Sync (Cloud Function handles cloud delivery).
        if (settings?.whatsappEnabled && !isCloudSignedIn) {
          void sendWhatsAppAlert(settings, `TrackFlow Reminder: ${task.title}\n${subtitle}`).catch(() => {});
        }
      }

      for (const item of dueVault) {
        await db.vaultItems.update(item.id, { reminderFired: true, updatedAt: nowIso });
        const subtitle = item.eventDate
          ? `Event ${new Date(item.eventDate).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
          : 'Saved link reminder';
        triggered.push({
          id: item.id,
          source: 'vault',
          title: item.title,
          subtitle,
          dueAt: item.eventDate,
        });
        if (settings?.notificationsEnabled) {
          showBrowserNotification(`Event Reminder: ${item.title}`, subtitle);
        }
        if (settings?.whatsappEnabled && !isCloudSignedIn) {
          void sendWhatsAppAlert(settings, `TrackFlow Event: ${item.title}\n${subtitle}`).catch(() => {});
        }
      }

      if (triggered.length > 0) {
        if (settings?.soundEnabled !== false) playGentleChime();
        setActiveReminders((prev) => {
          const existingIds = new Set(prev.map((r) => `${r.source}:${r.id}`));
          return [...prev, ...triggered.filter((t) => !existingIds.has(`${t.source}:${t.id}`))];
        });
      }
    } finally {
      checkingRef.current = false;
    }
  }, [
    isCloudSignedIn,
    settings?.notificationsEnabled,
    settings?.soundEnabled,
    settings?.whatsappEnabled,
    settings?.whatsappProvider,
    settings?.whatsappPhone,
    settings?.whatsappApiKey,
    settings?.whatsappWebhookUrl,
  ]);

  useEffect(() => {
    void checkReminders();
    const timer = window.setInterval(() => {
      void checkReminders();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [checkReminders]);

  const dismissReminder = useCallback((source: 'task' | 'vault', id: string) => {
    setActiveReminders((prev) => prev.filter((r) => !(r.source === source && r.id === id)));
  }, []);

  const markReminderDone = useCallback(
    async (reminder: ActiveReminder) => {
      const nowIso = new Date().toISOString();
      if (reminder.source === 'task') {
        await db.tasks.update(reminder.id, {
          completed: true,
          completedAt: nowIso,
          updatedAt: nowIso,
        });
      } else {
        await db.vaultItems.update(reminder.id, {
          status: 'done',
          updatedAt: nowIso,
        });
      }
      dismissReminder(reminder.source, reminder.id);
    },
    [dismissReminder],
  );

  const snoozeReminder = useCallback(
    async (reminder: ActiveReminder, minutes = 15) => {
      const nextAt = new Date(Date.now() + minutes * 60_000).toISOString();
      const nowIso = new Date().toISOString();
      if (reminder.source === 'task') {
        await db.tasks.update(reminder.id, {
          reminderAt: nextAt,
          reminderFired: false,
          updatedAt: nowIso,
        });
      } else {
        await db.vaultItems.update(reminder.id, {
          reminderAt: nextAt,
          reminderFired: false,
          updatedAt: nowIso,
        });
      }
      dismissReminder(reminder.source, reminder.id);
    },
    [dismissReminder],
  );

  return {
    activeReminders,
    dismissReminder,
    markReminderDone,
    snoozeReminder,
  };
}
