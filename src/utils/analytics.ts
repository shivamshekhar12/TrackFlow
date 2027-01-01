import { format, subDays } from 'date-fns';
import type { Horizon, TaskItem } from '../db/database';
import { getCurrentPeriodKey, getPeriodKey, shiftPeriodKey } from './dates';

export type TrendStatus = 'improving' | 'steady' | 'decreasing';

export interface PeriodComparison {
  horizon: Horizon;
  label: string;
  compareLabel: string;
  currentDone: number;
  currentTotal: number;
  currentRate: number;
  previousDone: number;
  previousTotal: number;
  previousRate: number;
  delta: number;
  trend: TrendStatus;
}

function localDateKeyFromIso(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return getPeriodKey('daily', d);
}

export function computePeriodStats(tasks: TaskItem[], horizon: Horizon, periodKey: string) {
  let total = 0;
  let done = 0;
  for (const t of tasks) {
    if (t.deleted || t.horizon !== horizon || t.periodKey !== periodKey) continue;
    total += 1;
    if (t.completed) done += 1;
  }
  const rate = total === 0 ? 0 : Math.round((done / total) * 100);
  return { done, total, rate };
}

export function computePeriodComparison(
  tasks: TaskItem[],
  horizon: 'daily' | 'weekly' | 'monthly',
  label: string,
  compareLabel: string,
): PeriodComparison {
  const currentKey = getCurrentPeriodKey(horizon);
  const previousKey = shiftPeriodKey(horizon, currentKey, -1);
  const cur = computePeriodStats(tasks, horizon, currentKey);
  const prev = computePeriodStats(tasks, horizon, previousKey);

  const delta = cur.rate - prev.rate;
  let trend: TrendStatus = 'steady';
  if (cur.total === 0 && prev.total === 0) {
    trend = 'steady';
  } else if (delta > 0 || (cur.done > prev.done && prev.total === 0)) {
    trend = 'improving';
  } else if (delta < 0) {
    trend = 'decreasing';
  } else if (cur.done > prev.done) {
    trend = 'improving';
  } else if (cur.done < prev.done) {
    trend = 'decreasing';
  }

  return {
    horizon,
    label,
    compareLabel,
    currentDone: cur.done,
    currentTotal: cur.total,
    currentRate: cur.rate,
    previousDone: prev.done,
    previousTotal: prev.total,
    previousRate: prev.rate,
    delta,
    trend,
  };
}

export interface DailySeriesPoint {
  dateKey: string;
  label: string;
  done: number;
  total: number;
  rate: number;
}

export function buildDailySeries(tasks: TaskItem[], days: number): DailySeriesPoint[] {
  const byDay = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    if (t.deleted || t.horizon !== 'daily') continue;
    const entry = byDay.get(t.periodKey) ?? { done: 0, total: 0 };
    entry.total += 1;
    if (t.completed) entry.done += 1;
    byDay.set(t.periodKey, entry);
  }

  const today = new Date();
  const points: DailySeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = subDays(today, i);
    const key = getPeriodKey('daily', d);
    const stats = byDay.get(key) ?? { done: 0, total: 0 };
    points.push({
      dateKey: key,
      label: days <= 7 ? format(d, 'EEE') : format(d, 'd MMM'),
      done: stats.done,
      total: stats.total,
      rate: stats.total === 0 ? 0 : Math.round((stats.done / stats.total) * 100),
    });
  }
  return points;
}

export interface HeatmapCell {
  dateKey: string;
  label: string;
  done: number;
  total: number;
  rate: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildHeatmapData(tasks: TaskItem[], weeks = 12): HeatmapCell[] {
  const dailyMap = new Map<string, { done: number; total: number }>();
  const extraMap = new Map<string, number>();

  for (const t of tasks) {
    if (t.deleted) continue;
    if (t.horizon === 'daily') {
      const entry = dailyMap.get(t.periodKey) ?? { done: 0, total: 0 };
      entry.total += 1;
      if (t.completed) entry.done += 1;
      dailyMap.set(t.periodKey, entry);
    } else if (t.completed && t.completedAt) {
      const localKey = localDateKeyFromIso(t.completedAt);
      if (localKey) extraMap.set(localKey, (extraMap.get(localKey) ?? 0) + 1);
    }
  }

  const totalDays = weeks * 7;
  const today = new Date();
  const cells: HeatmapCell[] = [];

  for (let i = totalDays - 1; i >= 0; i--) {
    const d = subDays(today, i);
    const key = getPeriodKey('daily', d);
    const stats = dailyMap.get(key) ?? { done: 0, total: 0 };
    const extra = extraMap.get(key) ?? 0;
    const rate = stats.total === 0 ? 0 : Math.round((stats.done / stats.total) * 100);
    const activity = stats.done + extra;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (activity >= 5 || (stats.total >= 3 && rate === 100)) level = 4;
    else if (activity >= 3 || (stats.total > 0 && rate >= 75)) level = 3;
    else if (activity >= 2 || (stats.total > 0 && rate >= 40)) level = 2;
    else if (activity >= 1) level = 1;

    cells.push({
      dateKey: key,
      label: format(d, 'EEE, d MMM'),
      done: activity,
      total: stats.total + extra,
      rate,
      level,
    });
  }

  return cells;
}

export function computeStreaks(tasks: TaskItem[]): {
  currentStreak: number;
  bestStreak: number;
  totalCompleted: number;
} {
  const completedDates = new Set<string>();
  let totalCompleted = 0;

  for (const t of tasks) {
    if (t.deleted || !t.completed) continue;
    totalCompleted += 1;
    if (t.horizon === 'daily') {
      completedDates.add(t.periodKey);
    } else if (t.completedAt) {
      const localKey = localDateKeyFromIso(t.completedAt);
      if (localKey) completedDates.add(localKey);
    }
  }

  let currentStreak = 0;
  const today = new Date();
  let cursor = completedDates.has(format(today, 'yyyy-MM-dd')) ? today : subDays(today, 1);
  while (completedDates.has(format(cursor, 'yyyy-MM-dd'))) {
    currentStreak += 1;
    cursor = subDays(cursor, 1);
  }

  const sorted = Array.from(completedDates).sort();
  let bestStreak = 0;
  let run = 0;
  let prevTime: number | null = null;
  for (const dateKey of sorted) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const time = new Date(y, (m || 1) - 1, d || 1).getTime();
    run = prevTime !== null && Math.round((time - prevTime) / 86_400_000) === 1 ? run + 1 : 1;
    if (run > bestStreak) bestStreak = run;
    prevTime = time;
  }

  return { currentStreak, bestStreak, totalCompleted };
}

export function computeGoalProgress(
  goal: TaskItem,
  allTasks: TaskItem[],
): { done: number; total: number; rate: number } | null {
  let total = 0;
  let done = 0;
  for (const t of allTasks) {
    if (t.deleted || t.parentGoalId !== goal.id) continue;
    total += 1;
    if (t.completed) done += 1;
  }
  if (total === 0) return null;
  return { done, total, rate: Math.round((done / total) * 100) };
}
