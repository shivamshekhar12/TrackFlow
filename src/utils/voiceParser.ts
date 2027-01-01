import { addDays, addHours, addMinutes } from 'date-fns';
import type { Horizon, Priority, RecurringRule, TaskItem } from '../db/database';
import { computeReminderAt, getCurrentPeriodKey, getPeriodKey } from './dates';

export type VoiceAction =
  | {
      type: 'add_task';
      title: string;
      horizon: Horizon;
      periodKey: string;
      priority: Priority;
      dueDate?: string;
      reminderAt?: string;
      recurring: RecurringRule;
    }
  | {
      type: 'complete_task';
      query: string;
      matchedTaskId?: string;
      matchedTitle?: string;
    }
  | {
      type: 'uncomplete_task';
      query: string;
      matchedTaskId?: string;
      matchedTitle?: string;
    };

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'my',
  'to',
  'for',
  'of',
  'on',
  'in',
  'at',
  'as',
  'it',
  'task',
  'tasks',
  'done',
  'completed',
  'complete',
  'finished',
  'finish',
  'please',
  'today',
  'daily',
  'weekly',
  'monthly',
]);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

export function matchTaskByQuery(
  query: string,
  tasks: TaskItem[],
  preferIncomplete: boolean,
): TaskItem | undefined {
  const normQ = normalizeText(query);
  if (!normQ) return undefined;
  const qTokens = tokenize(query);

  let bestTask: TaskItem | undefined;
  let bestScore = 0;

  for (const task of tasks) {
    if (task.deleted) continue;
    const normTitle = normalizeText(task.title);
    if (!normTitle) continue;

    let score = 0;
    if (normTitle === normQ) {
      score = 100;
    } else if (normTitle.includes(normQ) || normQ.includes(normTitle)) {
      score = 70;
    } else if (qTokens.length > 0) {
      const tTokens = new Set(tokenize(task.title));
      let overlap = 0;
      for (const token of qTokens) {
        if (tTokens.has(token)) {
          overlap += 1;
        } else {
          for (const tt of tTokens) {
            if (tt.length >= 3 && token.length >= 3 && (tt.startsWith(token) || token.startsWith(tt))) {
              overlap += 0.7;
              break;
            }
          }
        }
      }
      if (overlap > 0) {
        score = Math.round((overlap / Math.max(qTokens.length, 1)) * 60);
      }
    }

    if (score === 0) continue;

    // Slightly favor matching status (incomplete when marking done, completed when reopening)
    if (preferIncomplete && !task.completed) score += 8;
    if (!preferIncomplete && task.completed) score += 8;

    // Favor today's/current period tasks slightly on ties
    if (task.horizon === 'daily' && task.periodKey === getCurrentPeriodKey('daily')) {
      score += 4;
    }

    if (score > bestScore) {
      bestScore = score;
      bestTask = task;
    }
  }

  return bestScore >= 25 ? bestTask : undefined;
}

