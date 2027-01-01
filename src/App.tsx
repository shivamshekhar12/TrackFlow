import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  Bookmark,
  CalendarClock,
  CheckSquare,
  Cloud,
  CloudOff,
  Loader2,
  Mic,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import {
  db,
  DEFAULT_SETTINGS,
  ensureSettings,
  type AppSettings,
  type Horizon,
  type TaskItem,
  type VaultItem,
} from './db/database';
import { getCurrentPeriodKey, getDueBucket } from './utils/dates';
import { syncRecurringTasks } from './utils/recurring';
import type { VoiceExecutionResult } from './utils/voiceExecutor';
import { useTheme } from './hooks/useTheme';
import { useReminderEngine } from './hooks/useReminderEngine';
import { useInstallPrompt } from './hooks/useInstallPrompt';
import { useCloudSync } from './hooks/useCloudSync';
import { TasksView } from './components/TasksView';
import { ReminderToast } from './components/ReminderToast';

// Lazy-load non-initial views and modals to keep initial startup fast on mobile.
const TimelineView = lazy(() =>
  import('./components/TimelineView').then((m) => ({ default: m.TimelineView })),
);
const ProgressView = lazy(() =>
  import('./components/ProgressView').then((m) => ({ default: m.ProgressView })),
);
const VaultView = lazy(() =>
  import('./components/VaultView').then((m) => ({ default: m.VaultView })),
);
const TaskModal = lazy(() =>
  import('./components/TaskModal').then((m) => ({ default: m.TaskModal })),
);
const VaultModal = lazy(() =>
  import('./components/VaultModal').then((m) => ({ default: m.VaultModal })),
);
const QuickAddModal = lazy(() =>
  import('./components/QuickAddModal').then((m) => ({ default: m.QuickAddModal })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const VoiceModal = lazy(() =>
  import('./components/VoiceModal').then((m) => ({ default: m.VoiceModal })),
);
const VoiceUndoToast = lazy(() =>
  import('./components/VoiceUndoToast').then((m) => ({ default: m.VoiceUndoToast })),
);

type NavTab = 'tasks' | 'timeline' | 'progress' | 'vault';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof CheckSquare }[] = [
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'timeline', label: 'Timeline', icon: CalendarClock },
  { id: 'progress', label: 'Progress', icon: BarChart3 },
  { id: 'vault', label: 'Vault', icon: Bookmark },
];

