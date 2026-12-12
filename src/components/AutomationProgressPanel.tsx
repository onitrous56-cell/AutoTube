import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import type { AutomationTaskState } from '../types';

interface AutomationProgressPanelProps {
  task: AutomationTaskState | null;
  resumeLabel?: string;
  onResume?: () => void;
  onRestart?: () => void;
  onDismiss?: () => void;
}

export function AutomationProgressPanel({
  task,
  resumeLabel,
  onResume,
  onRestart,
  onDismiss,
}: AutomationProgressPanelProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!task || task.status !== 'running') return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [task]);

  if (!task) return null;

  const pctDone = Math.max(0, Math.min(100, Math.round(task.overallPercent)));
  const pctLeft = Math.max(0, 100 - pctDone);
  const elapsedSec = Math.max(0, Math.floor((nowMs - task.startedAtMs) / 1000));
  const activeStep = task.steps.find((s) => s.status === 'active');

  const completedStepsCount = task.steps.filter(
    (s) => s.status === 'completed' || s.status === 'skipped',
  ).length;

  return (
    <div
      className={`rounded-xl p-4 sm:p-5 space-y-4 transition-colors studio-card ${
        task.status === 'failed'
          ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/75 dark:bg-rose-950/25'
          : task.status === 'completed'
            ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/20'
            : 'border-blue-300/90 dark:border-blue-800/80'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              task.status === 'failed'
                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : task.status === 'completed'
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
            }`}
          >
            {task.status === 'running' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : task.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              <span>{task.scope === 'workflow' ? 'Workflow Batch' : 'Studio Automation'}</span>
              {task.totalItems > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                    Video {task.currentItemIndex} of {task.totalItems}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {completedStepsCount}/{task.steps.length} tasks done
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{elapsedSec}s elapsed</span>
            </div>

            <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white break-words">
              {task.title}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{task.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
          <div className="sm:text-right font-mono tabular-nums">
            <div className="text-base font-bold text-slate-900 dark:text-white">{pctDone}% Done</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{pctLeft}% Left</div>
          </div>

          {task.status !== 'running' && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Dismiss progress panel"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Recovery / Resume Bar when Failed */}
      {task.status === 'failed' && onResume && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <span className="text-xs font-medium text-rose-800 dark:text-rose-200">
            Progress saved{resumeLabel ? ` (${resumeLabel})` : ''}. Pick up right where it stopped:
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResume}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg shadow-xs whitespace-nowrap transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume Where It Failed</span>
            </button>
            {onRestart && (
              <button
                type="button"
                onClick={onRestart}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart Batch</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Overall Progress Bar */}
      <div className="space-y-1.5">
        <div className="h-2.5 w-full bg-slate-200/90 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              task.status === 'failed'
                ? 'bg-rose-600'
                : task.status === 'completed'
                  ? 'bg-emerald-600'
                  : 'bg-blue-600'
            }`}
            style={{ width: `${pctDone}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="truncate">
            {activeStep
              ? `Running: ${activeStep.label}${activeStep.detail ? ` — ${activeStep.detail}` : ''}`
              : task.status === 'completed'
                ? 'All automation stages finished.'
                : 'Automation stopped on error — resume or inspect step details below.'}
          </span>
          <span className="font-mono tabular-nums shrink-0">
            Completed: {pctDone}% · Remaining: {pctLeft}%
          </span>
        </div>
      </div>

      {/* Granular Per-Stage Task Progress Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
        {task.steps.map((step, idx) => {
          const stepDone = Math.max(0, Math.min(100, Math.round(step.percent)));
          const stepLeft = Math.max(0, 100 - stepDone);
          return (
            <div
              key={step.id}
              className={`rounded-lg border px-3 py-2.5 space-y-1.5 text-xs transition-colors ${
                step.status === 'active'
                  ? 'border-blue-400/80 dark:border-blue-600/80 bg-blue-50/70 dark:bg-blue-950/30'
                  : step.status === 'completed'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-slate-50/80 dark:bg-[#0B0F17]/80'
                    : step.status === 'failed'
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {step.status === 'active' ? (
                    <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                  ) : step.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : step.status === 'failed' ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                  ) : step.status === 'skipped' ? (
                    <SkipForward className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {idx + 1}. {step.label}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                  {step.status === 'skipped' ? 'Skipped' : `${stepDone}%`}
                </span>
              </div>

              <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    step.status === 'failed'
                      ? 'bg-rose-600'
                      : step.status === 'completed'
                        ? 'bg-emerald-600'
                        : step.status === 'skipped'
                          ? 'bg-slate-400'
                          : 'bg-blue-600'
                  }`}
                  style={{ width: `${step.status === 'skipped' ? 100 : stepDone}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="truncate">
                  {step.detail ||
                    (step.status === 'pending'
                      ? 'Waiting...'
                      : step.status === 'completed'
                        ? 'Completed'
                        : step.status === 'skipped'
                          ? 'Not required'
                          : 'Running...')}
                </span>
                {step.status === 'active' && (
                  <span className="font-mono tabular-nums shrink-0">{stepLeft}% left</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
