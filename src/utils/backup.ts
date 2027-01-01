import {
  createId,
  db,
  DEFAULT_SETTINGS,
  type AppSettings,
  type DailyReflection,
  type Horizon,
  type Priority,
  type RecurringRule,
  type ReflectionMood,
  type Subtask,
  type TaskItem,
  type ThemePreference,
  type VaultCategory,
  type VaultItem,
  type VaultStatus,
} from '../db/database';
import { sanitizeHttpUrl, sanitizeThumbnailUrl } from './youtube';

const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const MAX_ITEMS_PER_TABLE = 10_000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_HORIZONS = new Set<Horizon>(['inbox', 'daily', 'weekly', 'monthly', 'half-yearly', 'yearly']);
const VALID_PRIORITIES = new Set<Priority>(['low', 'medium', 'high']);
const VALID_RECURRING = new Set<RecurringRule>(['none', 'daily', 'weekly', 'monthly']);
const VALID_VAULT_CATEGORIES = new Set<VaultCategory>([
  'youtube-video',
  'youtube-playlist',
  'hackathon',
  'event',
  'website',
  'article',
  'other',
]);
const VALID_VAULT_STATUS = new Set<VaultStatus>(['saved', 'in-progress', 'done']);
const VALID_MOODS = new Set<ReflectionMood>(['great', 'good', 'okay', 'tough']);
const VALID_THEMES = new Set<ThemePreference>(['system', 'light', 'dark']);
const VALID_LANGUAGES = new Set(['en-IN', 'en-US', 'en-GB', 'hi-IN']);

export interface BackupPayload {
  version: 1;
  app: 'TrackFlow';
  exportedAt: string;
  tasks: TaskItem[];
  vaultItems: VaultItem[];
  dailyReflections: DailyReflection[];
  settings: Partial<AppSettings>[];
}

function safeJsonParse(text: string): unknown {
  return JSON.parse(text, (key, value) => (FORBIDDEN_KEYS.has(key) ? undefined : value));
}

function isIsoString(val: unknown): val is string {
  if (typeof val !== 'string' || val.length < 10 || val.length > 40) return false;
  return !Number.isNaN(Date.parse(val));
}

function sanitizeSubtasks(raw: unknown): Subtask[] {
  if (!Array.isArray(raw)) return [];
  const out: Subtask[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 300) : '';
    if (!title) continue;
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 128) : createId(),
      title,
      completed: Boolean(obj.completed),
    });
  }
  return out;
}

function sanitizeTask(raw: unknown): TaskItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 128) : '';
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 500) : '';
  if (!id || !title) return null;

  const horizon: Horizon = VALID_HORIZONS.has(obj.horizon as Horizon)
    ? (obj.horizon as Horizon)
    : 'daily';
  const priority: Priority = VALID_PRIORITIES.has(obj.priority as Priority)
    ? (obj.priority as Priority)
    : 'medium';
  const recurring: RecurringRule = VALID_RECURRING.has(obj.recurring as RecurringRule)
    ? (obj.recurring as RecurringRule)
    : 'none';
  const periodKey =
    typeof obj.periodKey === 'string' && obj.periodKey.trim()
      ? obj.periodKey.trim().slice(0, 32)
      : 'inbox';
  const nowIso = new Date().toISOString();
  const dueDate = isIsoString(obj.dueDate) ? obj.dueDate : undefined;
  const reminderAt = isIsoString(obj.reminderAt) ? obj.reminderAt : undefined;

  return {
    id,
    title,
    notes: typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim().slice(0, 5000) : undefined,
    horizon,
    periodKey,
    completed: Boolean(obj.completed),
    completedAt: isIsoString(obj.completedAt) ? obj.completedAt : undefined,
    priority,
    dueDate,
    reminderAt,
    reminderLeadMinutes:
      typeof obj.reminderLeadMinutes === 'number' &&
      Number.isFinite(obj.reminderLeadMinutes) &&
      obj.reminderLeadMinutes >= 0 &&
      obj.reminderLeadMinutes <= 525600
        ? Math.round(obj.reminderLeadMinutes)
        : undefined,
    reminderFired: reminderAt ? Boolean(obj.reminderFired) : undefined,
    recurring,
    recurringSourceId:
      typeof obj.recurringSourceId === 'string' && obj.recurringSourceId.trim()
        ? obj.recurringSourceId.trim().slice(0, 128)
        : undefined,
    parentGoalId:
      typeof obj.parentGoalId === 'string' && obj.parentGoalId.trim()
        ? obj.parentGoalId.trim().slice(0, 128)
        : undefined,
    subtasks: sanitizeSubtasks(obj.subtasks),
    deleted: obj.deleted === true ? true : undefined,
    createdAt: isIsoString(obj.createdAt) ? obj.createdAt : nowIso,
    updatedAt: isIsoString(obj.updatedAt) ? obj.updatedAt : nowIso,
  };
}

