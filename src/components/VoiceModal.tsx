import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Repeat,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { db, type AppSettings, type Horizon, type TaskItem, type VoiceMode } from '../db/database';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { formatDueBadge, HORIZON_LABELS } from '../utils/dates';
import { parseVoiceCommandGemini } from '../utils/geminiVoice';
import { executeVoiceActions, type VoiceExecutionResult } from '../utils/voiceExecutor';
import { parseVoiceCommandLocal, type VoiceAction } from '../utils/voiceParser';

interface VoiceModalProps {
  settings: AppSettings;
  tasks: TaskItem[];
  defaultHorizon: Horizon;
  onExecuted: (result: VoiceExecutionResult) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const EXAMPLE_CHIPS = [
  'Add submit report before 5 pm',
  'Mark workout done',
  'Add prepare slides to weekly high priority',
  'I finished DSA and remind me to review notes tomorrow at 9 am',
];

export function VoiceModal({
  settings,
  tasks,
  defaultHorizon,
  onExecuted,
  onOpenSettings,
  onClose,
}: VoiceModalProps) {
  const [mode, setMode] = useState<VoiceMode>(settings.voiceMode);
  const [text, setText] = useState('');
  const [actions, setActions] = useState<VoiceAction[]>([]);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const {
    isSupported,
    isListening,
    transcript,
    interimTranscript,
    error: speechError,
    startListening,
    stopListening,
    reset: resetSpeech,
  } = useSpeechRecognition();

  const wasListeningRef = useRef(false);

  // Sync live speech transcript into the editable text box
  useEffect(() => {
    const combined = [transcript, interimTranscript].filter(Boolean).join(' ').trim();
    if (combined) setText(combined);
  }, [transcript, interimTranscript]);

  const parseText = useCallback(
    async (input: string, activeMode: VoiceMode = mode) => {
      const cleaned = input.trim();
      if (!cleaned) return;
      setNotice(null);
      setParsing(true);

      try {
        let parsed: VoiceAction[];
        if (activeMode === 'gemini') {
          if (!settings.geminiApiKey?.trim()) {
            setNotice('Add your Gemini API key in Settings, or switch to Free mode.');
            setActions([]);
            setSelected({});
            return;
          }
          try {
            parsed = await parseVoiceCommandGemini({
              rawText: cleaned,
              apiKey: settings.geminiApiKey,
              model: settings.geminiModel || 'gemini-2.5-flash',
              existingTasks: tasks,
              defaultHorizon,
              defaultLeadMinutes: settings.defaultReminderLeadMinutes,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Gemini request failed';
            setNotice(`${msg} Fell back to Free local parsing.`);
            parsed = parseVoiceCommandLocal(
              cleaned,
              tasks,
              defaultHorizon,
              settings.defaultReminderLeadMinutes,
            );
          }
        } else {
          parsed = parseVoiceCommandLocal(
            cleaned,
            tasks,
            defaultHorizon,
            settings.defaultReminderLeadMinutes,
          );
        }

        setActions(parsed);
        const sel: Record<number, boolean> = {};
        parsed.forEach((a, idx) => {
          // Pre-select valid actions (skip unmatched complete/uncomplete by default)
          sel[idx] = a.type === 'add_task' || Boolean(a.matchedTaskId);
        });
        setSelected(sel);
      } finally {
        setParsing(false);
      }
    },
    [mode, settings.geminiApiKey, settings.geminiModel, settings.defaultReminderLeadMinutes, tasks, defaultHorizon],
  );

  // Auto-parse when speech recognition stops with captured text
  useEffect(() => {
    if (wasListeningRef.current && !isListening && text.trim()) {
      void parseText(text, mode);
    }
    wasListeningRef.current = isListening;
  }, [isListening, text, mode, parseText]);

  const handleModeSwitch = async (next: VoiceMode) => {
    setMode(next);
    setNotice(null);
    try {
      await db.settings.put({
        ...settings,
        voiceMode: next,
        key: 'app-settings',
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore settings save failure
    }
    if (text.trim()) {
      void parseText(text, next);
    }
  };

  const handleMicToggle = () => {
    if (isListening) {
      stopListening();
    } else {
      setActions([]);
      setSelected({});
      setNotice(null);
      resetSpeech();
      startListening(settings.voiceLanguage || 'en-IN');
    }
  };

  const selectedActions = actions.filter((a, idx) => {
    if (!selected[idx]) return false;
    return a.type === 'add_task' || Boolean(a.matchedTaskId);
  });

  const handleApply = async () => {
    if (selectedActions.length === 0 || applying) return;
    setApplying(true);
    try {
      const result = await executeVoiceActions(
        selectedActions,
        settings.defaultReminderLeadMinutes,
      );
      onExecuted(result);
      onClose();
    } catch {
      setNotice('Could not apply voice actions. Please try again.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={() => {
        stopListening();
        onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Voice Assistant
            </h2>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => void handleModeSwitch('free')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  mode === 'free'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Free
              </button>
              <button
                type="button"
                onClick={() => void handleModeSwitch('gemini')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  mode === 'gemini'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Sparkles className="w-3 h-3" /> Gemini AI
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Missing Gemini Key Prompt */}
          {mode === 'gemini' && !settings.geminiApiKey?.trim() && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 p-3 flex items-center justify-between gap-3">
              <div className="text-xs text-amber-800 dark:text-amber-200">
                Add your free Gemini API key in Settings to enable Smart AI Voice.
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    stopListening();
                    onClose();
                    onOpenSettings();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white"
                >
                  <Settings className="w-3 h-3" /> Settings
                </button>
                <button
                  type="button"
                  onClick={() => void handleModeSwitch('free')}
                  className="px-2 py-1.5 rounded-lg text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  Use Free
                </button>
              </div>
            </div>
          )}

          {/* Mic Button */}
          <div className="flex flex-col items-center py-2">
            <button
              type="button"
              onClick={handleMicToggle}
              disabled={!isSupported}
              className={`relative w-18 h-18 rounded-full flex items-center justify-center text-white shadow-lg transition-all active:scale-95 disabled:opacity-40 ${
                isListening
                  ? 'bg-rose-500 hover:bg-rose-600 shadow-rose-500/35 animate-pulse'
                  : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/35'
              }`}
              aria-label={isListening ? 'Stop listening' : 'Start listening'}
            >
              {isListening ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
            </button>
            <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              {!isSupported
                ? 'Speech mic unavailable in this browser — type below'
                : isListening
                  ? 'Listening… tap again when finished'
                  : 'Tap the mic and speak naturally'}
            </p>
          </div>

          {/* Errors / Notice */}
          {(speechError || notice) && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{speechError || notice}</span>
            </div>
          )}

          {/* Editable Transcript */}
          <div className="space-y-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              placeholder='Try: "Add submit assignment before 5 pm" or "Mark gym done"'
              rows={3}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setText('');
                  setActions([]);
                  setSelected({});
                  setNotice(null);
                  resetSpeech();
                }}
                disabled={!text && actions.length === 0}
                className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => void parseText(text, mode)}
                disabled={!text.trim() || parsing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                {parsing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Parsing…
                  </>
                ) : (
                  <>
                    {mode === 'gemini' ? <Sparkles className="w-3.5 h-3.5" /> : null}
                    Parse Command
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Example Chips */}
          {actions.length === 0 && !text && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Try an example
              </p>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setText(chip);
                      void parseText(chip, mode);
                    }}
                    className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                  >
                    &ldquo;{chip}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Action Preview */}
          {actions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Preview ({selectedActions.length} selected)
              </p>

              <div className="space-y-2">
                {actions.map((action, idx) => {
                  const isAdd = action.type === 'add_task';
                  const isComplete = action.type === 'complete_task';
                  const isMatched = isAdd || Boolean(action.matchedTaskId);
                  const checked = Boolean(selected[idx]) && isMatched;
                  const due = isAdd ? formatDueBadge(action.dueDate) : null;

                  return (
                    <label
                      key={idx}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
                        !isMatched
                          ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50 opacity-80'
                          : checked
                            ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 cursor-pointer'
                            : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 cursor-pointer opacity-70'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!isMatched}
                        onChange={() =>
                          setSelected((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="mt-0.5 w-4 h-4 accent-indigo-600 rounded"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          {isAdd ? (
                            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                              <Plus className="w-3 h-3" /> Add Task
                            </span>
                          ) : isComplete ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" /> Mark Done
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                              <RotateCcw className="w-3 h-3" /> Reopen Task
                            </span>
                          )}
                        </div>

                        {isAdd ? (
                          <>
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                              {action.title}
                            </p>
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              <span className="text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                {HORIZON_LABELS[action.horizon]}
                              </span>
                              <span className="text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 capitalize">
                                {action.priority}
                              </span>
                              {due && (
                                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                  <CalendarClock className="w-3 h-3" /> {due.text}
                                </span>
                              )}
                              {action.recurring !== 'none' && (
                                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 capitalize">
                                  <Repeat className="w-3 h-3" /> {action.recurring}
                                </span>
                              )}
                            </div>
                          </>
                        ) : isMatched ? (
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                            {action.matchedTitle}
                          </p>
                        ) : (
                          <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5">
                            No matching task found for &ldquo;{action.query}&rdquo;
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleApply}
                disabled={selectedActions.length === 0 || applying}
                className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-45 shadow-sm shadow-indigo-500/25 transition-colors"
              >
                <Check className="w-4 h-4" />
                {applying
                  ? 'Applying…'
                  : `Apply ${selectedActions.length} ${selectedActions.length === 1 ? 'Action' : 'Actions'}`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
