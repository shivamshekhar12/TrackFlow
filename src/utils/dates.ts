import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfWeek,
  format,
  getISOWeek,
  getISOWeekYear,
  isBefore,
  isToday,
  isTomorrow,
  parseISO,
  setISOWeek,
  startOfDay,
  startOfWeek,
  subDays,
} from 'date-fns';
import type { Horizon } from '../db/database';

export function getPeriodKey(horizon: Horizon, date: Date = new Date()): string {
  switch (horizon) {
    case 'inbox':
      return 'inbox';
    case 'daily':
      return format(date, 'yyyy-MM-dd');
    case 'weekly': {
      const weekYear = getISOWeekYear(date);
      const week = String(getISOWeek(date)).padStart(2, '0');
      return `${weekYear}-W${week}`;
    }
    case 'monthly':
      return format(date, 'yyyy-MM');
    case 'half-yearly': {
      const half = date.getMonth() < 6 ? 'H1' : 'H2';
      return `${date.getFullYear()}-${half}`;
    }
    case 'yearly':
      return format(date, 'yyyy');
  }
}

export function getCurrentPeriodKey(horizon: Horizon): string {
  return getPeriodKey(horizon, new Date());
}

export function periodKeyToDate(horizon: Horizon, periodKey: string): Date {
  if (horizon === 'inbox' || periodKey === 'inbox') return new Date();
  if (horizon === 'daily') {
    const [y, m, d] = periodKey.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }
  if (horizon === 'weekly') {
    const match = /^(\d{4})-W(\d{2})$/.exec(periodKey);
    if (!match) return new Date();
    const base = new Date(Number(match[1]), 0, 4);
    return startOfWeek(setISOWeek(base, Number(match[2])), { weekStartsOn: 1 });
  }
  if (horizon === 'monthly') {
    const [y, m] = periodKey.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1);
  }
  if (horizon === 'half-yearly') {
    const match = /^(\d{4})-H([12])$/.exec(periodKey);
    if (!match) return new Date();
    return new Date(Number(match[1]), Number(match[2]) === 1 ? 0 : 6, 1);
  }
  const year = Number(periodKey);
  return new Date(Number.isFinite(year) ? year : new Date().getFullYear(), 0, 1);
}

export function shiftPeriodKey(horizon: Horizon, periodKey: string, delta: number): string {
  if (horizon === 'inbox') return 'inbox';
  const base = periodKeyToDate(horizon, periodKey);
  switch (horizon) {
    case 'daily':
      return getPeriodKey(horizon, addDays(base, delta));
    case 'weekly':
      return getPeriodKey(horizon, addWeeks(base, delta));
    case 'monthly':
      return getPeriodKey(horizon, addMonths(base, delta));
    case 'half-yearly':
      return getPeriodKey(horizon, addMonths(base, delta * 6));
    case 'yearly':
      return getPeriodKey(horizon, addYears(base, delta));
  }
}

export function formatPeriodLabel(horizon: Horizon, periodKey: string): string {
  if (horizon === 'inbox') return 'Quick Inbox';
  const date = periodKeyToDate(horizon, periodKey);
  switch (horizon) {
    case 'daily': {
      if (isToday(date)) return `Today · ${format(date, 'EEE, d MMM')}`;
      if (isTomorrow(date)) return `Tomorrow · ${format(date, 'EEE, d MMM')}`;
      if (format(date, 'yyyy-MM-dd') === format(subDays(new Date(), 1), 'yyyy-MM-dd')) {
        return `Yesterday · ${format(date, 'EEE, d MMM')}`;
      }
      return format(date, 'EEE, d MMM yyyy');
    }
    case 'weekly': {
      const start = startOfWeek(date, { weekStartsOn: 1 });
      const end = endOfWeek(date, { weekStartsOn: 1 });
      const range =
        start.getMonth() === end.getMonth()
          ? `${format(start, 'd')}–${format(end, 'd MMM yyyy')}`
          : `${format(start, 'd MMM')}–${format(end, 'd MMM yyyy')}`;
      return `Week ${getISOWeek(date)} · ${range}`;
    }
    case 'monthly':
      return format(date, 'MMMM yyyy');
    case 'half-yearly': {
      const isH1 = periodKey.endsWith('H1');
      return `${isH1 ? 'H1 (Jan–Jun)' : 'H2 (Jul–Dec)'} · ${periodKey.slice(0, 4)}`;
    }
    case 'yearly':
      return `Year ${periodKey}`;
  }
}

export function computeReminderAt(dueDateIso?: string, leadMinutes = 0): string | undefined {
  if (!dueDateIso) return undefined;
  const due = new Date(dueDateIso);
  if (Number.isNaN(due.getTime())) return undefined;
  return new Date(due.getTime() - leadMinutes * 60_000).toISOString();
}

export function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, "yyyy-MM-dd'T'HH:mm");
}

export function fromDateTimeLocalValue(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

export type DueBucket = 'overdue' | 'today' | 'tomorrow' | 'this-week' | 'later';

export function getDueBucket(isoDate: string, now: Date = new Date()): DueBucket {
  const date = parseISO(isoDate);
  if (Number.isNaN(date.getTime())) return 'later';
  if (isBefore(date, startOfDay(now))) return 'overdue';
  if (isToday(date)) return isBefore(date, now) ? 'overdue' : 'today';
  if (isTomorrow(date)) return 'tomorrow';
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 });
  return !isBefore(weekEnd, date) ? 'this-week' : 'later';
}

export function formatDueBadge(
  isoDate?: string,
): { text: string; isOverdue: boolean; isToday: boolean } | null {
  if (!isoDate) return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  const overdue = isBefore(date, new Date());
  const timeStr = format(date, 'h:mm a');
  if (isToday(date)) return { text: `Today, ${timeStr}`, isOverdue: overdue, isToday: true };
  if (isTomorrow(date)) return { text: `Tomorrow, ${timeStr}`, isOverdue: false, isToday: false };
  return { text: format(date, 'd MMM, h:mm a'), isOverdue: overdue, isToday: false };
}

export const HORIZON_LABELS: Record<Horizon, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  'half-yearly': 'Half-Yearly',
  yearly: 'Yearly',
  inbox: 'Inbox',
};

export const HORIZON_ORDER: Horizon[] = ['daily', 'weekly', 'monthly', 'half-yearly', 'yearly', 'inbox'];
