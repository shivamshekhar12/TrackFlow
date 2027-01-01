import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bookmark,
  CalendarClock,
  Check,
  ExternalLink,
  Pencil,
} from 'lucide-react';
import { db, type TaskItem, type VaultItem } from '../db/database';
import { formatDueBadge, getDueBucket, HORIZON_LABELS, type DueBucket } from '../utils/dates';
import { sanitizeHttpUrl } from '../utils/youtube';

interface TimelineViewProps {
  tasks: TaskItem[];
  vaultItems: VaultItem[];
  onEditTask: (task: TaskItem) => void;
  onEditVault: (item: VaultItem) => void;
}

interface TimelineEntry {
  key: string;
  source: 'task' | 'vault';
  dateIso: string;
  title: string;
  bucket: DueBucket;
  hasReminder: boolean;
  label: string;
  url?: string;
  task?: TaskItem;
  vault?: VaultItem;
}

const BUCKET_META: Record<DueBucket, { title: string; badgeClass: string }> = {
  overdue: {
    title: 'Overdue',
    badgeClass: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
  },
  today: {
    title: 'Today',
    badgeClass: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300',
  },
  tomorrow: {
    title: 'Tomorrow',
    badgeClass: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  },
  'this-week': {
    title: 'This Week',
    badgeClass: 'bg-cyan-100 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300',
  },
  later: {
    title: 'Upcoming',
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  },
};

const BUCKET_ORDER: DueBucket[] = ['overdue', 'today', 'tomorrow', 'this-week', 'later'];

export function TimelineView({ tasks, vaultItems, onEditTask, onEditVault }: TimelineViewProps) {
  const [filterBucket, setFilterBucket] = useState<'all' | DueBucket>('all');

  const entries = useMemo<TimelineEntry[]>(() => {
    const list: TimelineEntry[] = [];
    const now = new Date();

    for (const t of tasks) {
      if (t.completed || !t.dueDate) continue;
      list.push({
        key: `task-${t.id}`,
        source: 'task',
        dateIso: t.dueDate,
        title: t.title,
        bucket: getDueBucket(t.dueDate, now),
        hasReminder: Boolean(t.reminderAt),
        label: HORIZON_LABELS[t.horizon],
        task: t,
      });
    }

    for (const v of vaultItems) {
      if (v.status === 'done' || !v.eventDate) continue;
      list.push({
        key: `vault-${v.id}`,
        source: 'vault',
        dateIso: v.eventDate,
        title: v.title,
        bucket: getDueBucket(v.eventDate, now),
        hasReminder: Boolean(v.reminderAt),
        label: v.category === 'hackathon' ? 'Hackathon' : 'Event',
        url: v.url,
        vault: v,
      });
    }

    return list.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  }, [tasks, vaultItems]);

  const grouped = useMemo(() => {
    const map: Record<DueBucket, TimelineEntry[]> = {
      overdue: [],
      today: [],
      tomorrow: [],
      'this-week': [],
      later: [],
    };
    for (const entry of entries) {
      map[entry.bucket].push(entry);
    }
    return map;
  }, [entries]);

  const markDone = async (entry: TimelineEntry) => {
    try {
      const nowIso = new Date().toISOString();
      if (entry.source === 'task' && entry.task) {
        await db.tasks.update(entry.task.id, {
          completed: true,
          completedAt: nowIso,
          updatedAt: nowIso,
        });
      } else if (entry.source === 'vault' && entry.vault) {
        await db.vaultItems.update(entry.vault.id, {
          status: 'done',
          updatedAt: nowIso,
        });
      }
    } catch {
      // ignore transient IndexedDB write failure
    }
  };

  const bucketsToShow =
    filterBucket === 'all'
      ? BUCKET_ORDER.filter((b) => grouped[b].length > 0)
      : [filterBucket];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Timeline &amp; Reminders
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            All tasks with due dates and Hackathon / Event deadlines in one schedule.
          </p>
        </div>
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {entries.length} scheduled {entries.length === 1 ? 'item' : 'items'}
        </div>
      </div>

      {/* Quick Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setFilterBucket('all')}
          className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
            filterBucket === 'all'
              ? 'bg-indigo-600 text-white'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
          }`}
        >
          All ({entries.length})
        </button>
        {BUCKET_ORDER.map((b) => {
          const count = grouped[b].length;
          if (count === 0 && b !== 'overdue' && b !== 'today') return null;
          return (
            <button
              key={b}
              type="button"
              onClick={() => setFilterBucket(b)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                filterBucket === b
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {BUCKET_META[b].title} ({count})
            </button>
          );
        })}
      </div>

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 p-10 text-center">
          <CalendarClock className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No upcoming dates or reminders yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Add a due date &amp; time to any task or Hackathon in the Vault to see it here.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {bucketsToShow.map((bucket) => {
            const list = grouped[bucket];
            if (list.length === 0) {
              return (
                <div
                  key={bucket}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  Nothing in {BUCKET_META[bucket].title}.
                </div>
              );
            }
            const meta = BUCKET_META[bucket];
            return (
              <section key={bucket} className="space-y-2">
                <div className="flex items-center gap-2">
                  {bucket === 'overdue' && <AlertCircle className="w-4 h-4 text-rose-500" />}
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {meta.title}
                  </h3>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${meta.badgeClass}`}>
                    {list.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {list.map((entry) => {
                    const due = formatDueBadge(entry.dateIso);
                    const safeUrl = sanitizeHttpUrl(entry.url);
                    return (
                      <div
                        key={entry.key}
                        className={`rounded-2xl bg-white dark:bg-slate-900 border p-3.5 shadow-xs flex items-start gap-3 ${
                          bucket === 'overdue'
                            ? 'border-rose-200 dark:border-rose-900/60'
                            : 'border-slate-200/80 dark:border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => markDone(entry)}
                          className="mt-0.5 shrink-0 w-5.5 h-5.5 rounded-full border-2 border-slate-300 dark:border-slate-600 hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center justify-center transition-colors"
                          aria-label="Mark done"
                        >
                          <Check className="w-3 h-3 text-transparent hover:text-emerald-600" />
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                              {entry.title}
                            </p>
                            <div className="flex items-center gap-1 shrink-0">
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  aria-label="Open link"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  entry.source === 'task' && entry.task
                                    ? onEditTask(entry.task)
                                    : entry.vault && onEditVault(entry.vault)
                                }
                                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label="Edit reminder"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {due && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                  bucket === 'overdue'
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                <CalendarClock className="w-3 h-3" /> {due.text}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300">
                              {entry.source === 'vault' && <Bookmark className="w-3 h-3" />}
                              {entry.label}
                            </span>
                            {entry.hasReminder && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                                <Bell className="w-3 h-3" /> Alert active
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
