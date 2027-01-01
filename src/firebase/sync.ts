import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  DEFAULT_SETTINGS,
  detectLocalTimeZone,
  type AppSettings,
  type DailyReflection,
  type TaskItem,
  type VaultItem,
} from '../db/database';
import { isValidPublicHttpsWebhookUrl } from '../utils/whatsapp';

function stripUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return value;
}

function parseTimeMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function sanitizeSettingsForCloud(settings: AppSettings): Record<string, unknown> {
  const trimmedWebhook = (settings.whatsappWebhookUrl ?? '').trim();
  // Omit incomplete/invalid webhook drafts so live typing never fails Firestore rules and aborts sync.
  const safeWebhook =
    !trimmedWebhook || isValidPublicHttpsWebhookUrl(trimmedWebhook) ? trimmedWebhook : '';

  const copy: Record<string, unknown> = {
    key: 'app-settings',
    theme: settings.theme,
    notificationsEnabled: settings.notificationsEnabled,
    soundEnabled: settings.soundEnabled,
    defaultReminderLeadMinutes: settings.defaultReminderLeadMinutes,
    autoRolloverDaily: settings.autoRolloverDaily,
    voiceMode: settings.voiceMode,
    voiceLanguage: settings.voiceLanguage,
    geminiModel: settings.geminiModel,
    cloudSyncEnabled: settings.cloudSyncEnabled,
    pushEnabled: settings.pushEnabled,
    whatsappEnabled: settings.whatsappEnabled,
    whatsappProvider: settings.whatsappProvider === 'webhook' ? 'webhook' : 'callmebot',
    whatsappPhone: (settings.whatsappPhone ?? '').trim().slice(0, 64),
    whatsappApiKey: (settings.whatsappApiKey ?? '').trim().slice(0, 256),
    whatsappWebhookUrl: safeWebhook,
    timeZone: (settings.timeZone || detectLocalTimeZone()).slice(0, 64),
    updatedAt: settings.updatedAt ?? new Date().toISOString(),
  };
  // Never sync client-only geminiApiKey to Firestore.
  return stripUndefinedDeep(copy) as Record<string, unknown>;
}

let applyingRemoteCount = 0;

export function getIsApplyingRemote(): boolean {
  return applyingRemoteCount > 0;
}

async function withApplyingRemote<T>(fn: () => Promise<T>): Promise<T> {
  applyingRemoteCount += 1;
  try {
    return await fn();
  } finally {
    applyingRemoteCount = Math.max(0, applyingRemoteCount - 1);
  }
}

async function commitBatchedWrites(
  firestore: Firestore,
  ops: Array<{ path: [string, ...string[]]; data: Record<string, unknown> }>,
) {
  const chunkSize = 400;
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(firestore);
    for (const op of ops.slice(i, i + chunkSize)) {
      batch.set(doc(firestore, op.path[0], ...op.path.slice(1)), op.data);
    }
    await batch.commit();
  }
}

/**
 * Bidirectional Last-Write-Wins (LWW) sync between local Dexie and Firestore.
 * Re-checks local timestamps inside the write transaction to prevent stale overwrites.
 */
