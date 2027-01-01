import type { Horizon, Priority, RecurringRule, TaskItem } from '../db/database';
import { computeReminderAt, getCurrentPeriodKey, getPeriodKey } from './dates';
import { matchTaskByQuery, type VoiceAction } from './voiceParser';

const VALID_HORIZONS = new Set<Horizon>([
  'inbox',
  'daily',
  'weekly',
  'monthly',
  'half-yearly',
  'yearly',
]);
const VALID_PRIORITIES = new Set<Priority>(['low', 'medium', 'high']);
const VALID_RECURRING = new Set<RecurringRule>(['none', 'daily', 'weekly', 'monthly']);
const ALLOWED_GEMINI_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.0-flash']);
const PERIOD_KEY_RE = /^(?:inbox|\d{4}-\d{2}-\d{2}|\d{4}-W\d{2}|\d{4}-\d{2}|\d{4}-H[12]|\d{4})$/;

interface GeminiRawAction {
  type?: string;
  title?: string;
  horizon?: string;
  periodKey?: string;
  priority?: string;
  dueDate?: string;
  recurring?: string;
  query?: string;
  matchedTaskId?: string;
}

export async function parseVoiceCommandGemini(params: {
  rawText: string;
  apiKey: string;
  model: string;
  existingTasks: TaskItem[];
  defaultHorizon: Horizon;
  defaultLeadMinutes: number;
}): Promise<VoiceAction[]> {
  const { rawText, apiKey, model, existingTasks, defaultHorizon, defaultLeadMinutes } = params;
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Add your Gemini API key in Settings to use Smart AI Voice.');
  }

  const safeText = rawText.trim().slice(0, 1000);
  if (!safeText) return [];

  const safeModel = ALLOWED_GEMINI_MODELS.has(model) ? model : 'gemini-2.5-flash';
  const activeTasks = existingTasks.filter((t) => !t.deleted);

  const now = new Date();
  const compactTasks = activeTasks
    .slice()
    .sort((a, b) => Number(a.completed) - Number(b.completed))
    .slice(0, 40)
    .map((t) => ({
      id: t.id,
      title: t.title.slice(0, 120),
      horizon: t.horizon,
      completed: t.completed,
    }));

  const prompt = [
    `You are a task command parser for a personal tracker app.`,
    `Current local date/time: ${now.toString()} (ISO: ${now.toISOString()}).`,
    `Default horizon when unspecified: "${defaultHorizon}".`,
    `Existing tasks JSON: ${JSON.stringify(compactTasks)}`,
    `User voice transcript: ${JSON.stringify(safeText)}`,
    ``,
    `Return ONLY valid JSON of shape: { "actions": [ ... ] }.`,
    `Each action must be one of:`,
    `1. { "type": "add_task", "title": string, "horizon": "inbox"|"daily"|"weekly"|"monthly"|"half-yearly"|"yearly", "priority": "low"|"medium"|"high", "dueDate": ISO8601 string or null, "recurring": "none"|"daily"|"weekly"|"monthly" }`,
    `2. { "type": "complete_task", "query": string, "matchedTaskId": existing task id or null }`,
    `3. { "type": "uncomplete_task", "query": string, "matchedTaskId": existing task id or null }`,
    `Rules:`,
    `- Extract ALL separate actions from the transcript.`,
    `- Keep task titles concise and clean (strip words like "add", "remind me to", "to daily").`,
    `- If a time like "before 5 pm" or "tomorrow at 4 pm" is mentioned, convert to an exact ISO8601 dueDate string relative to the current local date/time.`,
    `- When completing/uncompleting a task, match it to the best existing task id if possible.`,
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    safeModel,
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': trimmedKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(
      response.status === 400 || response.status === 403
        ? 'Invalid Gemini API key or model access denied.'
        : response.status === 429
          ? 'Gemini rate limit reached. Please try again shortly.'
          : `Gemini API request failed (status ${response.status}).`,
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJsonText) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = JSON.parse(rawJsonText) as { actions?: GeminiRawAction[] };
  if (!Array.isArray(parsed.actions)) {
    throw new Error('Unexpected Gemini response format.');
  }

  const taskById = new Map(activeTasks.map((t) => [t.id, t]));
  const normalized: VoiceAction[] = [];

  for (const item of parsed.actions.slice(0, 20)) {
    if (item.type === 'add_task' && item.title?.trim()) {
      const horizon: Horizon =
        item.horizon && VALID_HORIZONS.has(item.horizon as Horizon)
          ? (item.horizon as Horizon)
          : defaultHorizon;
      const priority: Priority =
        item.priority && VALID_PRIORITIES.has(item.priority as Priority)
          ? (item.priority as Priority)
          : 'medium';
      const recurring: RecurringRule =
        item.recurring && VALID_RECURRING.has(item.recurring as RecurringRule)
          ? (item.recurring as RecurringRule)
          : 'none';

      let dueDate: string | undefined;
      if (item.dueDate) {
        const d = new Date(item.dueDate);
        if (!Number.isNaN(d.getTime())) dueDate = d.toISOString();
      }

      const explicitKey = item.periodKey?.trim();
      const periodKey =
        explicitKey && PERIOD_KEY_RE.test(explicitKey)
          ? explicitKey
          : horizon === 'daily' && dueDate
            ? getPeriodKey('daily', new Date(dueDate))
            : getCurrentPeriodKey(horizon);

      normalized.push({
        type: 'add_task',
        title: item.title.trim().slice(0, 200),
        horizon,
        periodKey,
        priority,
        dueDate,
        reminderAt: dueDate ? computeReminderAt(dueDate, defaultLeadMinutes) : undefined,
        recurring,
      });
    } else if (item.type === 'complete_task' || item.type === 'uncomplete_task') {
      const query = (item.query ?? '').trim().slice(0, 200);
      const preferIncomplete = item.type === 'complete_task';
      const verified =
        item.matchedTaskId && taskById.has(item.matchedTaskId)
          ? taskById.get(item.matchedTaskId)
          : matchTaskByQuery(query, activeTasks, preferIncomplete);

      if (query || verified) {
        normalized.push({
          type: item.type,
          query: query || verified?.title || '',
          matchedTaskId: verified?.id,
          matchedTitle: verified?.title,
        });
      }
    }
  }

  return normalized;
}
