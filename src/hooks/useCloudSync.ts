import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { db, DEFAULT_SETTINGS } from '../db/database';
import { isFirebaseConfigured } from '../firebase/config';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

const LAST_UID_KEY = 'trackflow-last-uid';

async function clearUserScopedLocalData() {
  await db.transaction('rw', db.tasks, db.vaultItems, db.dailyReflections, db.settings, async () => {
    await db.tasks.clear();
    await db.vaultItems.clear();
    await db.dailyReflections.clear();
    const existing = await db.settings.get('app-settings');
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      theme: existing?.theme ?? DEFAULT_SETTINGS.theme,
      voiceLanguage: existing?.voiceLanguage ?? DEFAULT_SETTINGS.voiceLanguage,
      geminiApiKey: undefined,
      whatsappApiKey: undefined,
      whatsappPhone: undefined,
      whatsappWebhookUrl: undefined,
      whatsappEnabled: false,
      pushEnabled: false,
      key: 'app-settings',
    });
  });
}

export function useCloudSync(dataFingerprint: string) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(isFirebaseConfigured);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncInFlightRef = useRef(false);
  const pendingSyncRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const initialSyncedUidRef = useRef<string | null>(null);
  const isApplyingRemoteFnRef = useRef<(() => boolean) | null>(null);

  const runSync = useCallback(async (targetUser: User | null) => {
    if (!targetUser || !isFirebaseConfigured) return;
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    if (syncInFlightRef.current) {
      pendingSyncRef.current = true;
      return;
    }

    syncInFlightRef.current = true;
    pendingSyncRef.current = false;
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const [{ getFirebaseDb }, { performFullSync }] = await Promise.all([
        import('../firebase/config'),
        import('../firebase/sync'),
      ]);
      const firestore = await getFirebaseDb();
      if (!firestore) return;

      // Guard against merging Account A's leftover local data into Account B
      try {
        const lastUid = localStorage.getItem(LAST_UID_KEY);
        if (lastUid && lastUid !== targetUser.uid) {
          await clearUserScopedLocalData();
        }
        localStorage.setItem(LAST_UID_KEY, targetUser.uid);
      } catch {
        // ignore storage restrictions
      }

      await performFullSync(firestore, targetUser.uid);
      setLastSyncedAt(new Date());
      setSyncStatus('synced');
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err instanceof Error ? err.message : 'Cloud sync failed');
    } finally {
      syncInFlightRef.current = false;
      if (pendingSyncRef.current) {
        pendingSyncRef.current = false;
        void runSync(targetUser);
      }
    }
  }, []);

  // Listen to Firebase Auth state (dynamically imports Firebase only when configured)
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthLoading(false);
      return;
    }

    let cancelled = false;
    let unsubAuth: (() => void) | null = null;
    let redirectDone = false;
    let authEventReceived = false;

    const finishLoading = () => {
      if (!cancelled && redirectDone && authEventReceived) {
        setAuthLoading(false);
      }
    };

    void (async () => {
      try {
        const [{ getFirebaseAuth }, { getRedirectResult, onAuthStateChanged }] = await Promise.all([
          import('../firebase/config'),
          import('firebase/auth'),
        ]);
        const auth = await getFirebaseAuth();
        if (!auth || cancelled) {
          setAuthLoading(false);
          return;
        }

        unsubAuth = onAuthStateChanged(auth, (nextUser) => {
          if (cancelled) return;
          authEventReceived = true;
          setUser(nextUser);
          if (!nextUser) {
            initialSyncedUidRef.current = null;
            setSyncStatus('idle');
            setSyncError(null);
          }
          finishLoading();
        });

        try {
          await getRedirectResult(auth);
        } catch (err) {
          if (!cancelled) {
            setSyncError(err instanceof Error ? err.message : 'Sign-in redirect failed');
          }
        } finally {
          redirectDone = true;
          finishLoading();
        }
      } catch {
        if (!cancelled) setAuthLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      unsubAuth?.();
    };
  }, []);

  // Start initial sync + real-time Firestore listeners once signed in
  useEffect(() => {
    if (!user || !isFirebaseConfigured) return;

    let cancelled = false;
    let unsubRemote: (() => void) | null = null;

    if (initialSyncedUidRef.current !== user.uid) {
      initialSyncedUidRef.current = user.uid;
      void runSync(user);
    }

    void (async () => {
      const [{ getFirebaseDb }, syncMod] = await Promise.all([
        import('../firebase/config'),
        import('../firebase/sync'),
      ]);
      isApplyingRemoteFnRef.current = syncMod.getIsApplyingRemote;
      const firestore = await getFirebaseDb();
      if (!firestore || cancelled) return;

      unsubRemote = syncMod.subscribeRemoteChanges(
        firestore,
        user.uid,
        () => {
          setLastSyncedAt(new Date());
          setSyncStatus((prev) => (prev === 'syncing' ? prev : 'synced'));
        },
        (err) => {
          setSyncStatus('error');
          setSyncError(err.message);
        },
      );
    })();

    const onOnline = () => void runSync(user);
    const onOffline = () => setSyncStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      cancelled = true;
      unsubRemote?.();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user, runSync]);

  // Debounced auto-push whenever local Dexie data changes (ignores remote echo writes)
  useEffect(() => {
    if (!user || !isFirebaseConfigured || initialSyncedUidRef.current !== user.uid) return;
    if (isApplyingRemoteFnRef.current?.()) return;

    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      if (isApplyingRemoteFnRef.current?.()) return;
      void runSync(user);
    }, 1500);

    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    };
  }, [dataFingerprint, user, runSync]);

  const signIn = async () => {
    setSyncError(null);
    try {
      const { signInWithGoogle } = await import('../firebase/config');
      await signInWithGoogle();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  const signOut = async () => {
    if (user) {
      try {
        const { unregisterPushDevice } = await import('../firebase/messaging');
        await unregisterPushDevice(user.uid);
      } catch {
        // continue sign-out
      }
    }
    try {
      const { signOutUser } = await import('../firebase/config');
      await signOutUser();
    } finally {
      try {
        localStorage.removeItem(LAST_UID_KEY);
      } catch {
        // ignore
      }
      await clearUserScopedLocalData();
    }
  };

  return {
    isConfigured: isFirebaseConfigured,
    user,
    authLoading,
    syncStatus,
    lastSyncedAt,
    syncError,
    signIn,
    signOut,
    syncNow: () => runSync(user),
  };
}
