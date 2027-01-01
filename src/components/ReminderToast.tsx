import { BellRing, Check, Clock, X } from 'lucide-react';
import type { ActiveReminder } from '../hooks/useReminderEngine';

interface ReminderToastProps {
  reminders: ActiveReminder[];
  onDone: (r: ActiveReminder) => void;
  onSnooze: (r: ActiveReminder, minutes?: number) => void;
  onDismiss: (source: 'task' | 'vault', id: string) => void;
}

export function ReminderToast({ reminders, onDone, onSnooze, onDismiss }: ReminderToastProps) {
  if (reminders.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 space-y-2.5 pointer-events-none">
      {reminders.map((rem) => (
        <div
          key={`${rem.source}:${rem.id}`}
          className="pointer-events-auto rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 shadow-xl p-4 animate-slide-up"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {rem.title}
                </p>
                <button
                  type="button"
                  onClick={() => onDismiss(rem.source, rem.id)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  aria-label="Dismiss reminder"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {rem.subtitle}
              </p>
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => onDone(rem)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                >
                  <Check className="w-3.5 h-3.5" /> Done
                </button>
                <button
                  type="button"
                  onClick={() => onSnooze(rem, 15)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Clock className="w-3.5 h-3.5" /> Snooze 15m
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
