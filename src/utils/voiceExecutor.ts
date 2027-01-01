import { createId, db } from '../db/database';
import type { VoiceAction } from './voiceParser';

export interface VoiceExecutionResult {
  summary: string;
  count: number;
  undo: () => Promise<void>;
}

export async function executeVoiceActions(
  actions: VoiceAction[],
  defaultLeadMinutes: number,
): Promise<VoiceExecutionResult> {
  const nowIso = new Date().toISOString();
  const createdIds: string[] = [];
  const revertedTasks: Array<{ id: string; completed: boolean; completedAt?: string }> = [];

  let addedCount = 0;
  let completedCount = 0;
  let reopenedCount = 0;

  await db.transaction('rw', db.tasks, async () => {
    for (const action of actions) {
      if (action.type === 'add_task') {
        const id = createId();
        await db.tasks.add({
          id,
          title: action.title.slice(0, 500),
          horizon: action.horizon,
          periodKey: action.periodKey,
          completed: false,
          priority: action.priority,
          dueDate: action.dueDate,
          reminderAt: action.reminderAt,
          reminderLeadMinutes: action.dueDate ? defaultLeadMinutes : undefined,
          reminderFired: action.reminderAt ? false : undefined,
          recurring: action.recurring,
          subtasks: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        createdIds.push(id);
        addedCount += 1;
      } else if (action.type === 'complete_task' && action.matchedTaskId) {
        const existing = await db.tasks.get(action.matchedTaskId);
        if (!existing || existing.deleted) continue;
        revertedTasks.push({
          id: existing.id,
          completed: existing.completed,
          completedAt: existing.completedAt,
        });
        await db.tasks.update(existing.id, {
          completed: true,
          completedAt: nowIso,
          updatedAt: nowIso,
        });
        completedCount += 1;
      } else if (action.type === 'uncomplete_task' && action.matchedTaskId) {
        const existing = await db.tasks.get(action.matchedTaskId);
        if (!existing || existing.deleted) continue;
        revertedTasks.push({
          id: existing.id,
          completed: existing.completed,
          completedAt: existing.completedAt,
        });
        await db.tasks.update(existing.id, {
          completed: false,
          completedAt: undefined,
          updatedAt: nowIso,
        });
        reopenedCount += 1;
      }
    }
  });

  const parts: string[] = [];
  if (addedCount > 0) parts.push(`added ${addedCount} ${addedCount === 1 ? 'task' : 'tasks'}`);
  if (completedCount > 0) parts.push(`completed ${completedCount}`);
  if (reopenedCount > 0) parts.push(`reopened ${reopenedCount}`);

  const total = addedCount + completedCount + reopenedCount;
  const summary =
    parts.length > 0 ? `Voice: ${parts.join(', ')}` : 'No matching tasks were changed';

  // Soft-delete created tasks on undo so Cloud Sync tombstones prevent resurrection.
  const undo = async () => {
    const undoIso = new Date().toISOString();
    await db.transaction('rw', db.tasks, async () => {
      for (const id of createdIds) {
        await db.tasks.update(id, { deleted: true, updatedAt: undoIso });
      }
      for (const prev of revertedTasks) {
        await db.tasks.update(prev.id, {
          completed: prev.completed,
          completedAt: prev.completedAt,
          updatedAt: undoIso,
        });
      }
    });
  };

  return { summary, count: total, undo };
}