function capitalizeFirst(str: string): string {
  const s = str.trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function splitMultiAction(raw: string): string[] {
  const cleaned = raw.trim().replace(/[.?!]+$/, '');
  if (!cleaned) return [];

  // Insert a delimiter before explicit secondary action verbs after "and"
  const prepared = cleaned
    .replace(/\s*;\s*/g, ' ||| ')
    .replace(/,\s*and\s+/gi, ' ||| ')
    .replace(/\s+and\s+then\s+/gi, ' ||| ')
    .replace(/\s+then\s+/gi, ' ||| ')
    .replace(
      /\s+and\s+(?=(?:mark|complete|finish|tick|unmark|reopen|add|create|remind|i\s+finished|i\s+completed)\b)/gi,
      ' ||| ',
    );

  return prepared
    .split(' ||| ')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function extractHorizonAndPeriod(
  text: string,
  defaultHorizon: Horizon,
  now: Date,
): { horizon: Horizon; periodKey: string; cleaned: string; isTomorrow: boolean } {
  let cleaned = text;
  let horizon: Horizon = defaultHorizon;
  let periodKey = getCurrentPeriodKey(defaultHorizon);
  let isTomorrow = false;

  const patterns: { re: RegExp; horizon: Horizon; tomorrow?: boolean }[] = [
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?half[- ]?yearly(?:\s+(?:tasks?|goals?|list|bucket))?\b/i, horizon: 'half-yearly' },
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?(?:yearly|this\s+year)(?:\s+(?:tasks?|goals?|list|bucket))?\b/i, horizon: 'yearly' },
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?(?:monthly|this\s+month)(?:\s+(?:tasks?|goals?|list|bucket))?\b/i, horizon: 'monthly' },
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?(?:weekly|this\s+week)(?:\s+(?:tasks?|goals?|list|bucket))?\b/i, horizon: 'weekly' },
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?inbox\b/i, horizon: 'inbox' },
    { re: /\b(?:to|in|into|for)?\s*(?:my\s+)?daily(?:\s+(?:tasks?|list|bucket))?\b/i, horizon: 'daily' },
    { re: /\b(?:for\s+)?tomorrow\b/i, horizon: 'daily', tomorrow: true },
    { re: /\b(?:for\s+)?today\b/i, horizon: 'daily' },
  ];

  for (const p of patterns) {
    if (p.re.test(cleaned)) {
      horizon = p.horizon;
      if (p.tomorrow) {
        isTomorrow = true;
        periodKey = getPeriodKey('daily', addDays(now, 1));
      } else {
        periodKey = getCurrentPeriodKey(horizon);
      }
      cleaned = cleaned.replace(p.re, ' ');
      break;
    }
  }

  return { horizon, periodKey, cleaned, isTomorrow };
}

function extractPriority(text: string): { priority: Priority; cleaned: string } {
  let cleaned = text;
  let priority: Priority = 'medium';

  if (/\b(?:high\s+priority|urgent|important|asap)\b/i.test(cleaned)) {
    priority = 'high';
    cleaned = cleaned.replace(/\b(?:with\s+)?(?:high\s+priority|urgent|important|asap)\b/gi, ' ');
  } else if (/\b(?:low\s+priority|whenever|no\s+rush)\b/i.test(cleaned)) {
    priority = 'low';
    cleaned = cleaned.replace(/\b(?:with\s+)?(?:low\s+priority|whenever|no\s+rush)\b/gi, ' ');
  }

  return { priority, cleaned };
}

function extractRecurring(text: string): { recurring: RecurringRule; cleaned: string } {
  let cleaned = text;
  let recurring: RecurringRule = 'none';

  if (/\b(?:every\s+day|everyday|daily\s+habit|repeat\s+daily)\b/i.test(cleaned)) {
    recurring = 'daily';
    cleaned = cleaned.replace(/\b(?:every\s+day|everyday|daily\s+habit|repeat\s+daily)\b/gi, ' ');
  } else if (/\b(?:every\s+week|repeat\s+weekly)\b/i.test(cleaned)) {
    recurring = 'weekly';
    cleaned = cleaned.replace(/\b(?:every\s+week|repeat\s+weekly)\b/gi, ' ');
  } else if (/\b(?:every\s+month|repeat\s+monthly)\b/i.test(cleaned)) {
    recurring = 'monthly';
    cleaned = cleaned.replace(/\b(?:every\s+month|repeat\s+monthly)\b/gi, ' ');
  }

  return { recurring, cleaned };
}

function extractDueDate(
  text: string,
  forceTomorrow: boolean,
  now: Date,
): { dueDate?: string; cleaned: string } {
  let cleaned = text;

  // Relative: "in 30 minutes" / "in 2 hours"
  const relMatch = /\bin\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs)\b/i.exec(cleaned);
  if (relMatch) {
    const amount = Number(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    const target = unit.startsWith('h') ? addHours(now, amount) : addMinutes(now, amount);
    cleaned = cleaned.replace(relMatch[0], ' ');
    return { dueDate: target.toISOString(), cleaned };
  }

  // Absolute time: "(today|tomorrow)? (at|before|by) H(:MM)? (am|pm)?"
  const timeMatch = /\b(?:(today|tomorrow)\s+)?(?:at|before|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(
    cleaned,
  );
  if (timeMatch) {
    const dayWord = timeMatch[1]?.toLowerCase();
    let hour = Number(timeMatch[2]);
    const minute = timeMatch[3] ? Number(timeMatch[3]) : 0;
    const ampm = timeMatch[4]?.toLowerCase();

    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;

      const target = new Date(now);
      if (dayWord === 'tomorrow' || forceTomorrow) {
        target.setDate(target.getDate() + 1);
      }
      target.setHours(hour, minute, 0, 0);
      cleaned = cleaned.replace(timeMatch[0], ' ');
      return { dueDate: target.toISOString(), cleaned };
    }
  }

  return { dueDate: undefined, cleaned };
}

