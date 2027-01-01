import { addDays, addHours, subDays } from 'date-fns';
import { createId, db, type DailyReflection, type TaskItem, type VaultItem } from './database';
import { getPeriodKey } from '../utils/dates';

export async function loadSampleData(): Promise<{ tasks: number; vaultItems: number }> {
  const now = new Date();
  const iso = now.toISOString();

  const yearlyGoalId = createId();
  const halfYearGoalId = createId();
  const monthlyGoalId = createId();

  const tasks: TaskItem[] = [
    // Yearly & Half-yearly goals
    {
      id: yearlyGoalId,
      title: 'Build & ship 3 real-world full-stack projects',
      notes: 'Include TrackFlow PWA, an AI side project, and one open-source contribution.',
      horizon: 'yearly',
      periodKey: getPeriodKey('yearly', now),
      completed: false,
      priority: 'high',
      recurring: 'none',
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: halfYearGoalId,
      title: 'Master DSA patterns & complete 150 problems',
      horizon: 'half-yearly',
      periodKey: getPeriodKey('half-yearly', now),
      completed: false,
      priority: 'high',
      recurring: 'none',
      parentGoalId: yearlyGoalId,
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: monthlyGoalId,
      title: 'Finish System Design basics + Graphs module',
      horizon: 'monthly',
      periodKey: getPeriodKey('monthly', now),
      completed: false,
      priority: 'medium',
      recurring: 'none',
      parentGoalId: halfYearGoalId,
      subtasks: [
        { id: createId(), title: 'Watch caching & load balancing playlist', completed: true },
        { id: createId(), title: 'Solve 12 BFS/DFS problems', completed: false },
      ],
      createdAt: iso,
      updatedAt: iso,
    },
    // Last month comparison
    {
      id: createId(),
      title: 'Complete Arrays & Two Pointers sheet',
      horizon: 'monthly',
      periodKey: getPeriodKey('monthly', subDays(now, 32)),
      completed: true,
      completedAt: subDays(now, 20).toISOString(),
      priority: 'medium',
      recurring: 'none',
      subtasks: [],
      createdAt: subDays(now, 40).toISOString(),
      updatedAt: subDays(now, 20).toISOString(),
    },
    {
      id: createId(),
      title: 'Refactor portfolio website',
      horizon: 'monthly',
      periodKey: getPeriodKey('monthly', subDays(now, 32)),
      completed: false,
      priority: 'low',
      recurring: 'none',
      subtasks: [],
      createdAt: subDays(now, 40).toISOString(),
      updatedAt: subDays(now, 32).toISOString(),
    },
    // Weekly tasks
    {
      id: createId(),
      title: 'Ship TrackFlow Phase 1 & test on Android',
      horizon: 'weekly',
      periodKey: getPeriodKey('weekly', now),
      completed: true,
      completedAt: iso,
      priority: 'high',
      recurring: 'none',
      parentGoalId: yearlyGoalId,
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: 'Prepare slides for weekend hackathon pitch',
      horizon: 'weekly',
      periodKey: getPeriodKey('weekly', now),
      completed: false,
      priority: 'high',
      dueDate: addDays(now, 2).toISOString(),
      reminderAt: addHours(addDays(now, 2), -2).toISOString(),
      reminderLeadMinutes: 120,
      reminderFired: false,
      recurring: 'none',
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    // Last week tasks
    {
      id: createId(),
      title: 'Revise Dynamic Programming memoization',
      horizon: 'weekly',
      periodKey: getPeriodKey('weekly', subDays(now, 7)),
      completed: true,
      completedAt: subDays(now, 5).toISOString(),
      priority: 'medium',
      recurring: 'none',
      subtasks: [],
      createdAt: subDays(now, 10).toISOString(),
      updatedAt: subDays(now, 5).toISOString(),
    },
    {
      id: createId(),
      title: 'Clean up GitHub READMEs',
      horizon: 'weekly',
      periodKey: getPeriodKey('weekly', subDays(now, 7)),
      completed: false,
      priority: 'low',
      recurring: 'none',
      subtasks: [],
      createdAt: subDays(now, 10).toISOString(),
      updatedAt: subDays(now, 7).toISOString(),
    },
    // Today's daily tasks
    {
      id: createId(),
      title: 'DSA practice — 2 graph problems',
      horizon: 'daily',
      periodKey: getPeriodKey('daily', now),
      completed: true,
      completedAt: iso,
      priority: 'high',
      recurring: 'daily',
      parentGoalId: halfYearGoalId,
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: 'Submit weekly progress report before evening',
      horizon: 'daily',
      periodKey: getPeriodKey('daily', now),
      completed: false,
      priority: 'high',
      dueDate: addHours(now, 2).toISOString(),
      reminderAt: addHours(now, 1).toISOString(),
      reminderLeadMinutes: 60,
      reminderFired: false,
      recurring: 'none',
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: '45 min workout / walk',
      horizon: 'daily',
      periodKey: getPeriodKey('daily', now),
      completed: false,
      priority: 'medium',
      recurring: 'daily',
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
    // Inbox
    {
      id: createId(),
      title: 'Explore Capacitor vs TWA for Android packaging',
      horizon: 'inbox',
      periodKey: 'inbox',
      completed: false,
      priority: 'low',
      recurring: 'none',
      subtasks: [],
      createdAt: iso,
      updatedAt: iso,
    },
  ];

  // Historical daily completion pattern for last 10 days (to populate chart & heatmap)
  const historyPattern = [
    { offset: 1, done: 2, total: 3 },
    { offset: 2, done: 3, total: 3 },
    { offset: 3, done: 1, total: 3 },
    { offset: 4, done: 2, total: 2 },
    { offset: 5, done: 2, total: 4 },
    { offset: 6, done: 3, total: 4 },
    { offset: 7, done: 1, total: 2 },
    { offset: 9, done: 3, total: 3 },
    { offset: 11, done: 2, total: 2 },
    { offset: 13, done: 1, total: 3 },
  ];

  const sampleTitles = ['Morning review', 'Deep work block', 'Read 20 pages', 'Evening walk'];
  for (const day of historyPattern) {
    const d = subDays(now, day.offset);
    const key = getPeriodKey('daily', d);
    for (let i = 0; i < day.total; i++) {
      const done = i < day.done;
      tasks.push({
        id: createId(),
        title: sampleTitles[i % sampleTitles.length],
        horizon: 'daily',
        periodKey: key,
        completed: done,
        completedAt: done ? d.toISOString() : undefined,
        priority: i === 0 ? 'high' : 'medium',
        recurring: 'none',
        subtasks: [],
        createdAt: d.toISOString(),
        updatedAt: d.toISOString(),
      });
    }
  }

  const vaultItems: VaultItem[] = [
    {
      id: createId(),
      title: 'System Design Primer — Complete Roadmap',
      url: 'https://github.com/donnemartin/system-design-primer',
      category: 'website',
      status: 'in-progress',
      tags: ['system-design', 'backend'],
      notes: 'Focus on caching, sharding, and message queues first.',
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: 'DSA Full Course Playlist (Graphs & DP)',
      url: 'https://www.youtube.com/playlist?list=PLgUwDviBIf0oE3gA41TKO2H5bHpPd7fzn',
      category: 'youtube-playlist',
      status: 'saved',
      tags: ['dsa', 'youtube'],
      notes: 'Watch 2 videos every week.',
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: 'AI Builders Hackathon 2027',
      url: 'https://devpost.com/hackathons',
      category: 'hackathon',
      status: 'in-progress',
      tags: ['hackathon', 'ai'],
      notes: 'Registration & team submission deadline synced to Timeline.',
      eventDate: addDays(now, 5).toISOString(),
      reminderAt: addDays(now, 4).toISOString(),
      reminderLeadMinutes: 1440,
      reminderFired: false,
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: createId(),
      title: 'Progressive Web Apps — Android Install Guide',
      url: 'https://web.dev/learn/pwa',
      category: 'article',
      status: 'done',
      tags: ['pwa', 'android'],
      createdAt: iso,
      updatedAt: iso,
    },
  ];

  const reflections: DailyReflection[] = [
    {
      dateKey: getPeriodKey('daily', subDays(now, 1)),
      mood: 'good',
      note: 'Finished core graph revision and planned TrackFlow architecture.',
      updatedAt: subDays(now, 1).toISOString(),
    },
  ];

  await db.transaction('rw', db.tasks, db.vaultItems, db.dailyReflections, async () => {
    await db.tasks.bulkAdd(tasks);
    await db.vaultItems.bulkAdd(vaultItems);
    await db.dailyReflections.bulkPut(reflections);
  });

  return { tasks: tasks.length, vaultItems: vaultItems.length };
}
