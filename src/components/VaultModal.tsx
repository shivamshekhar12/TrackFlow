import { useState } from 'react';
import { Bell, Calendar, Tag, Trash2, X } from 'lucide-react';
import {
  createId,
  db,
  type VaultCategory,
  type VaultItem,
  type VaultStatus,
} from '../db/database';
import {
  computeReminderAt,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from '../utils/dates';
import { detectVaultCategory, normalizeUrl, sanitizeThumbnailUrl } from '../utils/youtube';

interface VaultModalProps {
  item?: VaultItem;
  defaultLeadMinutes: number;
  onClose: () => void;
}

const CATEGORY_OPTIONS: { value: VaultCategory; label: string }[] = [
  { value: 'youtube-video', label: 'YouTube Video' },
  { value: 'youtube-playlist', label: 'YouTube Playlist' },
  { value: 'hackathon', label: 'Hackathon' },
  { value: 'event', label: 'Event / Deadline' },
  { value: 'website', label: 'Website / Tool' },
  { value: 'article', label: 'Article / Docs' },
  { value: 'other', label: 'Other' },
];

const LEAD_OPTIONS = [
  { label: 'At event time', value: 0 },
  { label: '1 hour before', value: 60 },
  { label: '6 hours before', value: 360 },
  { label: '1 day before', value: 1440 },
  { label: '3 days before', value: 4320 },
  { label: 'No reminder', value: -1 },
];

export function VaultModal({ item, defaultLeadMinutes, onClose }: VaultModalProps) {
  const [url, setUrl] = useState(item?.url ?? '');
  const [title, setTitle] = useState(item?.title ?? '');
  const [category, setCategory] = useState<VaultCategory>(item?.category ?? 'website');
  const [status, setStatus] = useState<VaultStatus>(item?.status ?? 'saved');
  const [tagsText, setTagsText] = useState(item?.tags.join(', ') ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(item?.thumbnailUrl);
  const [eventLocal, setEventLocal] = useState(toDateTimeLocalValue(item?.eventDate));
  const [leadMinutes, setLeadMinutes] = useState<number>(() => {
    if (item) {
      if (!item.reminderAt) return -1;
      return item.reminderLeadMinutes ?? 1440;
    }
    return defaultLeadMinutes >= 60 ? defaultLeadMinutes : 1440;
  });
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleUrlChange = (value: string) => {
    setUrl(value);
    const normalized = normalizeUrl(value);
    const detected = detectVaultCategory(normalized);
    if (detected.category && (!item || category === 'website')) {
      setCategory(detected.category);
    }
    if (detected.thumbnailUrl) {
      setThumbnailUrl(detected.thumbnailUrl);
    } else if (!value.trim()) {
      setThumbnailUrl(undefined);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = normalizeUrl(url);
    const cleanTitle = title.trim().slice(0, 500);
    if (!cleanUrl) {
      setErrorMsg('Please enter a valid http:// or https:// link.');
      return;
    }
    if (!cleanTitle || saving) return;

    setSaving(true);
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const eventIso = fromDateTimeLocalValue(eventLocal);
    const reminderAt = eventIso && leadMinutes >= 0 ? computeReminderAt(eventIso, leadMinutes) : undefined;
    const tags = tagsText
      .split(',')
      .map((t) => t.trim().toLowerCase().slice(0, 64))
      .filter(Boolean)
      .slice(0, 30);

    const detected = detectVaultCategory(cleanUrl);
    const finalThumb = sanitizeThumbnailUrl(thumbnailUrl ?? detected.thumbnailUrl);

    try {
      if (item) {
        const reminderChanged = reminderAt !== item.reminderAt;
        await db.vaultItems.update(item.id, {
          title: cleanTitle,
          url: cleanUrl,
          category,
          status,
          tags,
          notes: notes.trim().slice(0, 5000) || undefined,
          thumbnailUrl: finalThumb,
          eventDate: eventIso,
          reminderAt,
          reminderLeadMinutes: leadMinutes >= 0 ? leadMinutes : undefined,
          reminderFired: reminderAt ? (reminderChanged ? false : Boolean(item.reminderFired)) : undefined,
          updatedAt: nowIso,
        });
      } else {
        await db.vaultItems.add({
          id: createId(),
          title: cleanTitle,
          url: cleanUrl,
          category,
          status,
          tags,
          notes: notes.trim().slice(0, 5000) || undefined,
          thumbnailUrl: finalThumb,
          eventDate: eventIso,
          reminderAt,
          reminderLeadMinutes: leadMinutes >= 0 ? leadMinutes : undefined,
          reminderFired: reminderAt ? false : undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      onClose();
    } catch {
      setErrorMsg('Could not save this link. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    try {
      await db.vaultItems.update(item.id, {
        deleted: true,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch {
      setErrorMsg('Could not delete this link.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {item ? 'Edit Saved Item' : 'Save to Vault'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
          {sanitizeThumbnailUrl(thumbnailUrl) && (
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-video bg-slate-100 dark:bg-slate-800">
              <img src={sanitizeThumbnailUrl(thumbnailUrl)} alt="Video preview" className="w-full h-full object-cover" />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Link / URL
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              maxLength={2000}
              placeholder="https://youtube.com/... or hackathon link"
              autoFocus
              required
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              placeholder="e.g. DSA Graphs Playlist or SIH Hackathon"
              required
              className="w-full px-3.5 py-2.5 text-sm font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VaultCategory)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as VaultStatus)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="saved">Saved / To Watch</option>
                <option value="in-progress">In Progress</option>
                <option value="done">Done</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                <Calendar className="w-3.5 h-3.5" /> Event / Deadline Date
              </label>
              <input
                type="datetime-local"
                value={eventLocal}
                onChange={(e) => setEventLocal(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                <Bell className="w-3.5 h-3.5" /> Reminder
              </label>
              <select
                value={leadMinutes}
                onChange={(e) => setLeadMinutes(Number(e.target.value))}
                disabled={!eventLocal}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
              >
                {LEAD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              <Tag className="w-3.5 h-3.5" /> Tags (comma separated)
            </label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              maxLength={300}
              placeholder="dsa, hackathon, study"
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
            />
          </div>

          <div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={5000}
              placeholder="Optional notes or key takeaways..."
              rows={2}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400 resize-none"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            {item ? (
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Delete
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim() || !url.trim()}
                className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 shadow-sm shadow-indigo-500/20 transition-colors"
              >
                {item ? 'Save Changes' : 'Save Link'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