function cleanupTitle(text: string): string {
  return capitalizeFirst(
    text
      .replace(/^(?:please\s+)?(?:add|create|new\s+task|remind\s+me\s+to|remind\s+me\s+about|remind\s+me|put)\s+/i, '')
      .replace(/\s+(?:to|in|into|for|as|at|by|before)$/i, '')
      .replace(/\s+/g, ' ')
      .replace(/^[,.\s]+|[,.\s]+$/g, ''),
  );
}

export function parseVoiceCommandLocal(
  rawText: string,
  existingTasks: TaskItem[],
  defaultHorizon: Horizon,
  defaultLeadMinutes: number,
  now: Date = new Date(),
): VoiceAction[] {
  const segments = splitMultiAction(rawText);
  const actions: VoiceAction[] = [];

  for (const segment of segments) {
    // 1. Uncomplete intent
    const uncompleteMatch = /^(?:please\s+)?(?:unmark|reopen|mark)\s+(.+?)(?:\s+(?:as\s+)?(?:incomplete|not\s+done|undone|pending))?$/i.exec(
      segment,
    );
    if (
      uncompleteMatch &&
      (/^(?:please\s+)?(?:unmark|reopen)\b/i.test(segment) ||
        /\b(?:incomplete|not\s+done|undone|pending)$/i.test(segment))
    ) {
      const query = uncompleteMatch[1].replace(/\s+as$/i, '').trim();
      if (query) {
        const matched = matchTaskByQuery(query, existingTasks, false);
        actions.push({
          type: 'uncomplete_task',
          query,
          matchedTaskId: matched?.id,
          matchedTitle: matched?.title,
        });
        continue;
      }
    }

    // 2. Complete intent
    const completePatterns: RegExp[] = [
      /^(?:please\s+)?mark\s+(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished)$/i,
      /^(?:please\s+)?tick\s+(.+?)(?:\s+(?:as\s+)?done)?$/i,
      /^(?:please\s+)?(?:complete|completed|finish|finished)\s+(.+)$/i,
      /^(?:i\s+(?:have\s+)?(?:finished|completed|done)|done\s+with)\s+(.+)$/i,
    ];

    let handledComplete = false;
    for (const pat of completePatterns) {
      const m = pat.exec(segment);
      if (m?.[1]) {
        const query = m[1].replace(/^(?:my|the)\s+/i, '').trim();
        if (query) {
          const matched = matchTaskByQuery(query, existingTasks, true);
          actions.push({
            type: 'complete_task',
            query,
            matchedTaskId: matched?.id,
            matchedTitle: matched?.title,
          });
          handledComplete = true;
          break;
        }
      }
    }
    if (handledComplete) continue;

    // 3. Add / Remind intent (or fallback bare text)
    let work = segment;
    const { recurring, cleaned: afterRec } = extractRecurring(work);
    work = afterRec;

    const { priority, cleaned: afterPri } = extractPriority(work);
    work = afterPri;

    const { horizon, periodKey, cleaned: afterHor, isTomorrow } = extractHorizonAndPeriod(
      work,
      defaultHorizon,
      now,
    );
    work = afterHor;

    const { dueDate, cleaned: afterDue } = extractDueDate(work, isTomorrow, now);
    work = afterDue;

    const title = cleanupTitle(work);
    if (!title) continue;

    const finalHorizon: Horizon = recurring !== 'none' && horizon === 'inbox' ? 'daily' : horizon;
    const finalPeriodKey =
      finalHorizon === 'inbox'
        ? 'inbox'
        : isTomorrow && finalHorizon === 'daily'
          ? periodKey
          : getCurrentPeriodKey(finalHorizon);

    actions.push({
      type: 'add_task',
      title,
      horizon: finalHorizon,
      periodKey: finalPeriodKey,
      priority,
      dueDate,
      reminderAt: dueDate ? computeReminderAt(dueDate, defaultLeadMinutes) : undefined,
      recurring,
    });
  }

  return actions;
}