export async function performFullSync(firestore: Firestore, uid: string): Promise<void> {
  const [
    localTasks,
    localVault,
    localReflections,
    localSettings,
    remoteTasksSnap,
    remoteVaultSnap,
    remoteReflSnap,
    remoteSettingsSnap,
  ] = await Promise.all([
    db.tasks.toArray(),
    db.vaultItems.toArray(),
    db.dailyReflections.toArray(),
    db.settings.get('app-settings'),
    getDocs(collection(firestore, 'users', uid, 'tasks')),
    getDocs(collection(firestore, 'users', uid, 'vaultItems')),
    getDocs(collection(firestore, 'users', uid, 'dailyReflections')),
    getDoc(doc(firestore, 'users', uid, 'meta', 'settings')),
  ]);

  const toPush: Array<{ path: [string, ...string[]]; data: Record<string, unknown> }> = [];
  const tasksToSaveLocal: TaskItem[] = [];
  const vaultToSaveLocal: VaultItem[] = [];
  const reflToSaveLocal: DailyReflection[] = [];

  // --- Merge Tasks ---
  const remoteTaskMap = new Map<string, TaskItem>();
  remoteTasksSnap.forEach((d) => remoteTaskMap.set(d.id, d.data() as TaskItem));
  const localTaskMap = new Map(localTasks.map((t) => [t.id, t]));
  for (const id of new Set([...localTaskMap.keys(), ...remoteTaskMap.keys()])) {
    const local = localTaskMap.get(id);
    const remote = remoteTaskMap.get(id);
    if (local && !remote) {
      toPush.push({
        path: ['users', uid, 'tasks', id],
        data: stripUndefinedDeep(local) as Record<string, unknown>,
      });
    } else if (!local && remote) {
      tasksToSaveLocal.push(remote);
    } else if (local && remote) {
      const lMs = parseTimeMs(local.updatedAt);
      const rMs = parseTimeMs(remote.updatedAt);
      if (lMs > rMs) {
        toPush.push({
          path: ['users', uid, 'tasks', id],
          data: stripUndefinedDeep(local) as Record<string, unknown>,
        });
      } else if (rMs > lMs) {
        tasksToSaveLocal.push(remote);
      }
    }
  }

  // --- Merge Vault Items ---
  const remoteVaultMap = new Map<string, VaultItem>();
  remoteVaultSnap.forEach((d) => remoteVaultMap.set(d.id, d.data() as VaultItem));
  const localVaultMap = new Map(localVault.map((v) => [v.id, v]));
  for (const id of new Set([...localVaultMap.keys(), ...remoteVaultMap.keys()])) {
    const local = localVaultMap.get(id);
    const remote = remoteVaultMap.get(id);
    if (local && !remote) {
      toPush.push({
        path: ['users', uid, 'vaultItems', id],
        data: stripUndefinedDeep(local) as Record<string, unknown>,
      });
    } else if (!local && remote) {
      vaultToSaveLocal.push(remote);
    } else if (local && remote) {
      const lMs = parseTimeMs(local.updatedAt);
      const rMs = parseTimeMs(remote.updatedAt);
      if (lMs > rMs) {
        toPush.push({
          path: ['users', uid, 'vaultItems', id],
          data: stripUndefinedDeep(local) as Record<string, unknown>,
        });
      } else if (rMs > lMs) {
        vaultToSaveLocal.push(remote);
      }
    }
  }

  // --- Merge Daily Reflections ---
  const remoteReflMap = new Map<string, DailyReflection>();
  remoteReflSnap.forEach((d) => remoteReflMap.set(d.id, d.data() as DailyReflection));
  const localReflMap = new Map(localReflections.map((r) => [r.dateKey, r]));
  for (const dateKey of new Set([...localReflMap.keys(), ...remoteReflMap.keys()])) {
    const local = localReflMap.get(dateKey);
    const remote = remoteReflMap.get(dateKey);
    if (local && !remote) {
      toPush.push({
        path: ['users', uid, 'dailyReflections', dateKey],
        data: stripUndefinedDeep(local) as Record<string, unknown>,
      });
    } else if (!local && remote) {
      reflToSaveLocal.push(remote);
    } else if (local && remote) {
      const lMs = parseTimeMs(local.updatedAt);
      const rMs = parseTimeMs(remote.updatedAt);
      if (lMs > rMs) {
        toPush.push({
          path: ['users', uid, 'dailyReflections', dateKey],
          data: stripUndefinedDeep(local) as Record<string, unknown>,
        });
      } else if (rMs > lMs) {
        reflToSaveLocal.push(remote);
      }
    }
  }

  // --- Apply remote winners locally (re-checking current local timestamps to avoid stale overwrites) ---
  if (tasksToSaveLocal.length > 0 || vaultToSaveLocal.length > 0 || reflToSaveLocal.length > 0) {
    await withApplyingRemote(() =>
      db.transaction('rw', db.tasks, db.vaultItems, db.dailyReflections, async () => {
        for (const remote of tasksToSaveLocal) {
          const cur = await db.tasks.get(remote.id);
          if (!cur || parseTimeMs(remote.updatedAt) > parseTimeMs(cur.updatedAt)) {
            await db.tasks.put(remote);
          }
        }
        for (const remote of vaultToSaveLocal) {
          const cur = await db.vaultItems.get(remote.id);
          if (!cur || parseTimeMs(remote.updatedAt) > parseTimeMs(cur.updatedAt)) {
            await db.vaultItems.put(remote);
          }
        }
        for (const remote of reflToSaveLocal) {
          const cur = await db.dailyReflections.get(remote.dateKey);
          if (!cur || parseTimeMs(remote.updatedAt) > parseTimeMs(cur.updatedAt)) {
            await db.dailyReflections.put(remote);
          }
        }
      }),
    );
  }

  // Push task/vault/reflection changes BEFORE settings so an invalid settings draft can't block them.
  if (toPush.length > 0) {
    await commitBatchedWrites(firestore, toPush);
  }

  // --- Sync Settings (only write when missing remotely or strictly newer locally) ---
  const mergedLocalSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(localSettings ?? {}),
    timeZone: localSettings?.timeZone || detectLocalTimeZone(),
    key: 'app-settings',
  };

  if (remoteSettingsSnap.exists()) {
    const remoteData = remoteSettingsSnap.data() as Partial<AppSettings>;
    const lMs = parseTimeMs(mergedLocalSettings.updatedAt);
    const rMs = parseTimeMs(remoteData.updatedAt);
    if (rMs > lMs) {
      await withApplyingRemote(() =>
        db.settings.put({
          ...mergedLocalSettings,
          ...remoteData,
          geminiApiKey: mergedLocalSettings.geminiApiKey,
          key: 'app-settings',
        }),
      );
    } else if (lMs > rMs) {
      await setDoc(
        doc(firestore, 'users', uid, 'meta', 'settings'),
        sanitizeSettingsForCloud(mergedLocalSettings),
      );
    }
  } else {
    await setDoc(
      doc(firestore, 'users', uid, 'meta', 'settings'),
      sanitizeSettingsForCloud(mergedLocalSettings),
    );
  }
}

