import { RotateCcw, X } from 'lucide-react';

interface VoiceUndoToastProps {
  summary: string;
  onUndo: () => void;
  onDismiss: () => void;
}

export function VoiceUndoToast({ summary, onUndo, onDismiss }: VoiceUndoToastProps) {
  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-sm animate-slide-up">
      <div className="rounded-2xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
        <p className="text-xs font-medium truncate">{summary}</p>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors"
          >
            <RotateCcw className="w-3 h-3" /> Undo
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 rounded-lg text-slate-400 hover:text-white transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