function sanitizeVaultItem(raw: unknown): VaultItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 128) : '';
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 500) : '';
  const safeUrl = sanitizeHttpUrl(typeof obj.url === 'string' ? obj.url : undefined);
  if (!id || !title || !safeUrl) return null;

  const category: VaultCategory = VALID_VAULT_CATEGORIES.has(obj.category as VaultCategory)
    ? (obj.category as VaultCategory)
    : 'website';
  const status: VaultStatus = VALID_VAULT_STATUS.has(obj.status as VaultStatus)
    ? (obj.status as VaultStatus)
    : 'saved';
  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().toLowerCase().slice(0, 64))
        .slice(0, 30)
    : [];
  const nowIso = new Date().toISOString();
  const reminderAt = isIsoString(obj.reminderAt) ? obj.reminderAt : undefined;

  return {
    id,
    title,
    url: safeUrl,
    category,
    status,
    tags,
    notes: typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim().slice(0, 5000) : undefined,
    thumbnailUrl: sanitizeThumbnailUrl(
      typeof obj.thumbnailUrl === 'string' ? obj.thumbnailUrl : undefined,
    ),
    eventDate: isIsoString(obj.eventDate) ? obj.eventDate : undefined,
    reminderAt,
    reminderLeadMinutes:
      typeof obj.reminderLeadMinutes === 'number' &&
      Number.isFinite(obj.reminderLeadMinutes) &&
      obj.reminderLeadMinutes >= 0 &&
      obj.reminderLeadMinutes <= 525600
        ? Math.round(obj.reminderLeadMinutes)
        : undefined,
    reminderFired: reminderAt ? Boolean(obj.reminderFired) : undefined,
    deleted: obj.deleted === true ? true : undefined,
    createdAt: isIsoString(obj.createdAt) ? obj.createdAt : nowIso,
    updatedAt: isIsoString(obj.updatedAt) ? obj.updatedAt : nowIso,
  };
}

function sanitizeReflection(raw: unknown): DailyReflection | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const dateKey = typeof obj.dateKey === 'string' ? obj.dateKey.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 2000) : '';
  const mood = VALID_MOODS.has(obj.mood as ReflectionMood) ? (obj.mood as ReflectionMood) : undefined;
  return {
    dateKey,
    note,
    mood,
    updatedAt: isIsoString(obj.updatedAt) ? obj.updatedAt : new Date().toISOString(),
  };
}

