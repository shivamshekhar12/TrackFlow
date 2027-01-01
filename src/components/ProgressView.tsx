import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  CheckCircle2,
  Flame,
  Minus,
  NotebookPen,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { db, type DailyReflection, type ReflectionMood, type TaskItem } from '../db/database';
import {
  buildDailySeries,
  buildHeatmapData,
  computePeriodComparison,
  computePeriodStats,
  computeStreaks,
  type TrendStatus,
} from '../utils/analytics';
import { getCurrentPeriodKey } from '../utils/dates';

interface ProgressViewProps {
  tasks: TaskItem[];
  reflections: DailyReflection[];
}

const TREND_CONFIG: Record<
  TrendStatus,
  { label: string; className: string; icon: typeof TrendingUp }
> = {
  improving: {
    label: 'Improving',
    className: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
    icon: TrendingUp,
  },
  steady: {
    label: 'Steady',
    className: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
    icon: Minus,
  },
  decreasing: {
    label: 'Decreasing',
    className: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
    icon: TrendingDown,
  },
};

const MOODS: { value: ReflectionMood; emoji: string; label: string }[] = [
  { value: 'great', emoji: '🔥', label: 'Great' },
  { value: 'good', emoji: '😊', label: 'Good' },
  { value: 'okay', emoji: '😐', label: 'Okay' },
  { value: 'tough', emoji: '😓', label: 'Tough' },
];

const HEATMAP_LEVELS: Record<number, string> = {
  0: 'bg-slate-100 dark:bg-slate-800/80',
  1: 'bg-emerald-200 dark:bg-emerald-900/80',
  2: 'bg-emerald-400 dark:bg-emerald-700',
  3: 'bg-emerald-500 dark:bg-emerald-500',
  4: 'bg-emerald-700 dark:bg-emerald-400',
};

