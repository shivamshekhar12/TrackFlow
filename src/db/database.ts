import Dexie, { type Table } from 'dexie';

export type Horizon = 'inbox' | 'daily' | 'weekly' | 'monthly' | 'half-yearly' | 'yearly';
export type Priority = 'low' | 'medium' | 'high';
export type RecurringRule = 'none' | 'daily' | 'weekly' | 'monthly';

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  horizon: Horizon;
  periodKey: string;
  completed: boolean;
  completedAt?: string;
  priority: Priority;
  dueDate?: string; // ISO datetime string
  reminderAt?: string; // ISO datetime string
  reminderLeadMinutes?: number;
  reminderFired?: boolean;
  recurring: RecurringRule;
  recurringSourceId?: string;
  parentGoalId?: string;
  subtasks: Subtask[];
  deleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type VaultCategory =
  | 'youtube-video'
  | 'youtube-playlist'
  | 'hackathon'
  | 'event'
  | 'website'
  | 'article'
  | 'other';

export type VaultStatus = 'saved' | 'in-progress' | 'done';

export interface VaultItem {
  id: string;
  title: string;
  url: string;
  category: VaultCategory;
  status: VaultStatus;
  tags: string[];
  notes?: string;
  thumbnailUrl?: string;
  eventDate?: string; // ISO datetime string
  reminderAt?: string; // ISO datetime string
  reminderLeadMinutes?: number;
  reminderFired?: boolean;
  deleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ReflectionMood = 'great' | 'good' | 'okay' | 'tough';

export interface DailyReflection {
  dateKey: string; // YYYY-MM-DD
  note: string;
  mood?: ReflectionMood;
  updatedAt: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';
export type VoiceMode = 'free' | 'gemini';
export type WhatsAppProvider = 'callmebot' | 'webhook';

export interface AppSettings {
  key: 'app-settings';
  theme: ThemePreference;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  defaultReminderLeadMinutes: number;
  autoRolloverDaily: boolean;
  voiceMode: VoiceMode;
  voiceLanguage: string;
  geminiApiKey?: string;
  geminiModel: string;
  cloudSyncEnabled: boolean;
  pushEnabled: boolean;
  whatsappEnabled: boolean;
  whatsappProvider: WhatsAppProvider;
  whatsappPhone?: string;
  whatsappApiKey?: string;
  whatsappWebhookUrl?: string;
  timeZone?: string;
  updatedAt?: string;
}

export function detectLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  key: 'app-settings',
  theme: 'system',
  notificationsEnabled: false,
  soundEnabled: true,
  defaultReminderLeadMinutes: 15,
  autoRolloverDaily: false,
  voiceMode: 'free',
  voiceLanguage: 'en-IN',
  geminiModel: 'gemini-2.5-flash',
  cloudSyncEnabled: true,
  pushEnabled: false,
  whatsappEnabled: false,
  whatsappProvider: 'callmebot',
  timeZone: detectLocalTimeZone(),
};

export class TrackFlowDB extends Dexie {
  tasks!: Table<TaskItem, string>;
  vaultItems!: Table<VaultItem, string>;
  dailyReflections!: Table<DailyReflection, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('TrackFlowDB');
    this.version(1).stores({
      tasks: 'id, horizon, periodKey, completed, dueDate, reminderAt, parentGoalId, recurring, createdAt, updatedAt',
      vaultItems: 'id, category, status, eventDate, reminderAt, createdAt, updatedAt',
      dailyReflections: 'dateKey, updatedAt',
      settings: 'key',
    });
  }
}

export const db = new TrackFlowDB();

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function ensureSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('app-settings');
  if (existing) {
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...existing,
      timeZone: existing.timeZone || detectLocalTimeZone(),
      key: 'app-settings',
    };
    if (
      existing.voiceMode === undefined ||
      existing.voiceLanguage === undefined ||
      existing.geminiModel === undefined ||
      existing.cloudSyncEnabled === undefined ||
      existing.pushEnabled === undefined ||
      existing.whatsappEnabled === undefined ||
      existing.whatsappProvider === undefined ||
      !existing.timeZone
    ) {
      await db.settings.put(merged);
    }
    return merged;
  }
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}
