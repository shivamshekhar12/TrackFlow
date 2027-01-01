import { createId, db, type TaskItem } from '../db/database';
import { getCurrentPeriodKey, shiftPeriodKey } from './dates';

let syncInFlight: Promise<number> | null = null;

/**
 * Ensures recurring tasks (`daily`, `weekly`, `monthly`) automatically populate
 * in the current period without duplicating or resurrecting deleted templates.
 */
export function syncRecurringTasks(): Promise<number> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSyncRecurring().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function runSyncRecurring(): Promise<number> {
  return db.transaction('rw', db.tasks, async () => {
    const existingAll = await db.tasks.toArray();
    const activeTemplates = existingAll
      .filter((t) => !t.deleted && t.recurring !== 'none')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    if (activeTemplates.length === 0) return 0;

    const toCreate: TaskItem[] = [];
    const seenSources = new Set<string>();

    for (const task of activeTemplates) {
      if (task.horizon !== 'daily' && task.horizon !== 'weekly' && task.horizon !== 'monthly') continue;
      const sourceId = task.recurringSourceId ?? task.id;
      const currentKey = getCurrentPeriodKey(task.horizon);
      const dedupeKey = `${sourceId}::${task.horizon}::${currentKey}`;

      if (seenSources.has(dedupeKey)) continue;
      seenSources.add(dedupeKey);

      // Keep soft-deleted check inclusive for currentKey so deleting today's instance won't respawn today.
      const exists = existingAll.some(
        (t) =>
          t.horizon === task.horizon &&
          t.periodKey === currentKey &&
          (t.id === sourceId || t.recurringSourceId === sourceId),
      );

      if (!exists) {
        const now = new Date().toISOString();
        toCreate.push({
          id: createId(),
          title: task.title,
          notes: task.notes,
          horizon: task.horizon,
          periodKey: currentKey,
          completed: false,
          priority: task.priority,
          recurring: task.recurring,
          recurringSourceId: sourceId,
          parentGoalId: task.parentGoalId,
          subtasks: task.subtasks.map((s) => ({ ...s, id: createId(), completed: false })),
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    if (toCreate.length > 0) {
      await db.tasks.bulkAdd(toCreate);
    }
    return toCreate.length;
  });
}

export function getYesterdayUnfinishedDaily(tasks: TaskItem[]): TaskItem[] {
  const todayKey = getCurrentPeriodKey('daily');
  const yesterdayKey = shiftPeriodKey('daily', todayKey, -1);
  return tasks.filter(
    (t) => !t.deleted && t.horizon === 'daily' && t.periodKey === yesterdayKey && !t.completed,
  );
}

export async function rolloverTasksToToday(tasksToMove: TaskItem[]): Promise<number> {
  const todayKey = getCurrentPeriodKey('daily');
  const now = new Date().toISOString();
  let count = 0;

  await db.transaction('rw', db.tasks, async () => {
    for (const task of tasksToMove) {
      if (task.deleted) continue;
      if (task.recurring !== 'none') {
        const sourceId = task.recurringSourceId ?? task.id;
        const already = await db.tasks
          .where('periodKey')
          .equals(todayKey)
          .filter((t) => !t.deleted && (t.recurringSourceId === sourceId || t.id === sourceId))
          .first();
        if (already) continue;
      }
      await db.tasks.update(task.id, {
        periodKey: todayKey,
        updatedAt: now,
      });
      count += 1;
    }
  });

  return count;
}
