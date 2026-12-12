import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Minus,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AutomationProgressPanel } from './AutomationProgressPanel';
import { BACKGROUND_CATEGORIES } from '../lib/backgroundCatalog';
import type {
  AspectRatio,
  AutomationTaskState,
  CaptionStyle,
  PrivacyStatus,
  VisualMotif,
  Weekday,
  WorkflowCheckpoint,
  WorkflowRunLog,
  WorkflowScheduleRule,
  WorkflowTopicMode,
  YouTubeChannelInfo,
} from '../types';

const ALL_DAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function buildDynamicWorkflowName(rule: Partial<WorkflowScheduleRule>): string {
  const mode = rule.topicMode || 'mixed';
  const customTopics = (rule.customTopics || []).map((t) => t.trim()).filter(Boolean);
  const niche = (rule.niche || 'General').trim();
  const count = rule.videosPerRun || 1;
  const ratio = rule.aspectRatio || '9:16';
  const dur = rule.targetDurationSeconds || 30;

  let subjectLabel = niche;
  if (mode === 'custom' && customTopics.length > 0) {
    const first = customTopics[0].length > 28 ? `${customTopics[0].slice(0, 25)}...` : customTopics[0];
    subjectLabel =
      customTopics.length > 1 ? `${first} (+${customTopics.length - 1})` : first;
  } else if (mode === 'mixed' && customTopics.length > 0) {
    const first = customTopics[0].length > 22 ? `${customTopics[0].slice(0, 19)}...` : customTopics[0];
    subjectLabel = `${first} + ${niche}`;
  } else {
    subjectLabel = `${niche} Shorts Trends`;
  }

  return `${subjectLabel} · ${count}x/${dur}s (${ratio})`;
}

interface StudioSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}

function StudioSwitch({ label, description, checked, onToggle }: StudioSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/80 hover:border-slate-300 dark:hover:border-slate-700 text-left transition-colors"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
          {label}
        </div>
        {description && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {description}
          </div>
        )}
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transform transition-transform duration-200 mt-0.5 ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

function VideosPerBatchInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(25, parsed)) : 1;
    setDraft(String(clamped));
    onChange(clamped);
  };

  return (
    <div className="flex items-stretch rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] overflow-hidden focus-within:border-blue-500">
      <button
        type="button"
        onClick={() => commit(String(Math.max(1, value - 1)))}
        disabled={value <= 1}
        aria-label="Decrease videos per batch"
        className="px-2.5 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors shrink-0"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label="Videos Per Batch"
        value={draft}
        onChange={(e) => {
          const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
          setDraft(digitsOnly);
          if (digitsOnly !== '') {
            const parsed = parseInt(digitsOnly, 10);
            if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 25) {
              onChange(parsed);
            }
          }
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(draft);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        className="w-full min-w-0 px-1 py-2 bg-transparent text-center text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none"
      />
      <button
        type="button"
        onClick={() => commit(String(Math.min(25, value + 1)))}
        disabled={value >= 25}
        aria-label="Increase videos per batch"
        className="px-2.5 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

interface WorkflowSchedulerViewProps {
  rules: WorkflowScheduleRule[];
  logs: WorkflowRunLog[];
  checkpoints: Record<string, WorkflowCheckpoint>;
  channel: YouTubeChannelInfo | null;
  isExecutingBatch: boolean;
  automationTask: AutomationTaskState | null;
  onDismissAutomationTask: () => void;
  onUpdateRules: (next: WorkflowScheduleRule[]) => void;
  onRunRuleNow: (rule: WorkflowScheduleRule) => Promise<void>;
  onResumeRule: (rule: WorkflowScheduleRule) => Promise<void>;
  onClearCheckpoint: (ruleId: string) => void;
  onConnectYouTube: () => Promise<void>;
}

export function WorkflowSchedulerView({
  rules,
  logs,
  checkpoints,
  channel,
  isExecutingBatch,
  automationTask,
  onDismissAutomationTask,
  onUpdateRules,
  onRunRuleNow,
  onResumeRule,
  onClearCheckpoint,
  onConnectYouTube,
}: WorkflowSchedulerViewProps) {
  const [newTimeInput, setNewTimeInput] = useState('18:00');
  const [customTopicInputs, setCustomTopicInputs] = useState<Record<string, string>>({});

  function updateRule(id: string, patch: Partial<WorkflowScheduleRule>) {
    onUpdateRules(
      rules.map((r) => {
        if (r.id !== id) return r;
        const merged: WorkflowScheduleRule = { ...r, ...patch };
        const userEditedName = Object.prototype.hasOwnProperty.call(patch, 'name');
        if (!userEditedName && !merged.isCustomName) {
          merged.name = buildDynamicWorkflowName(merged);
        }
        return merged;
      }),
    );
  }

  function toggleDay(rule: WorkflowScheduleRule, day: Weekday) {
    const exists = rule.daysOfWeek.includes(day);
    const nextDays = exists
      ? rule.daysOfWeek.filter((d) => d !== day)
      : [...rule.daysOfWeek, day];
    updateRule(rule.id, { daysOfWeek: nextDays });
  }

  function addTimeSlot(rule: WorkflowScheduleRule) {
    if (!newTimeInput || rule.postTimes.includes(newTimeInput)) return;
    const sorted = [...rule.postTimes, newTimeInput].sort();
    updateRule(rule.id, {
      postTimes: sorted,
    });
  }

  function removeTimeSlot(rule: WorkflowScheduleRule, slot: string) {
    if (rule.postTimes.length <= 1) return;
    updateRule(rule.id, {
      postTimes: rule.postTimes.filter((t) => t !== slot),
    });
  }

  function addCustomTopicToRule(rule: WorkflowScheduleRule) {
    const draft = (customTopicInputs[rule.id] || '').trim();
    if (!draft) return;
    const current = rule.customTopics || [];
    updateRule(rule.id, {
      customTopics: [...current, draft],
      topicMode: rule.topicMode === 'trending' ? 'custom' : rule.topicMode || 'custom',
    });
    setCustomTopicInputs((prev) => ({ ...prev, [rule.id]: '' }));
  }

  function removeCustomTopicFromRule(rule: WorkflowScheduleRule, index: number) {
    const current = rule.customTopics || [];
    updateRule(rule.id, {
      customTopics: current.filter((_, idx) => idx !== index),
    });
  }

  function addNewRule() {
    const baseRule: WorkflowScheduleRule = {
      id: `wf_${Date.now()}`,
      name: '',
      isCustomName: false,
      enabled: false,
      topicMode: 'mixed',
      customTopics: [],
      niche: 'Software & Hardware Engineering',
      geo: 'US',
      videosPerRun: 3,
      daysOfWeek: ['Mon', 'Wed', 'Fri'],
      postTimes: ['09:00', '14:00', '19:00'],
      privacyStatus: 'private',
      autoUploadToYouTube: true,
      targetDurationSeconds: 30,
      aspectRatio: '9:16',
      preferredMotif: 'auto',
      captionStyle: 'kinetic',
      customNotes: '',
      useSearchResearch: true,
      aiGeneratedDescription: true,
    };
    baseRule.name = buildDynamicWorkflowName(baseRule);
    onUpdateRules([...rules, baseRule]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-display font-semibold text-slate-900 dark:text-white tracking-tight">
            Automated Posting Workflows
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Schedule custom topic queues or YouTube Shorts &amp; Instagram Reels batches with fact research, voice synthesis, and direct YouTube publishing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!channel && (
            <button
              type="button"
              onClick={onConnectYouTube}
              className="px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-lg whitespace-nowrap transition-colors"
            >
              Authorize YouTube Channel
            </button>
          )}
          <button
            type="button"
            onClick={addNewRule}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Workflow</span>
          </button>
        </div>
      </div>

      {/* Live Workflow Automation Progress Monitor */}
      {automationTask && (() => {
        const activeRule = automationTask.ruleId
          ? rules.find((r) => r.id === automationTask.ruleId)
          : undefined;
        const cp = automationTask.ruleId ? checkpoints[automationTask.ruleId] : undefined;
        const resumeDesc = cp
          ? `Video ${cp.currentVideoIndex + 1}/${cp.totalCount}${cp.failedStageLabel ? ` · ${cp.failedStageLabel}` : ''}`
          : undefined;
        return (
          <AutomationProgressPanel
            task={automationTask}
            resumeLabel={resumeDesc}
            onResume={
              automationTask.status === 'failed' && automationTask.canResume && activeRule && cp
                ? () => void onResumeRule(activeRule)
                : undefined
            }
            onRestart={
              automationTask.status === 'failed' && activeRule
                ? () => void onRunRuleNow(activeRule)
                : undefined
            }
            onDismiss={onDismissAutomationTask}
          />
        );
      })()}

      {/* Visual 5-Step Connected Pipeline Overview */}
      <div className="studio-card rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 text-xs">
        {[
          { step: '01', name: 'Topics & Research', desc: 'Custom or Shorts/Reels' },
          { step: '02', name: 'Fact Script & SEO', desc: 'Grounded scenes + desc' },
          { step: '03', name: 'English Neural TTS', desc: 'Synced audio timeline' },
          { step: '04', name: 'Video Compiler', desc: 'Continuous audio mux' },
          { step: '05', name: 'YouTube Upload', desc: channel ? channel.title : 'Connect channel' },
        ].map((node) => (
          <div key={node.step} className="p-3.5 sm:p-4 space-y-1">
            <div className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
              {node.step}
            </div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {node.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {node.desc}
            </div>
          </div>
        ))}
      </div>

      {/* Schedule Rules List */}
      <div className="space-y-5">
        {rules.map((rule) => {
          const topicMode = rule.topicMode || 'mixed';
          const customTopics = rule.customTopics || [];
          const useSearchResearch = rule.useSearchResearch ?? true;
          const aiGeneratedDescription = rule.aiGeneratedDescription ?? true;

          return (
            <div
              key={rule.id}
              className="studio-card rounded-xl p-4 sm:p-6 space-y-5 overflow-hidden"
            >
              {/* Rule Header */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <CalendarClock className="w-4 h-4" />
                  </div>
                  <div className="relative flex items-center min-w-[200px] max-w-md flex-1">
                    <Pencil className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                    <input
                      type="text"
                      value={rule.name}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          name: e.target.value,
                          isCustomName: e.target.value.trim().length > 0,
                        })
                      }
                      aria-label="Workflow name"
                      placeholder="Workflow name..."
                      className="w-full pl-8 pr-3 py-2 text-sm font-display font-semibold text-slate-900 dark:text-white bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg focus:border-blue-500 focus:outline-none min-w-0"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateRule(rule.id, {
                        isCustomName: false,
                        name: buildDynamicWorkflowName(rule),
                      })
                    }
                    title="Auto-generate workflow name from its topics, niche & schedule"
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Auto-Name</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateRule(rule.id, { enabled: !rule.enabled })}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                      rule.enabled
                        ? 'border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {rule.enabled ? 'Schedule Active' : 'Enable Schedule'}
                  </button>

                  {checkpoints[rule.id] && (
                    <button
                      type="button"
                      onClick={() => onResumeRule(rule)}
                      disabled={isExecutingBatch}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-50 rounded-lg whitespace-nowrap transition-colors shadow-xs"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        Resume Video {checkpoints[rule.id].currentVideoIndex + 1}/
                        {checkpoints[rule.id].totalCount}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRunRuleNow(rule)}
                    disabled={isExecutingBatch}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg whitespace-nowrap transition-colors shadow-xs"
                  >
                    {isExecutingBatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {checkpoints[rule.id]
                        ? 'Restart Batch'
                        : `Run ${rule.videosPerRun}-Video Batch Now`}
                    </span>
                  </button>

                  {rules.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearCheckpoint(rule.id);
                        onUpdateRules(rules.filter((r) => r.id !== rule.id));
                      }}
                      className="p-2 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                      aria-label="Delete workflow"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Core Schedule Configuration */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 text-xs">
                <div className="lg:col-span-3 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Topic Source Mode
                  </label>
                  <select
                    value={topicMode}
                    onChange={(e) =>
                      updateRule(rule.id, { topicMode: e.target.value as WorkflowTopicMode })
                    }
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="custom">Custom Topics Only</option>
                    <option value="mixed">Custom First, Then Shorts/Reels</option>
                    <option value="trending">YT Shorts &amp; IG Reels Trends</option>
                  </select>
                </div>

                <div className="lg:col-span-3 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Fallback / Niche Category
                  </label>
                  <input
                    type="text"
                    value={rule.niche}
                    onChange={(e) => updateRule(rule.id, { niche: e.target.value })}
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="lg:col-span-2 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Videos Per Batch
                  </label>
                  <VideosPerBatchInput
                    value={rule.videosPerRun}
                    onChange={(nextCount) => updateRule(rule.id, { videosPerRun: nextCount })}
                  />
                </div>

                <div className="lg:col-span-2 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    YouTube Visibility
                  </label>
                  <select
                    value={rule.privacyStatus}
                    onChange={(e) =>
                      updateRule(rule.id, { privacyStatus: e.target.value as PrivacyStatus })
                    }
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="private">Private</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </div>

                <div className="lg:col-span-2 flex items-end">
                  <StudioSwitch
                    label="Auto-Upload"
                    description={rule.autoUploadToYouTube ? 'Direct to YouTube' : 'Save locally'}
                    checked={rule.autoUploadToYouTube}
                    onToggle={() =>
                      updateRule(rule.id, { autoUploadToYouTube: !rule.autoUploadToYouTube })
                    }
                  />
                </div>
              </div>

              {/* Custom Topics Queue for Scheduled Videos */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Custom Topics Queue ({customTopics.length})
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Each topic researches live facts and builds its own video + voice track
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={customTopicInputs[rule.id] || ''}
                    onChange={(e) =>
                      setCustomTopicInputs((prev) => ({ ...prev, [rule.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomTopicToRule(rule);
                      }
                    }}
                    placeholder="Add a custom topic (e.g. How Quantum Error Correction Works)..."
                    className="flex-1 min-w-0 px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => addCustomTopicToRule(rule)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-lg font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Topic</span>
                  </button>
                </div>

                {customTopics.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {customTopics.map((ct, idx) => (
                      <div
                        key={`${ct}_${idx}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B0F17]"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 shrink-0 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="truncate text-slate-900 dark:text-slate-100 font-medium">
                            {ct}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCustomTopicFromRule(rule, idx)}
                          className="p-1 text-slate-400 hover:text-rose-500 shrink-0 transition-colors"
                          aria-label={`Remove topic ${ct}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Per-Workflow Video Customization Options */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-3.5 text-xs">
                <span className="block font-semibold text-slate-900 dark:text-slate-100">
                  Video Formatting &amp; Research Options
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Video Duration
                    </label>
                    <select
                      value={rule.targetDurationSeconds || 30}
                      onChange={(e) =>
                        updateRule(rule.id, { targetDurationSeconds: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value={15}>15s (Quick Short)</option>
                      <option value={30}>30s (Standard)</option>
                      <option value={45}>45s (Deep Dive)</option>
                      <option value={60}>60s (Full Short)</option>
                      <option value={90}>90s (Extended)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Aspect Ratio
                    </label>
                    <select
                      value={rule.aspectRatio || '9:16'}
                      onChange={(e) =>
                        updateRule(rule.id, { aspectRatio: e.target.value as AspectRatio })
                      }
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value="9:16">9:16 Vertical Shorts</option>
                      <option value="16:9">16:9 Widescreen HD</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Background Visual Style
                    </label>
                    <select
                      value={rule.preferredMotif || 'auto'}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          preferredMotif: e.target.value as VisualMotif | 'auto',
                        })
                      }
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value="auto">Auto-Match Topic (180 Personalized Themes)</option>
                      {BACKGROUND_CATEGORIES.map((group) => (
                        <optgroup key={group.category} label={group.category}>
                          {group.items.map((bg) => (
                            <option key={bg.id} value={bg.id}>
                              {bg.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Caption Style
                    </label>
                    <select
                      value={rule.captionStyle || 'kinetic'}
                      onChange={(e) =>
                        updateRule(rule.id, { captionStyle: e.target.value as CaptionStyle })
                      }
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value="kinetic">Kinetic Highlight</option>
                      <option value="lower-third">Lower-Third Box</option>
                      <option value="minimal">Minimal Clean</option>
                      <option value="off">Subtitles Off</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                  <div className="md:col-span-6">
                    <input
                      type="text"
                      value={rule.customNotes || ''}
                      onChange={(e) => updateRule(rule.id, { customNotes: e.target.value })}
                      placeholder="Optional fact/style focus (e.g. include specs, numbers & clear examples)..."
                      className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <StudioSwitch
                      label="Fact Research"
                      description={useSearchResearch ? 'Live web & encyclopedia' : 'Direct script'}
                      checked={useSearchResearch}
                      onToggle={() =>
                        updateRule(rule.id, { useSearchResearch: !useSearchResearch })
                      }
                    />
                  </div>

                  <div className="md:col-span-3">
                    <StudioSwitch
                      label="AI Description"
                      description={aiGeneratedDescription ? 'SEO summary + tags' : 'Plain narration'}
                      checked={aiGeneratedDescription}
                      onToggle={() =>
                        updateRule(rule.id, { aiGeneratedDescription: !aiGeneratedDescription })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Days of Week + Specific Posting Times */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-slate-200 dark:border-slate-800/80 text-xs">
                <div className="space-y-2">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200">
                    Active Days of Week
                  </span>
                  <div className="grid grid-cols-7 gap-1.5">
                    {ALL_DAYS.map((day) => {
                      const selected = rule.daysOfWeek.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleDay(rule, day)}
                          className={`py-2.5 px-1 rounded-lg font-semibold text-center transition-colors ${
                            selected
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200">
                    Daily Posting Times (Local 24h Clock)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {rule.postTimes.map((slot) => (
                      <div
                        key={slot}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200 tabular-nums"
                      >
                        <span>{slot}</span>
                        {rule.postTimes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeTimeSlot(rule, slot)}
                            className="text-slate-400 hover:text-rose-500 transition-colors"
                            aria-label={`Remove ${slot}`}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="inline-flex items-center gap-2">
                      <input
                        type="time"
                        value={newTimeInput}
                        onChange={(e) => setNewTimeInput(e.target.value)}
                        className="px-2.5 py-2 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => addTimeSlot(rule)}
                        className="px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-lg font-semibold whitespace-nowrap transition-colors"
                      >
                        Add Time
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Execution History Log */}
      <div className="studio-card rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            Automated Workflow Execution Log
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {logs.length} {logs.length === 1 ? 'run' : 'runs'}
          </span>
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No automated batches have executed yet. Click Run Batch Now or enable a schedule while AutoTube Studio is open.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {logs.map((entry) => {
              const pct =
                typeof entry.progressPercent === 'number'
                  ? Math.max(0, Math.min(100, Math.round(entry.progressPercent)))
                  : entry.status === 'completed'
                    ? 100
                    : 0;
              const pctLeft = Math.max(0, 100 - pct);
              return (
                <div key={entry.id} className="px-4 sm:px-5 py-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-slate-900 dark:text-slate-100">
                        {entry.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : entry.status === 'failed' ? (
                          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        ) : (
                          <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                        )}
                        <span className="font-semibold break-words">{entry.ruleName}</span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span
                          className={`font-mono tabular-nums whitespace-nowrap ${
                            entry.status === 'completed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : entry.status === 'failed'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          {entry.status === 'completed'
                            ? 'Completed (100%)'
                            : entry.status === 'failed'
                              ? `Failed at ${pct}% (${pctLeft}% left)`
                              : `Running (${pct}% done)`}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {entry.message}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      {entry.status === 'failed' &&
                        entry.ruleId &&
                        checkpoints[entry.ruleId] &&
                        (() => {
                          const targetRule = rules.find((r) => r.id === entry.ruleId);
                          if (!targetRule) return null;
                          const cp = checkpoints[entry.ruleId];
                          return (
                            <button
                              type="button"
                              disabled={isExecutingBatch}
                              onClick={() => void onResumeRule(targetRule)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap transition-colors"
                            >
                              <Play className="w-3 h-3" />
                              <span>
                                Resume Video {cp.currentVideoIndex + 1}/{cp.totalCount}
                              </span>
                            </button>
                          );
                        })()}
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {entry.timestamp}
                      </div>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        entry.status === 'failed'
                          ? 'bg-rose-600'
                          : entry.status === 'completed'
                            ? 'bg-emerald-600'
                            : 'bg-blue-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