function ViewLoader() {
  return (
    <div className="flex items-center justify-center py-20 text-slate-400">
      <Loader2 className="w-6 h-6 animate-spin" />
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('tasks');
  const [activeHorizon, setActiveHorizon] = useState<Horizon>('daily');
  const [todayKey, setTodayKey] = useState<string>(() => getCurrentPeriodKey('daily'));
  const [periodKey, setPeriodKey] = useState<string>(() => getCurrentPeriodKey('daily'));

  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editingVault, setEditingVault] = useState<VaultItem | null>(null);
  const [creatingVault, setCreatingVault] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceUndo, setVoiceUndo] = useState<VoiceExecutionResult | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const { theme, setTheme, toggleQuickTheme } = useTheme();
  const { canInstall, isInstalled, promptInstall } = useInstallPrompt();

  const rawTasks = useLiveQuery(() => db.tasks.toArray(), [], [] as TaskItem[]);
  const rawVaultItems = useLiveQuery(() => db.vaultItems.toArray(), [], [] as VaultItem[]);
  const reflections = useLiveQuery(() => db.dailyReflections.toArray(), [], []);
  const rawSettings = useLiveQuery(() => db.settings.get('app-settings'), [], DEFAULT_SETTINGS);

  const tasks = useMemo(() => rawTasks.filter((t) => !t.deleted), [rawTasks]);
  const vaultItems = useMemo(() => rawVaultItems.filter((v) => !v.deleted), [rawVaultItems]);
  const settings: AppSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(rawSettings ?? {}), key: 'app-settings' }),
    [rawSettings],
  );

  const dataFingerprint = useMemo(() => {
    const taskMax = rawTasks.reduce((acc, t) => (t.updatedAt > acc ? t.updatedAt : acc), '');
    const vaultMax = rawVaultItems.reduce((acc, v) => (v.updatedAt > acc ? v.updatedAt : acc), '');
    const reflMax = reflections.reduce((acc, r) => (r.updatedAt > acc ? r.updatedAt : acc), '');
    return `${rawTasks.length}:${taskMax}|${rawVaultItems.length}:${vaultMax}|${reflections.length}:${reflMax}|${settings.updatedAt ?? ''}`;
  }, [rawTasks, rawVaultItems, reflections, settings.updatedAt]);

  const cloudSync = useCloudSync(dataFingerprint);

  const { activeReminders, dismissReminder, markReminderDone, snoozeReminder } =
    useReminderEngine(settings, Boolean(cloudSync.user));

  // Initialize settings and populate recurring tasks on startup and midnight rollover.
  useEffect(() => {
    void ensureSettings().then(() => syncRecurringTasks());
  }, [todayKey]);

  // Detect midnight rollover / returning to foreground after day change
  useEffect(() => {
    const checkDay = () => {
      const current = getCurrentPeriodKey('daily');
      if (current !== todayKey) {
        if (activeHorizon === 'daily' && periodKey === todayKey) {
          setPeriodKey(current);
        }
        setTodayKey(current);
      }
    };

    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const timeoutId = window.setTimeout(checkDay, nextMidnight.getTime() - now.getTime());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkDay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [todayKey, activeHorizon, periodKey]);

  const handleVoiceExecuted = (result: VoiceExecutionResult) => {
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setVoiceUndo(result);
    undoTimerRef.current = window.setTimeout(() => {
      setVoiceUndo(null);
      undoTimerRef.current = null;
    }, 7000);
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts: Escape closes modals even while typing; N = Quick Add, V = Voice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickAddOpen(false);
        setVoiceOpen(false);
        setSettingsOpen(false);
        setEditingTask(null);
        setEditingVault(null);
        setCreatingVault(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickAddOpen(true);
      } else if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setVoiceOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleHorizonChange = (next: Horizon) => {
    setActiveHorizon(next);
    setPeriodKey(getCurrentPeriodKey(next));
  };

  const urgentTimelineCount = useMemo(() => {
    const now = new Date();
    let count = 0;
    for (const t of tasks) {
      if (!t.completed && t.dueDate) {
        const b = getDueBucket(t.dueDate, now);
        if (b === 'overdue' || b === 'today') count += 1;
      }
    }
    for (const v of vaultItems) {
      if (v.status !== 'done' && v.eventDate) {
        const b = getDueBucket(v.eventDate, now);
        if (b === 'overdue' || b === 'today') count += 1;
      }
    }
    return count;
  }, [tasks, vaultItems, todayKey]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-60 md:fixed md:inset-y-0 border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/95 px-4 py-5 z-20">
        <div className="flex items-center gap-2.5 px-2 mb-7">
          <img src="/favicon.svg" alt="TrackFlow" className="w-8 h-8 rounded-xl shadow-sm" />
          <div>
            <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-none">
              TrackFlow
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Work &amp; Progress
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon className="w-4.5 h-4.5" />
                  {label}
                </span>
                {id === 'timeline' && urgentTimelineCount > 0 && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-500 text-white min-w-[20px] text-center">
                    {urgentTimelineCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <button
            type="button"
            onClick={() => setVoiceOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white transition-colors"
          >
            <Mic className="w-4 h-4" /> Voice
            <kbd className="hidden lg:inline-block text-[10px] font-mono bg-white/15 px-1.5 py-0.5 rounded">
              V
            </kbd>
          </button>
          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm shadow-indigo-500/20 transition-colors"
          >
            <Plus className="w-4 h-4" /> Quick Add
            <kbd className="hidden lg:inline-block text-[10px] font-mono bg-white/20 px-1.5 py-0.5 rounded">
              N
            </kbd>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleQuickTheme}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle theme"
            >
              <Sun className="w-3.5 h-3.5 hidden dark:inline" />
              <Moon className="w-3.5 h-3.5 dark:hidden" />
              <span className="dark:hidden">Dark</span>
              <span className="hidden dark:inline">Light</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Settings className="w-3.5 h-3.5" /> Settings
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-60 flex flex-col min-h-screen w-full">
        {/* Mobile Top Bar */}
        <header className="md:hidden sticky top-0 z-20 pt-safe bg-white/85 dark:bg-slate-950/85 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
          <div className="flex items-center justify-between px-4 h-14">
            <div className="flex items-center gap-2">
              <img src="/favicon.svg" alt="TrackFlow" className="w-7 h-7 rounded-lg" />
              <span className="text-base font-bold tracking-tight">TrackFlow</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Cloud sync status"
                title={cloudSync.user ? `Cloud: ${cloudSync.syncStatus}` : 'Local mode'}
              >
                {cloudSync.syncStatus === 'syncing' ? (
                  <RefreshCw className="w-4 h-4 text-indigo-500 animate-spin" />
                ) : cloudSync.user ? (
                  <Cloud
                    className={`w-4.5 h-4.5 ${
                      cloudSync.syncStatus === 'error'
                        ? 'text-rose-500'
                        : cloudSync.syncStatus === 'offline'
                          ? 'text-amber-500'
                          : 'text-emerald-500'
                    }`}
                  />
                ) : (
                  <CloudOff className="w-4 h-4 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={toggleQuickTheme}
                className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Toggle theme"
              >
                <Sun className="w-4.5 h-4.5 hidden dark:block" />
                <Moon className="w-4.5 h-4.5 dark:hidden" />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Open settings"
              >
                <Settings className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-5 pb-28 md:pb-10 md:px-8 md:py-7">
          {activeTab === 'tasks' && (
            <TasksView
              tasks={tasks}
              activeHorizon={activeHorizon}
              onHorizonChange={handleHorizonChange}
              periodKey={periodKey}
              onPeriodKeyChange={setPeriodKey}
              onEditTask={(t) => setEditingTask(t)}
            />
          )}

          <Suspense fallback={<ViewLoader />}>
            {activeTab === 'timeline' && (
              <TimelineView
                tasks={tasks}
                vaultItems={vaultItems}
                onEditTask={(t) => setEditingTask(t)}
                onEditVault={(v) => setEditingVault(v)}
              />
            )}

            {activeTab === 'progress' && (
              <ProgressView tasks={tasks} reflections={reflections} />
            )}

            {activeTab === 'vault' && (
              <VaultView
                items={vaultItems}
                onEditItem={(v) => setEditingVault(v)}
                onAddNew={() => setCreatingVault(true)}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Floating Voice & Quick Add Buttons (Mobile & Tablet) */}
      <div className="md:hidden fixed right-4 bottom-20 z-30 flex flex-col items-center gap-2.5">
        <button
          type="button"
          onClick={() => setVoiceOpen(true)}
          aria-label="Voice assistant"
          className="w-11.5 h-11.5 rounded-full bg-slate-900 dark:bg-slate-800 border border-slate-700 hover:bg-slate-800 active:scale-95 text-white shadow-lg flex items-center justify-center transition-all"
        >
          <Mic className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          aria-label="Quick add task or link"
          className="w-13 h-13 rounded-full bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-lg shadow-indigo-500/35 flex items-center justify-center transition-all"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 pb-safe">
        <div className="grid grid-cols-4 h-15">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.3]' : ''}`} />
                  {id === 'timeline' && urgentTimelineCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 text-[9px] font-bold px-1 rounded-full bg-rose-500 text-white leading-tight min-w-[14px] text-center">
                      {urgentTimelineCount}
                    </span>
                  )}
                </div>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Active Reminder Banner */}
      <ReminderToast
        reminders={activeReminders}
        onDone={markReminderDone}
        onSnooze={snoozeReminder}
        onDismiss={dismissReminder}
      />

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {voiceOpen && (
          <VoiceModal
            settings={settings}
            tasks={tasks}
            defaultHorizon={activeHorizon}
            onExecuted={handleVoiceExecuted}
            onOpenSettings={() => setSettingsOpen(true)}
            onClose={() => setVoiceOpen(false)}
          />
        )}

        {voiceUndo && (
          <VoiceUndoToast
            summary={voiceUndo.summary}
            onUndo={async () => {
              await voiceUndo.undo();
              setVoiceUndo(null);
              if (undoTimerRef.current !== null) {
                window.clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
            }}
            onDismiss={() => {
              setVoiceUndo(null);
              if (undoTimerRef.current !== null) {
                window.clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
            }}
          />
        )}

        {quickAddOpen && (
          <QuickAddModal
            defaultHorizon={activeHorizon}
            defaultLeadMinutes={settings.defaultReminderLeadMinutes}
            onClose={() => setQuickAddOpen(false)}
          />
        )}

        {editingTask && (
          <TaskModal
            task={editingTask}
            defaultHorizon={activeHorizon}
            defaultPeriodKey={periodKey}
            defaultLeadMinutes={settings.defaultReminderLeadMinutes}
            allTasks={tasks}
            onClose={() => setEditingTask(null)}
          />
        )}

        {(editingVault || creatingVault) && (
          <VaultModal
            item={editingVault ?? undefined}
            defaultLeadMinutes={settings.defaultReminderLeadMinutes}
            onClose={() => {
              setEditingVault(null);
              setCreatingVault(false);
            }}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            settings={settings}
            theme={theme}
            onThemeChange={setTheme}
            canInstall={canInstall}
            isInstalled={isInstalled}
            onInstallApp={promptInstall}
            cloudSync={{
              isConfigured: cloudSync.isConfigured,
              user: cloudSync.user,
              authLoading: cloudSync.authLoading,
              syncStatus: cloudSync.syncStatus,
              lastSyncedAt: cloudSync.lastSyncedAt,
              syncError: cloudSync.syncError,
              onSignIn: cloudSync.signIn,
              onSignOut: cloudSync.signOut,
              onSyncNow: cloudSync.syncNow,
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
