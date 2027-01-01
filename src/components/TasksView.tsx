import { useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Bell,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Link2,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
} from 'lucide-react';
import { createId, db, type Horizon, type Priority, type TaskItem } from '../db/database';
import { computeGoalProgress } from '../utils/analytics';
import {
  formatDueBadge,
  formatPeriodLabel,
  getCurrentPeriodKey,
  HORIZON_LABELS,
  HORIZON_ORDER,
  shiftPeriodKey,
} from '../utils/dates';
import { getYesterdayUnfinishedDaily, rolloverTasksToToday } from '../utils/recurring';

interface TasksViewProps {
  tasks: TaskItem[];
  activeHorizon: Horizon;
  onHorizonChange: (horizon: Horizon) => void;
  periodKey: string;
  onPeriodKeyChange: (key: string) => void;
  onEditTask: (task: TaskItem) => void;
}

const PRIORITY_STYLES: Record<Priority, string> = {
  high: 'bg-rose-500',
  medium: 'bg-amber-400',
  low: 'bg-slate-300 dark:bg-slate-600',
};

export function TasksView({
  tasks,
  activeHorizon,
  onHorizonChange,
  periodKey,
  onPeriodKeyChange,
  onEditTask,
}: TasksViewProps) {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  const [showCompleted, setShowCompleted] = useState(true);
  const [movingRollover, setMovingRollover] = useState(false);

  const currentKey = getCurrentPeriodKey(activeHorizon);
  const isCurrentPeriod = periodKey === currentKey;

  const taskMap = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) map.set(t.id, t);
    return map;
  }, [tasks]);

  const yesterdayUnfinished = useMemo(() => getYesterdayUnfinishedDaily(tasks), [tasks]);

  const visibleTasks = useMemo(() => {
    const list = tasks.filter(
      (t) => t.horizon === activeHorizon && (activeHorizon === 'inbox' || t.periodKey === periodKey),
    );
    const weight: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
    return list.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (weight[a.priority] !== weight[b.priority]) return weight[a.priority] - weight[b.priority];
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [tasks, activeHorizon, periodKey]);

  const totalCount = visibleTasks.length;
  const completedCount = visibleTasks.filter((t) => t.completed).length;
  const completionPct = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  const filteredTasks = showCompleted ? visibleTasks : visibleTasks.filter((t) => !t.completed);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;
    const nowIso = new Date().toISOString();
    await db.tasks.add({
      id: createId(),
      title: trimmed,
      horizon: activeHorizon,
      periodKey: activeHorizon === 'inbox' ? 'inbox' : periodKey,
      completed: false,
      priority: quickPriority,
      recurring: 'none',
      subtasks: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setQuickTitle('');
  };

  const toggleTask = async (task: TaskItem) => {
    const nextDone = !task.completed;
    const nowIso = new Date().toISOString();
    await db.tasks.update(task.id, {
      completed: nextDone,
      completedAt: nextDone ? nowIso : undefined,
      updatedAt: nowIso,
    });
  };

  const toggleSubtask = async (task: TaskItem, subtaskId: string) => {
    const updated = task.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, completed: !s.completed } : s,
    );
    await db.tasks.update(task.id, {
      subtasks: updated,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRollover = async () => {
    if (movingRollover || yesterdayUnfinished.length === 0) return;
    setMovingRollover(true);
    try {
      await rolloverTasksToToday(yesterdayUnfinished);
    } finally {
      setMovingRollover(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Horizon Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
        {HORIZON_ORDER.map((h) => {
          const active = activeHorizon === h;
          const hKey = getCurrentPeriodKey(h);
          const pending = tasks.filter(
            (t) => t.horizon === h && (h === 'inbox' || t.periodKey === hKey) && !t.completed,
          ).length;

          return (
            <button
              key={h}
              type="button"
              onClick={() => onHorizonChange(h)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-medium transition-all ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/25'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>{HORIZON_LABELS[h]}</span>
              {pending > 0 && (
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.2 rounded-full ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {pending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Period Header & Progress Strip */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {activeHorizon !== 'inbox' && (
              <button
                type="button"
                onClick={() => onPeriodKeyChange(shiftPeriodKey(activeHorizon, periodKey, -1))}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Previous period"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {formatPeriodLabel(activeHorizon, periodKey)}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {totalCount === 0
                  ? 'No tasks yet'
                  : `${completedCount} of ${totalCount} completed`}
              </p>
            </div>
            {activeHorizon !== 'inbox' && (
              <button
                type="button"
                onClick={() => onPeriodKeyChange(shiftPeriodKey(activeHorizon, periodKey, 1))}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Next period"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeHorizon !== 'inbox' && !isCurrentPeriod && (
              <button
                type="button"
                onClick={() => onPeriodKeyChange(currentKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
              >
                <RotateCcw className="w-3 h-3" /> Current
              </button>
            )}
            <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
              {completionPct}%
            </span>
          </div>
        </div>

        <div className="mt-3 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
            style={{ width: `${completionPct}%` }}
          />
        </div>
      </div>

      {/* Yesterday Carry-over Banner */}
      {activeHorizon === 'daily' && isCurrentPeriod && yesterdayUnfinished.length > 0 && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
              {yesterdayUnfinished.length} unfinished {yesterdayUnfinished.length === 1 ? 'task' : 'tasks'} from yesterday
            </p>
            <p className="text-xs text-amber-700/80 dark:text-amber-300/80 truncate">
              Carry them into today in one tap so nothing slips.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRollover}
            disabled={movingRollover}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white transition-colors disabled:opacity-60"
          >
            <ArrowRightCircle className="w-3.5 h-3.5" /> Move to Today
          </button>
        </div>
      )}

      {/* Inline Quick Add */}
      <form
        onSubmit={handleQuickAdd}
        className="flex items-center gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2 shadow-xs focus-within:ring-2 focus-within:ring-indigo-500/40"
      >
        <input
          type="text"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder={`Add a ${HORIZON_LABELS[activeHorizon].toLowerCase()} task...`}
          className="flex-1 bg-transparent px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />
        <select
          value={quickPriority}
          onChange={(e) => setQuickPriority(e.target.value as Priority)}
          aria-label="Task priority"
          className="hidden sm:block px-2 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-0 focus:outline-none"
        >
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <button
          type="submit"
          disabled={!quickTitle.trim()}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add</span>
        </button>
      </form>

      {/* Filter Toggle when completed tasks exist */}
      {completedCount > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
          >
            {showCompleted ? 'Hide completed' : `Show completed (${completedCount})`}
          </button>
        </div>
      )}

      {/* Task List */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 p-10 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {totalCount === 0
              ? `No ${HORIZON_LABELS[activeHorizon].toLowerCase()} tasks yet.`
              : 'All tasks are done! Nice work.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {totalCount === 0
              ? 'Type above to add quickly, or tap + to add a deadline, reminder, or subtasks.'
              : 'Toggle "Show completed" above to review them.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTasks.map((task) => {
            const dueBadge = formatDueBadge(task.dueDate);
            const parentGoal = task.parentGoalId ? taskMap.get(task.parentGoalId) : undefined;
            const childProgress =
              task.horizon === 'monthly' || task.horizon === 'half-yearly' || task.horizon === 'yearly'
                ? computeGoalProgress(task, tasks)
                : null;
            const subDone = task.subtasks.filter((s) => s.completed).length;

            return (
              <div
                key={task.id}
                className={`group rounded-2xl bg-white dark:bg-slate-900 border transition-all p-3.5 shadow-xs ${
                  task.completed
                    ? 'border-slate-200/60 dark:border-slate-800/70 opacity-75'
                    : 'border-slate-200/90 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleTask(task)}
                    aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                    className={`mt-0.5 shrink-0 w-5.5 h-5.5 rounded-full border-2 flex items-center justify-center transition-all ${
                      task.completed
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-slate-300 dark:border-slate-600 hover:border-indigo-500'
                    }`}
                  >
                    {task.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`shrink-0 w-2 h-2 rounded-full ${PRIORITY_STYLES[task.priority]}`}
                          title={`${task.priority} priority`}
                        />
                        <p
                          className={`text-sm font-medium leading-snug break-words ${
                            task.completed
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {task.title}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        aria-label="Edit task"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {task.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                        {task.notes}
                      </p>
                    )}

                    {/* Meta Badges */}
                    {(dueBadge || task.reminderAt || task.recurring !== 'none' || parentGoal || task.subtasks.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {dueBadge && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                              !task.completed && dueBadge.isOverdue
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                                : dueBadge.isToday
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <CalendarClock className="w-3 h-3" /> {dueBadge.text}
                          </span>
                        )}

                        {task.reminderAt && !task.completed && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                            <Bell className="w-3 h-3" /> Reminder set
                          </span>
                        )}

                        {task.recurring !== 'none' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 capitalize">
                            <Repeat className="w-3 h-3" /> {task.recurring}
                          </span>
                        )}

                        {parentGoal && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 max-w-[200px] truncate">
                            <Link2 className="w-3 h-3 shrink-0" />
                            <span className="truncate">{parentGoal.title}</span>
                          </span>
                        )}

                        {task.subtasks.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {subDone}/{task.subtasks.length} steps
                          </span>
                        )}
                      </div>
                    )}

                    {/* Auto progress bar for big goals with linked child tasks */}
                    {childProgress && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          <span>Linked tasks progress</span>
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            {childProgress.done}/{childProgress.total} ({childProgress.rate}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                            style={{ width: `${childProgress.rate}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Inline subtasks */}
                    {task.subtasks.length > 0 && !task.completed && (
                      <div className="mt-2.5 space-y-1">
                        {task.subtasks.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => toggleSubtask(task, st.id)}
                            className="w-full flex items-center gap-2 text-left py-0.5 text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                st.completed
                                  ? 'bg-emerald-500 border-emerald-500 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {st.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span className={st.completed ? 'line-through text-slate-400' : ''}>
                              {st.title}
                            </span>
                          </button>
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
