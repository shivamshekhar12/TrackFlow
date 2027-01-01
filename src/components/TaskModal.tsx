import { useState } from 'react';
import {
  Bell,
  Calendar,
  Flag,
  Link2,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import {
  createId,
  db,
  type Horizon,
  type Priority,
  type RecurringRule,
  type Subtask,
  type TaskItem,
} from '../db/database';
import {
  computeReminderAt,
  fromDateTimeLocalValue,
  getCurrentPeriodKey,
  HORIZON_LABELS,
  HORIZON_ORDER,
  toDateTimeLocalValue,
} from '../utils/dates';

interface TaskModalProps {
  task?: TaskItem;
  defaultHorizon: Horizon;
  defaultPeriodKey: string;
  defaultLeadMinutes: number;
  allTasks: TaskItem[];
  onClose: () => void;
}

const LEAD_OPTIONS = [
  { label: 'At due time', value: 0 },
  { label: '15 min before', value: 15 },
  { label: '30 min before', value: 30 },
  { label: '1 hour before', value: 60 },
  { label: '1 day before', value: 1440 },
  { label: 'No reminder', value: -1 },
];

export function TaskModal({
  task,
  defaultHorizon,
  defaultPeriodKey,
  defaultLeadMinutes,
  allTasks,
  onClose,
}: TaskModalProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [horizon, setHorizon] = useState<Horizon>(task?.horizon ?? defaultHorizon);
  const [periodKey, setPeriodKey] = useState(task?.periodKey ?? defaultPeriodKey);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [dueLocal, setDueLocal] = useState(toDateTimeLocalValue(task?.dueDate));
  const [leadMinutes, setLeadMinutes] = useState<number>(() => {
    if (task) {
      if (!task.reminderAt) return -1;
      return task.reminderLeadMinutes ?? defaultLeadMinutes;
    }
    return defaultLeadMinutes;
  });
  const [recurring, setRecurring] = useState<RecurringRule>(task?.recurring ?? 'none');
  const [parentGoalId, setParentGoalId] = useState(task?.parentGoalId ?? '');
  const [subtasks, setSubtasks] = useState<Subtask[]>(task?.subtasks ?? []);
  const [newSubtask, setNewSubtask] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const eligibleGoals = allTasks.filter((t) => {
    if (task && t.id === task.id) return false;
    if (horizon === 'daily' || horizon === 'weekly' || horizon === 'inbox') {
      return t.horizon === 'monthly' || t.horizon === 'half-yearly' || t.horizon === 'yearly';
    }
    if (horizon === 'monthly') {
      return t.horizon === 'half-yearly' || t.horizon === 'yearly';
    }
    if (horizon === 'half-yearly') {
      return t.horizon === 'yearly';
    }
    return false;
  });

  const handleHorizonChange = (next: Horizon) => {
    setHorizon(next);
    if (!task || task.horizon !== next) {
      setPeriodKey(getCurrentPeriodKey(next));
    }
    if (next === 'inbox' || next === 'half-yearly' || next === 'yearly') {
      if (recurring !== 'none') setRecurring('none');
    }
  };

  const addSubtask = () => {
    const trimmed = newSubtask.trim();
    if (!trimmed) return;
    setSubtasks((prev) => [...prev, { id: createId(), title: trimmed, completed: false }]);
    setNewSubtask('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim().slice(0, 500);
    if (!trimmed || saving) return;

    setSaving(true);
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const dueIso = fromDateTimeLocalValue(dueLocal);
    const reminderAt = dueIso && leadMinutes >= 0 ? computeReminderAt(dueIso, leadMinutes) : undefined;
    const finalPeriodKey = horizon === 'inbox' ? 'inbox' : periodKey || getCurrentPeriodKey(horizon);

    try {
      if (task) {
        const reminderChanged = reminderAt !== task.reminderAt;
        await db.tasks.update(task.id, {
          title: trimmed,
          notes: notes.trim().slice(0, 5000) || undefined,
          horizon,
          periodKey: finalPeriodKey,
          priority,
          dueDate: dueIso,
          reminderAt,
          reminderLeadMinutes: leadMinutes >= 0 ? leadMinutes : undefined,
          reminderFired: reminderAt ? (reminderChanged ? false : Boolean(task.reminderFired)) : undefined,
          recurring,
          parentGoalId: parentGoalId || undefined,
          subtasks,
          updatedAt: nowIso,
        });
      } else {
        await db.tasks.add({
          id: createId(),
          title: trimmed,
          notes: notes.trim().slice(0, 5000) || undefined,
          horizon,
          periodKey: finalPeriodKey,
          completed: false,
          priority,
          dueDate: dueIso,
          reminderAt,
          reminderLeadMinutes: leadMinutes >= 0 ? leadMinutes : undefined,
          reminderFired: reminderAt ? false : undefined,
          recurring,
          parentGoalId: parentGoalId || undefined,
          subtasks,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      onClose();
    } catch {
      setErrorMsg('Could not save task. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!task) return;
    try {
      await db.tasks.update(task.id, {
        deleted: true,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch {
      setErrorMsg('Could not delete task.');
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
            {task ? 'Edit Task' : 'New Task'}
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
          <div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              placeholder="What needs to be done?"
              autoFocus
              required
              className="w-full px-3.5 py-2.5 text-base font-medium rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={5000}
              placeholder="Optional notes..."
              rows={2}
              className="w-full px-3.5 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none"
            />
          </div>

          {/* Horizon & Priority */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Time Bucket
              </label>
              <select
                value={horizon}
                onChange={(e) => handleHorizonChange(e.target.value as Horizon)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {HORIZON_ORDER.map((h) => (
                  <option key={h} value={h}>
                    {HORIZON_LABELS[h]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                <Flag className="w-3.5 h-3.5" /> Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          {/* Due Date & Reminder */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                <Calendar className="w-3.5 h-3.5" /> Due Date &amp; Time
              </label>
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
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
                disabled={!dueLocal}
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

          {/* Recurring & Goal Link */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(horizon === 'daily' || horizon === 'weekly' || horizon === 'monthly') && (
              <div>
                <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  <Repeat className="w-3.5 h-3.5" /> Repeat
                </label>
                <select
                  value={recurring}
                  onChange={(e) => setRecurring(e.target.value as RecurringRule)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="none">Does not repeat</option>
                  {horizon === 'daily' && <option value="daily">Every day</option>}
                  {horizon === 'weekly' && <option value="weekly">Every week</option>}
                  {horizon === 'monthly' && <option value="monthly">Every month</option>}
                </select>
              </div>
            )}

            {eligibleGoals.length > 0 && (
              <div className={horizon === 'daily' || horizon === 'weekly' || horizon === 'monthly' ? '' : 'sm:col-span-2'}>
                <label className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  <Link2 className="w-3.5 h-3.5" /> Link to Big Goal
                </label>
                <select
                  value={parentGoalId}
                  onChange={(e) => setParentGoalId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">None</option>
                  {eligibleGoals.map((g) => (
                    <option key={g.id} value={g.id}>
                      [{HORIZON_LABELS[g.horizon]}] {g.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Subtasks */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Subtasks
            </label>
            <div className="space-y-2">
              {subtasks.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70"
                >
                  <input
                    type="checkbox"
                    checked={st.completed}
                    onChange={() =>
                      setSubtasks((prev) =>
                        prev.map((item) =>
                          item.id === st.id ? { ...item, completed: !item.completed } : item,
                        ),
                      )
                    }
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span
                    className={`flex-1 text-sm ${
                      st.completed ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {st.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubtasks((prev) => prev.filter((item) => item.id !== st.id))}
                    className="text-slate-400 hover:text-rose-500 transition-colors"
                    aria-label="Remove subtask"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSubtask}
                  onChange={(e) => setNewSubtask(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSubtask();
                    }
                  }}
                  placeholder="Add a step..."
                  className="flex-1 px-3 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={addSubtask}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium inline-flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-4 h-4" /> Add
                </button>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            {task ? (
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
                disabled={saving || !title.trim()}
                className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 shadow-sm shadow-indigo-500/20 transition-colors"
              >
                {task ? 'Save Changes' : 'Add Task'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