export function ProgressView({ tasks, reflections }: ProgressViewProps) {
  const [range, setRange] = useState<7 | 30>(7);
  const todayKey = getCurrentPeriodKey('daily');
  const existingReflection = reflections.find((r) => r.dateKey === todayKey);

  const [note, setNote] = useState(existingReflection?.note ?? '');
  const [mood, setMood] = useState<ReflectionMood | undefined>(existingReflection?.mood);
  const [savedNotice, setSavedNotice] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setNote(existingReflection?.note ?? '');
    setMood(existingReflection?.mood);
  }, [existingReflection?.note, existingReflection?.mood, todayKey]);

  const dailyComp = useMemo(
    () => computePeriodComparison(tasks, 'daily', 'Today', 'vs Yesterday'),
    [tasks],
  );
  const weeklyComp = useMemo(
    () => computePeriodComparison(tasks, 'weekly', 'This Week', 'vs Last Week'),
    [tasks],
  );
  const monthlyComp = useMemo(
    () => computePeriodComparison(tasks, 'monthly', 'This Month', 'vs Last Month'),
    [tasks],
  );

  const halfYearStats = useMemo(
    () => computePeriodStats(tasks, 'half-yearly', getCurrentPeriodKey('half-yearly')),
    [tasks],
  );
  const yearStats = useMemo(
    () => computePeriodStats(tasks, 'yearly', getCurrentPeriodKey('yearly')),
    [tasks],
  );

  const streaks = useMemo(() => computeStreaks(tasks), [tasks]);
  const chartData = useMemo(() => buildDailySeries(tasks, range), [tasks, range]);
  const heatmap = useMemo(() => buildHeatmapData(tasks, 12), [tasks]);

  const saveReflection = async (nextMood: ReflectionMood | undefined = mood, nextNote = note) => {
    await db.dailyReflections.put({
      dateKey: todayKey,
      note: nextNote.trim().slice(0, 2000),
      mood: nextMood,
      updatedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setSavedNotice(false);
      noticeTimerRef.current = null;
    }, 1800);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Progress &amp; Insights
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Compare your output across days, weeks, and months to see if you&apos;re improving.
        </p>
      </div>

      {/* Period Comparison Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[dailyComp, weeklyComp, monthlyComp].map((comp) => {
          const meta = TREND_CONFIG[comp.trend];
          const Icon = meta.icon;
          return (
            <div
              key={comp.horizon}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {comp.label}
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    {comp.compareLabel}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${meta.className}`}
                >
                  <Icon className="w-3 h-3" /> {meta.label}
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {comp.currentRate}%
                </span>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    comp.delta > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : comp.delta < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {comp.delta > 0 ? `+${comp.delta}%` : `${comp.delta}%`}
                </span>
              </div>

              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${comp.currentRate}%` }}
                />
              </div>

              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Done: <strong className="text-slate-700 dark:text-slate-200">{comp.currentDone}/{comp.currentTotal}</strong>
                <span className="mx-1.5">·</span>
                Prev: {comp.previousDone}/{comp.previousTotal} ({comp.previousRate}%)
              </p>
            </div>
          );
        })}
      </div>

      {/* Streaks + Half-Year & Year Goals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs grid grid-cols-3 gap-2">
          <div className="text-center p-2 rounded-xl bg-amber-50 dark:bg-amber-950/30">
            <Flame className="w-5 h-5 text-amber-500 mx-auto mb-1" />
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {streaks.currentStreak}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Current Streak
            </p>
          </div>
          <div className="text-center p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/30">
            <Award className="w-5 h-5 text-indigo-500 mx-auto mb-1" />
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {streaks.bestStreak}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Best Streak
            </p>
          </div>
          <div className="text-center p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-1" />
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {streaks.totalCompleted}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total Done
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Long-Term Goal Completion
          </h3>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                Half-Yearly ({getCurrentPeriodKey('half-yearly')})
              </span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {halfYearStats.done}/{halfYearStats.total} ({halfYearStats.rate}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-violet-500 transition-all duration-300"
                style={{ width: `${halfYearStats.rate}%` }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                Yearly ({getCurrentPeriodKey('yearly')})
              </span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {yearStats.done}/{yearStats.total} ({yearStats.rate}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${yearStats.rate}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Completion Trend Chart */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Daily Completion Rate
          </h3>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
            {([7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRange(days)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  range === days
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {days}D
              </button>
            ))}
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.2)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                interval={range === 30 ? 4 : 0}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                cursor={{ fill: 'rgba(99,102,241,0.08)' }}
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '12px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
                formatter={(value, _name, item) => {
                  const p = item.payload as { done: number; total: number };
                  return [`${value}% (${p.done}/${p.total} tasks)`, 'Completed'];
                }}
              />
              <Bar dataKey="rate" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 12-Week Consistency Heatmap */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            12-Week Consistency
          </h3>
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <span>Less</span>
            {[0, 1, 2, 3, 4].map((lv) => (
              <span key={lv} className={`w-2.5 h-2.5 rounded-[3px] ${HEATMAP_LEVELS[lv]}`} />
            ))}
            <span>More</span>
          </div>
        </div>

        <div className="overflow-x-auto no-scrollbar">
          <div className="grid grid-flow-col grid-rows-7 gap-1.5 min-w-[300px]">
            {heatmap.map((cell) => (
              <div
                key={cell.dateKey}
                title={`${cell.label}: ${cell.done} completed`}
                className={`w-4 h-4 sm:w-5 sm:h-5 rounded-[4px] ${HEATMAP_LEVELS[cell.level]} transition-colors`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Daily Reflection Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <NotebookPen className="w-4 h-4 text-indigo-500" /> Today&apos;s Quick Reflection
          </h3>
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Saved
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {MOODS.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => {
                setMood(m.value);
                void saveReflection(m.value, note);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                mood === m.value
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 text-indigo-700 dark:text-indigo-300'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>{m.emoji}</span> {m.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void saveReflection(mood, note);
              }
            }}
            maxLength={2000}
            placeholder="1 line about today — what went well or what to improve?"
            className="flex-1 px-3.5 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => void saveReflection(mood, note)}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
