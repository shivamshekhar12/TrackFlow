import { useMemo, useState } from 'react';
import {
  Bell,
  Bookmark,
  CalendarClock,
  ExternalLink,
  Globe,
  ListVideo,
  Pencil,
  Play,
  Search,
  Trophy,
} from 'lucide-react';
import { db, type VaultCategory, type VaultItem, type VaultStatus } from '../db/database';
import { formatDueBadge } from '../utils/dates';
import { getDomainLabel, sanitizeHttpUrl, sanitizeThumbnailUrl } from '../utils/youtube';

interface VaultViewProps {
  items: VaultItem[];
  onEditItem: (item: VaultItem) => void;
  onAddNew: () => void;
}

type CategoryFilter = 'all' | 'youtube' | 'events' | 'web' | 'other';

const STATUS_CYCLE: Record<VaultStatus, VaultStatus> = {
  saved: 'in-progress',
  'in-progress': 'done',
  done: 'saved',
};

const STATUS_META: Record<VaultStatus, { label: string; className: string }> = {
  saved: {
    label: 'Saved',
    className: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  },
  'in-progress': {
    label: 'In Progress',
    className: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  },
  done: {
    label: 'Done',
    className: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  },
};

function CategoryIcon({ category }: { category: VaultCategory }) {
  switch (category) {
    case 'youtube-video':
      return <Play className="w-3.5 h-3.5 text-rose-500" />;
    case 'youtube-playlist':
      return <ListVideo className="w-3.5 h-3.5 text-rose-500" />;
    case 'hackathon':
    case 'event':
      return <Trophy className="w-3.5 h-3.5 text-amber-500" />;
    case 'website':
    case 'article':
      return <Globe className="w-3.5 h-3.5 text-indigo-500" />;
    default:
      return <Bookmark className="w-3.5 h-3.5 text-slate-500" />;
  }
}

const CATEGORY_LABEL: Record<VaultCategory, string> = {
  'youtube-video': 'YouTube Video',
  'youtube-playlist': 'Playlist',
  hackathon: 'Hackathon',
  event: 'Event',
  website: 'Website',
  article: 'Article',
  other: 'Other',
};

export function VaultView({ items, onEditItem, onAddNew }: VaultViewProps) {
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<CategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VaultStatus>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (catFilter === 'youtube' && item.category !== 'youtube-video' && item.category !== 'youtube-playlist') return false;
        if (catFilter === 'events' && item.category !== 'hackathon' && item.category !== 'event') return false;
        if (catFilter === 'web' && item.category !== 'website' && item.category !== 'article') return false;
        if (catFilter === 'other' && item.category !== 'other') return false;
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.url.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q)) ||
          (item.notes ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [items, query, catFilter, statusFilter]);

  const cycleStatus = async (item: VaultItem) => {
    try {
      const next = STATUS_CYCLE[item.status];
      await db.vaultItems.update(item.id, {
        status: next,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore transient IndexedDB write failure
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Resource Vault
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Save YouTube videos, playlists, hackathons, event links, and websites in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddNew}
          className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
        >
          + Save Link
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={200}
          placeholder="Search title, URL, or tag..."
          className="w-full pl-10 pr-4 py-2.5 text-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              ['all', 'All'],
              ['youtube', 'YouTube'],
              ['events', 'Hackathons & Events'],
              ['web', 'Websites'],
              ['other', 'Other'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setCatFilter(val)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                catFilter === val
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | VaultStatus)}
          className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none"
        >
          <option value="all">All Status</option>
          <option value="saved">Saved</option>
          <option value="in-progress">In Progress</option>
          <option value="done">Done</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 p-10 text-center">
          <Bookmark className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {items.length === 0 ? 'Your Vault is empty' : 'No matching links found'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {items.length === 0
              ? 'Store YouTube playlists to watch later, hackathons with deadlines, or useful websites.'
              : 'Try clearing your search or changing filters.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => {
            const eventBadge = formatDueBadge(item.eventDate);
            const statusMeta = STATUS_META[item.status];
            const safeUrl = sanitizeHttpUrl(item.url);
            const safeThumb = sanitizeThumbnailUrl(item.thumbnailUrl);
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-xs flex flex-col"
              >
                {safeThumb && safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="relative aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden group"
                  >
                    <img
                      src={safeThumb}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                    />
                    <span className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="w-11 h-11 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </a>
                )}

                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        <CategoryIcon category={item.category} />
                        <span>{CATEGORY_LABEL[item.category]}</span>
                        <span>·</span>
                        <span className="truncate">{getDomainLabel(item.url)}</span>
                      </div>
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 line-clamp-2 transition-colors"
                        >
                          {item.title}
                        </a>
                      ) : (
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                          {item.title}
                        </span>
                      )}
                    </div>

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
                        onClick={() => onEditItem(item)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Edit item"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {item.notes && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                      {item.notes}
                    </p>
                  )}

                  <div className="mt-auto pt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => cycleStatus(item)}
                        title="Click to cycle status"
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-opacity hover:opacity-80 ${statusMeta.className}`}
                      >
                        {statusMeta.label}
                      </button>

                      {eventBadge && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                            item.status !== 'done' && eventBadge.isOverdue
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          <CalendarClock className="w-3 h-3" /> {eventBadge.text}
                        </span>
                      )}

                      {item.reminderAt && item.status !== 'done' && (
                        <Bell className="w-3.5 h-3.5 text-amber-500" />
                      )}
                    </div>

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
