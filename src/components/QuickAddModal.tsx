import { useState } from 'react';
import { Bookmark, CheckSquare, X } from 'lucide-react';
import {
  createId,
  db,
  type Horizon,
  type Priority,
  type VaultCategory,
} from '../db/database';
import {
  computeReminderAt,
  fromDateTimeLocalValue,
  getCurrentPeriodKey,
  HORIZON_LABELS,
  HORIZON_ORDER,
} from '../utils/dates';
import { detectVaultCategory, normalizeUrl } from '../utils/youtube';

interface QuickAddModalProps {
  defaultHorizon: Horizon;
  defaultLeadMinutes: number;
  onClose: () => void;
}

export function QuickAddModal({
  defaultHorizon,
  defaultLeadMinutes,
  onClose,
}: QuickAddModalProps) {
  const [mode, setMode] = useState<'task' | 'link'>('task');
  const [title, setTitle] = useState('');
  const [horizon, setHorizon] = useState<Horizon>(defaultHorizon);
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueLocal, setDueLocal] = useState('');

  const [url, setUrl] = useState('');
  const [category, setCategory] = useState<VaultCategory>('website');
  const [eventLocal, setEventLocal] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleUrlChange = (value: string) => {
    setUrl(value);
    const detected = detectVaultCategory(normalizeUrl(value));
    if (detected.category) setCategory(detected.category);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const dueIso = fromDateTimeLocalValue(dueLocal);
    const reminderAt = dueIso ? computeReminderAt(dueIso, defaultLeadMinutes) : undefined;
    try {
      await db.tasks.add({
        id: createId(),
        title: title.trim().slice(0, 500),
        horizon,
        periodKey: getCurrentPeriodKey(horizon),
        completed: false,
        priority,
        dueDate: dueIso,
        reminderAt,
        reminderLeadMinutes: dueIso ? defaultLeadMinutes : undefined,
        reminderFired: reminderAt ? false : undefined,
        recurring: 'none',
        subtasks: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      onClose();
    } catch {
      setErrorMsg('Could not add task. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = normalizeUrl(url);
    if (!cleanUrl) {
      setErrorMsg('Please enter a valid http:// or https:// link.');
      return;
    }
    if (!title.trim() || saving) return;
    setSaving(true);
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const eventIso = fromDateTimeLocalValue(eventLocal);
    const detected = detectVaultCategory(cleanUrl);
    const reminderAt = eventIso ? computeReminderAt(eventIso, 1440) : undefined;
    try {
      await db.vaultItems.add({
        id: createId(),
        title: title.trim().slice(0, 500),
        url: cleanUrl,
        category,
        status: 'saved',
        tags: [],
        thumbnailUrl: detected.thumbnailUrl,
        eventDate: eventIso,
        reminderAt,
        reminderLeadMinutes: eventIso ? 1440 : undefined,
        reminderFired: reminderAt ? false : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      onClose();
    } catch {
      setErrorMsg('Could not save link. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-slide-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setMode('task')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'task'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" /> Task
            </button>
            <button
              type="button"
              onClick={() => setMode('link')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'link'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" /> Save Link
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="mx-5 mb-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {mode === 'task' ? (
          <form onSubmit={handleSaveTask} className="px-5 pb-5 space-y-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              placeholder="Write a task..."
              autoFocus
              required
              className="w-full px-3.5 py-2.5 text-sm font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={horizon}
                onChange={(e) => setHorizon(e.target.value as Horizon)}
                className="px-3 py-2 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {HORIZON_ORDER.map((h) => (
                  <option key={h} value={h}>
                    {HORIZON_LABELS[h]}
                  </option>
                ))}
              </select>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="px-3 py-2 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Optional due date &amp; time (auto-sets reminder)
              </label>
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="w-full py-2.5 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              Add Task
            </button>
          </form>
        ) : (
          <form onSubmit={handleSaveLink} className="px-5 pb-5 space-y-3">
            <input
              type="text"
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              maxLength={2000}
              placeholder="Paste YouTube, hackathon, or website URL..."
              autoFocus
              required
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              placeholder="Short title"
              required
              className="w-full px-3.5 py-2.5 text-sm font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VaultCategory)}
                className="px-3 py-2 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="youtube-video">YouTube Video</option>
                <option value="youtube-playlist">YouTube Playlist</option>
                <option value="hackathon">Hackathon</option>
                <option value="event">Event</option>
                <option value="website">Website</option>
                <option value="article">Article</option>
                <option value="other">Other</option>
              </select>
              <input
                type="datetime-local"
                value={eventLocal}
                onChange={(e) => setEventLocal(e.target.value)}
                title="Optional event deadline"
                className="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !title.trim() || !url.trim()}
              className="w-full py-2.5 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              Save to Vault
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