export function subscribeRemoteChanges(
  firestore: Firestore,
  uid: string,
  onSynced?: () => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const handleErr = (err: unknown) => {
    onError?.(err instanceof Error ? err : new Error('Realtime sync error'));
  };

  const unsubTasks = onSnapshot(
    collection(firestore, 'users', uid, 'tasks'),
    async (snap) => {
      const changed: TaskItem[] = [];
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
          continue;
        }
        const remote = change.doc.data() as TaskItem;
        const local = await db.tasks.get(remote.id);
        if (!local || parseTimeMs(remote.updatedAt) > parseTimeMs(local.updatedAt)) {
          changed.push(remote);
        }
      }
      if (changed.length > 0 || removedIds.length > 0) {
        await withApplyingRemote(() =>
          db.transaction('rw', db.tasks, async () => {
            if (changed.length > 0) await db.tasks.bulkPut(changed);
            if (removedIds.length > 0) await db.tasks.bulkDelete(removedIds);
          }),
        );
      }
      onSynced?.();
    },
    handleErr,
  );

  const unsubVault = onSnapshot(
    collection(firestore, 'users', uid, 'vaultItems'),
    async (snap) => {
      const changed: VaultItem[] = [];
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
          continue;
        }
        const remote = change.doc.data() as VaultItem;
        const local = await db.vaultItems.get(remote.id);
        if (!local || parseTimeMs(remote.updatedAt) > parseTimeMs(local.updatedAt)) {
          changed.push(remote);
        }
      }
      if (changed.length > 0 || removedIds.length > 0) {
        await withApplyingRemote(() =>
          db.transaction('rw', db.vaultItems, async () => {
            if (changed.length > 0) await db.vaultItems.bulkPut(changed);
            if (removedIds.length > 0) await db.vaultItems.bulkDelete(removedIds);
          }),
        );
      }
      onSynced?.();
    },
    handleErr,
  );

  const unsubRefl = onSnapshot(
    collection(firestore, 'users', uid, 'dailyReflections'),
    async (snap) => {
      const changed: DailyReflection[] = [];
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
          continue;
        }
        const remote = change.doc.data() as DailyReflection;
        const local = await db.dailyReflections.get(remote.dateKey);
        if (!local || parseTimeMs(remote.updatedAt) > parseTimeMs(local.updatedAt)) {
          changed.push(remote);
        }
      }
      if (changed.length > 0 || removedIds.length > 0) {
        await withApplyingRemote(() =>
          db.transaction('rw', db.dailyReflections, async () => {
            if (changed.length > 0) await db.dailyReflections.bulkPut(changed);
            if (removedIds.length > 0) await db.dailyReflections.bulkDelete(removedIds);
          }),
        );
      }
      onSynced?.();
    },
    handleErr,
  );

  const unsubSettings = onSnapshot(
    doc(firestore, 'users', uid, 'meta', 'settings'),
    async (snap) => {
      if (!snap.exists()) return;
      const remoteData = snap.data() as Partial<AppSettings>;
      const local = (await db.settings.get('app-settings')) ?? DEFAULT_SETTINGS;
      if (parseTimeMs(remoteData.updatedAt) > parseTimeMs(local.updatedAt)) {
        await withApplyingRemote(() =>
          db.settings.put({
            ...DEFAULT_SETTINGS,
            ...local,
            ...remoteData,
            geminiApiKey: local.geminiApiKey,
            key: 'app-settings',
          }),
        );
      }
      onSynced?.();
    },
    handleErr,
  );

  return () => {
    unsubTasks();
    unsubVault();
    unsubRefl();
    unsubSettings();
  };
}