export async function exportBackupJson(): Promise<void> {
  const [tasks, vaultItems, dailyReflections, settings] = await Promise.all([
    db.tasks.filter((t) => !t.deleted).toArray(),
    db.vaultItems.filter((v) => !v.deleted).toArray(),
    db.dailyReflections.toArray(),
    db.settings.toArray(),
  ]);

  // Never export plaintext API keys in downloadable backups
  const sanitizedSettings = settings.map(
    ({ geminiApiKey: _g, whatsappApiKey: _w, whatsappWebhookUrl: _u, ...safe }) => safe,
  );

  const payload: BackupPayload = {
    version: 1,
    app: 'TrackFlow',
    exportedAt: new Date().toISOString(),
    tasks,
    vaultItems,
    dailyReflections,
    settings: sanitizedSettings,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `trackflow-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function importBackupJson(file: File): Promise<{ tasks: number; vaultItems: number }> {
  if (file.size > MAX_BACKUP_BYTES) {
    throw new Error('Backup file is too large (max 5 MB).');
  }

  const text = await file.text();
  const parsed = safeJsonParse(text) as Record<string, unknown> | null;

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.app !== 'TrackFlow' ||
    parsed.version !== 1 ||
    !Array.isArray(parsed.tasks) ||
    !Array.isArray(parsed.vaultItems)
  ) {
    throw new Error('Invalid TrackFlow backup file format.');
  }

  if (parsed.tasks.length > MAX_ITEMS_PER_TABLE || parsed.vaultItems.length > MAX_ITEMS_PER_TABLE) {
    throw new Error('Backup exceeds maximum supported record count.');
  }

  const cleanTasks = parsed.tasks.map(sanitizeTask).filter((t): t is TaskItem => t !== null);
  const cleanVault = parsed.vaultItems
    .map(sanitizeVaultItem)
    .filter((v): v is VaultItem => v !== null);
  const cleanRefl = Array.isArray(parsed.dailyReflections)
    ? parsed.dailyReflections
        .slice(0, MAX_ITEMS_PER_TABLE)
        .map(sanitizeReflection)
        .filter((r): r is DailyReflection => r !== null)
    : [];

  // Only restore non-sensitive UI preferences from backups; never overwrite secrets/webhooks.
  let safePrefPatch: Partial<AppSettings> | null = null;
  if (Array.isArray(parsed.settings) && parsed.settings[0] && typeof parsed.settings[0] === 'object') {
    const rawSetting = parsed.settings[0] as Record<string, unknown>;
    safePrefPatch = {};
    if (VALID_THEMES.has(rawSetting.theme as ThemePreference)) {
      safePrefPatch.theme = rawSetting.theme as ThemePreference;
    }
    if (typeof rawSetting.soundEnabled === 'boolean') {
      safePrefPatch.soundEnabled = rawSetting.soundEnabled;
    }
    if (
      typeof rawSetting.defaultReminderLeadMinutes === 'number' &&
      Number.isFinite(rawSetting.defaultReminderLeadMinutes) &&
      rawSetting.defaultReminderLeadMinutes >= 0 &&
      rawSetting.defaultReminderLeadMinutes <= 1440
    ) {
      safePrefPatch.defaultReminderLeadMinutes = Math.round(rawSetting.defaultReminderLeadMinutes);
    }
    if (typeof rawSetting.voiceLanguage === 'string' && VALID_LANGUAGES.has(rawSetting.voiceLanguage)) {
      safePrefPatch.voiceLanguage = rawSetting.voiceLanguage;
    }
  }

  await db.transaction('rw', db.tasks, db.vaultItems, db.dailyReflections, db.settings, async () => {
    if (cleanTasks.length > 0) await db.tasks.bulkPut(cleanTasks);
    if (cleanVault.length > 0) await db.vaultItems.bulkPut(cleanVault);
    if (cleanRefl.length > 0) await db.dailyReflections.bulkPut(cleanRefl);
    if (safePrefPatch && Object.keys(safePrefPatch).length > 0) {
      const existing = (await db.settings.get('app-settings')) ?? DEFAULT_SETTINGS;
      await db.settings.put({
        ...existing,
        ...safePrefPatch,
        key: 'app-settings',
        updatedAt: new Date().toISOString(),
      });
    }
  });

  return { tasks: cleanTasks.length, vaultItems: cleanVault.length };
}
