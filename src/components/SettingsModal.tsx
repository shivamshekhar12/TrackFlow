import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Cloud,
  CloudOff,
  Database,
  Download,
  Eye,
  EyeOff,
  LogOut,
  MessageCircle,
  Mic,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { db, type AppSettings, type ThemePreference, type VoiceMode, type WhatsAppProvider } from '../db/database';
import { loadSampleData } from '../db/sampleData';
import { registerPushNotifications, unregisterPushDevice } from '../firebase/messaging';
import type { SyncStatus } from '../hooks/useCloudSync';
import { exportBackupJson, importBackupJson } from '../utils/backup';
import { sendWhatsAppAlert } from '../utils/whatsapp';

interface CloudSyncProps {
  isConfigured: boolean;
  user: User | null;
  authLoading: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: Date | null;
  syncError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

interface SettingsModalProps {
  settings: AppSettings;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  canInstall: boolean;
  isInstalled: boolean;
  onInstallApp: () => Promise<boolean>;
  cloudSync: CloudSyncProps;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  theme,
  onThemeChange,
  canInstall,
  isInstalled,
  onInstallApp,
  cloudSync,
  onClose,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const flashTimerRef = useRef<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showWhatsAppKey, setShowWhatsAppKey] = useState(false);
  const [testingWhatsApp, setTestingWhatsApp] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof Notification === 'undefined' ? 'default' : Notification.permission,
  );

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setStatusMsg(null);
      flashTimerRef.current = null;
    }, 3500);
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    try {
      await db.settings.put({
        ...settings,
        ...patch,
        key: 'app-settings',
        updatedAt: new Date().toISOString(),
      });
    } catch {
      flash('Could not save settings on this device.');
    }
  };

  const handleTogglePush = async (enabled: boolean) => {
    if (!enabled) {
      await updateSettings({ pushEnabled: false });
      if (cloudSync.user) await unregisterPushDevice(cloudSync.user.uid);
      flash('Phone push alerts turned off on this device.');
      return;
    }
    if (!cloudSync.isConfigured || !cloudSync.user) {
      flash('Sign in with Firebase Cloud Sync first to enable closed-app push.');
      return;
    }
    setPushBusy(true);
    try {
      await registerPushNotifications(cloudSync.user.uid);
      await updateSettings({ pushEnabled: true, notificationsEnabled: true });
      setNotifPermission('granted');
      flash('Phone push notifications enabled for this device!');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Could not enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestWhatsApp = async () => {
    setTestingWhatsApp(true);
    try {
      await sendWhatsAppAlert(
        settings,
        'TrackFlow test reminder: WhatsApp alerts are connected and working!',
      );
      flash('Test WhatsApp message sent! Check your WhatsApp.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to send WhatsApp test.');
    } finally {
      setTestingWhatsApp(false);
    }
  };

  const enableNotifications = async () => {
    if (typeof Notification === 'undefined') {
      flash('Browser notifications are not supported in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      await updateSettings({ notificationsEnabled: true });
      flash('Notifications enabled!');
    } else {
      await updateSettings({ notificationsEnabled: false });
      flash('Permission blocked in browser settings.');
    }
  };

  const sendTestNotification = () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      flash('Enable browser notifications first.');
      return;
    }
    new Notification('TrackFlow Test Reminder', {
      body: 'Reminders are working properly on this device!',
      icon: '/icons/icon-192.png',
    });
    flash('Test notification sent.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importBackupJson(file);
      flash(`Imported ${res.tasks} tasks & ${res.vaultItems} links.`);
    } catch {
      flash('Could not import file — invalid JSON backup.');
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadSample = async () => {
    try {
      const res = await loadSampleData();
      flash(`Added ${res.tasks} sample tasks & ${res.vaultItems} links.`);
    } catch {
      flash('Could not load demo data.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {statusMsg && (
            <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 px-3.5 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
              {statusMsg}
            </div>
          )}

          {/* Theme */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Appearance
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'system', label: 'System', icon: Monitor },
                  { value: 'light', label: 'Light', icon: Sun },
                  { value: 'dark', label: 'Dark', icon: Moon },
                ] as const
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onThemeChange(value)}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all ${
                    theme === value
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Notifications & Reminders */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Bell className="w-3.5 h-3.5" /> Reminders &amp; Alerts
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Browser / Phone Notifications
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Status: {notifPermission === 'granted' ? 'Allowed' : notifPermission === 'denied' ? 'Blocked' : 'Not enabled'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {notifPermission === 'granted' ? (
                    <button
                      type="button"
                      onClick={sendTestNotification}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                    >
                      Test
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={enableNotifications}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                    >
                      Enable
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Reminder Chime Sound
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Play a soft chime when an in-app reminder triggers
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.soundEnabled}
                  onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
                  className="w-4.5 h-4.5 accent-indigo-600"
                />
              </div>

              <div className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Default Reminder Lead Time
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pre-selected when adding a due time
                  </p>
                </div>
                <select
                  value={settings.defaultReminderLeadMinutes}
                  onChange={(e) =>
                    updateSettings({ defaultReminderLeadMinutes: Number(e.target.value) })
                  }
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <option value={0}>At due time</option>
                  <option value={15}>15 min before</option>
                  <option value={30}>30 min before</option>
                  <option value={60}>1 hour before</option>
                </select>
              </div>
            </div>
          </section>

          {/* Install on Android / Phone */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Smartphone className="w-3.5 h-3.5" /> Install App on Phone
            </h3>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
              {isInstalled ? (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  TrackFlow is already installed as an app on this device!
                </p>
              ) : canInstall ? (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await onInstallApp();
                    if (ok) flash('TrackFlow installed!');
                  }}
                  className="w-full py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                >
                  Install TrackFlow App
                </button>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Open this app in <strong>Chrome on Android</strong> (over HTTPS via Firebase Hosting), tap the{' '}
                  <strong>⋮ menu</strong> → <strong>Add to Home screen / Install app</strong>. It runs full-screen offline like a native app.
                </p>
              )}
            </div>
          </section>

          {/* Data Backup */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Database className="w-3.5 h-3.5" /> Data &amp; Backup (Local-First)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await exportBackupJson();
                    flash('Backup JSON downloaded (API keys excluded for safety).');
                  } catch {
                    flash('Could not export backup.');
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" /> Import JSON
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" /> Demo Data
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImport}
              className="hidden"
            />
          </section>

          {/* Voice Control */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Mic className="w-3.5 h-3.5" /> Voice Control
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      value: 'free',
                      title: 'Free Built-in',
                      desc: 'No API key needed',
                    },
                    {
                      value: 'gemini',
                      title: 'Smart Gemini AI',
                      desc: 'Natural multi-step speech',
                    },
                  ] as { value: VoiceMode; title: string; desc: string }[]
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateSettings({ voiceMode: opt.value })}
                    className={`text-left p-2.5 rounded-xl border transition-all ${
                      settings.voiceMode === opt.value
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.title}</p>
                    <p className="text-[11px] opacity-75">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Speech Language
                  </p>
                </div>
                <select
                  value={settings.voiceLanguage || 'en-IN'}
                  onChange={(e) => updateSettings({ voiceLanguage: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <option value="en-IN">English (India)</option>
                  <option value="en-US">English (US)</option>
                  <option value="en-GB">English (UK)</option>
                  <option value="hi-IN">Hindi (India)</option>
                </select>
              </div>

              {settings.voiceMode === 'gemini' && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Gemini API Key (stored locally on this device)
                    </label>
                    <div className="relative">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={settings.geminiApiKey ?? ''}
                        onChange={(e) => updateSettings({ geminiApiKey: e.target.value })}
                        maxLength={256}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="AIza..."
                        className="w-full pr-10 pl-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Gemini Model
                    </span>
                    <select
                      value={settings.geminiModel || 'gemini-2.5-flash'}
                      onChange={(e) => updateSettings({ geminiModel: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      <option value="gemini-2.5-flash">gemini-2.5-flash (Fast)</option>
                      <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Cloud Sync (Firebase) */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Cloud className="w-3.5 h-3.5" /> Cloud Sync (Firebase)
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              {!cloudSync.isConfigured ? (
                <div className="flex items-start gap-2.5">
                  <CloudOff className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Running in Local-First Mode
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Everything works offline right now. To sync phone ↔ laptop, copy{' '}
                      <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.example</code>{' '}
                      to <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.local</code>{' '}
                      with your Firebase project keys.
                    </p>
                  </div>
                </div>
              ) : cloudSync.authLoading ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Checking account…</p>
              ) : cloudSync.user ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {cloudSync.user.displayName || cloudSync.user.email}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {cloudSync.user.email}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${
                        cloudSync.syncStatus === 'synced'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : cloudSync.syncStatus === 'syncing'
                            ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : cloudSync.syncStatus === 'error'
                              ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {cloudSync.syncStatus}
                    </span>
                  </div>

                  {cloudSync.lastSyncedAt && (
                    <p className="text-[11px] text-slate-400">
                      Last synced: {cloudSync.lastSyncedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </p>
                  )}

                  {cloudSync.syncError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">{cloudSync.syncError}</p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void cloudSync.onSyncNow()}
                      disabled={cloudSync.syncStatus === 'syncing'}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${cloudSync.syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                      Sync Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void cloudSync.onSignOut()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Sign Out
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Sign in to automatically sync your tasks, timeline, progress, and Vault between your phone and laptop.
                  </p>
                  {cloudSync.syncError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">{cloudSync.syncError}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => void cloudSync.onSignIn()}
                    className="w-full py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
                  >
                    Sign in with Google
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Phone Push & WhatsApp Channels */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <MessageCircle className="w-3.5 h-3.5" /> Phone Push &amp; WhatsApp Channels
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Closed-App Phone Push (FCM)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Delivers reminders even when TrackFlow is closed
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.pushEnabled}
                  disabled={pushBusy}
                  onChange={(e) => void handleTogglePush(e.target.checked)}
                  className="w-4.5 h-4.5 accent-indigo-600"
                />
              </div>

              <div className="p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      WhatsApp Reminders
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Send due task &amp; event alerts to your WhatsApp
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.whatsappEnabled}
                    onChange={(e) => void updateSettings({ whatsappEnabled: e.target.checked })}
                    className="w-4.5 h-4.5 accent-emerald-600"
                  />
                </div>

                {settings.whatsappEnabled && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Provider
                      </span>
                      <select
                        value={settings.whatsappProvider || 'callmebot'}
                        onChange={(e) =>
                          void updateSettings({ whatsappProvider: e.target.value as WhatsAppProvider })
                        }
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        <option value="callmebot">CallMeBot (Free Personal)</option>
                        <option value="webhook">Custom Webhook / Twilio</option>
                      </select>
                    </div>

                    <input
                      type="tel"
                      value={settings.whatsappPhone ?? ''}
                      onChange={(e) => void updateSettings({ whatsappPhone: e.target.value })}
                      maxLength={24}
                      placeholder="WhatsApp number with country code (e.g. +919876543210)"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />

                    {settings.whatsappProvider === 'webhook' && (
                      <input
                        type="url"
                        value={settings.whatsappWebhookUrl ?? ''}
                        onChange={(e) => void updateSettings({ whatsappWebhookUrl: e.target.value })}
                        maxLength={1024}
                        placeholder="https://your-webhook.example.com/send"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    )}

                    <div className="relative">
                      <input
                        type={showWhatsAppKey ? 'text' : 'password'}
                        value={settings.whatsappApiKey ?? ''}
                        onChange={(e) => void updateSettings({ whatsappApiKey: e.target.value })}
                        maxLength={256}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={
                          settings.whatsappProvider === 'webhook'
                            ? 'Optional Bearer token'
                            : 'CallMeBot API key'
                        }
                        className="w-full pr-10 pl-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowWhatsAppKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label={showWhatsAppKey ? 'Hide key' : 'Show key'}
                      >
                        {showWhatsAppKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    {settings.whatsappProvider !== 'webhook' && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Free setup: save <strong>+34 644 21 30 92</strong> on WhatsApp and send{' '}
                        <em>&ldquo;I allow callmebot to send me messages&rdquo;</em> to get your personal API key.
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleTestWhatsApp()}
                      disabled={testingWhatsApp}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {testingWhatsApp ? 'Sending…' : 'Send Test WhatsApp'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
