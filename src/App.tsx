import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { AutomationProgressPanel } from './components/AutomationProgressPanel';
import { FullScreenTheaterModal } from './components/FullScreenTheaterModal';
import { SettingsView } from './components/SettingsView';
import { VideoAssistantModal } from './components/VideoAssistantModal';
import {
  buildDynamicWorkflowName,
  WorkflowSchedulerView,
} from './components/WorkflowSchedulerView';
import { YouTubeUploadModal } from './components/YouTubeUploadModal';
import {
  buildLockedWordCues,
  getAudioEngineContext,
  getLocalEnglishVoices,
  scheduleSceneAudioPlayback,
  setMasterMute,
  speakScenesWithWebSpeech,
  stopAllScheduledAudio,
  synthesizeSynchronizedScenes,
} from './lib/audioEngine';
import {
  ensureFreshYouTubeToken,
  fetchAuthorizedYouTubeChannel,
  getCachedYouTubeToken,
  getSavedYouTubeChannel,
  getSavedYouTubeEmail,
  initYouTubeAuth,
  saveYouTubeChannel,
  signInWithYouTubePermission,
  signOutYouTube,
} from './lib/firebaseAuth';
import { fetchJsonWithRetry } from './lib/fetchWithRetry';
import {
  createParticles,
  getSceneAtTimestamp,
  getTotalScenesDuration,
  renderProceduralVideoFrame,
} from './lib/proceduralRenderer';
import { resolveSubscribeOutroConfig } from './lib/subscribeOutro';
import { compileSynchronizedVideoBlob } from './lib/videoCompiler';
import {
  BACKGROUND_CATEGORIES,
  VALID_MOTIF_SET,
  matchBestMotifForText,
} from './lib/backgroundCatalog';
import type {
  AutomationStepProgress,
  AutomationTaskState,
  ChatAssistantPatch,
  CompiledVideoArtifact,
  PrivacyStatus,
  ProviderAvailability,
  ShortsTrendPlatformFilter,
  StudioSettings,
  TrendTopic,
  VideoScene,
  VisualMotif,
  Weekday,
  WorkflowCheckpoint,
  WorkflowRunLog,
  WorkflowScheduleRule,
  YouTubeChannelInfo,
} from './types';

const ACTIVE_SERVER_JOB_KEY = 'autotube_active_job_v1';

interface PersistedServerJobRef {
  jobId: string;
  kind: 'compile' | 'workflow';
  ruleId?: string;
  ruleName?: string;
  logId?: string;
  startedAtMs: number;
}

interface ServerJobArtifactInfo {
  index: number;
  title: string;
  description: string;
  tags: string[];
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  resolution: string;
  createdAt: string;
  youtubeResult?: {
    videoId: string;
    studioUrl: string;
    watchUrl: string;
    privacyStatus: PrivacyStatus;
  };
}

interface ServerJobSnapshot {
  jobId: string;
  kind: 'compile' | 'workflow';
  ruleId?: string;
  ruleName?: string;
  status: 'running' | 'completed' | 'failed';
  overallPercent: number;
  currentItemIndex: number;
  totalItems: number;
  title: string;
  subtitle: string;
  steps: AutomationStepProgress[];
  canResume?: boolean;
  failedStageLabel?: string;
  errorMessage?: string;
  checkpoint?: WorkflowCheckpoint;
  syncedScenes?: VideoScene[];
  artifacts: ServerJobArtifactInfo[];
  uploadedVideoIds: string[];
  logMessages: string[];
  updatedAtMs: number;
}

const SHORTS_SEARCH_STORAGE_KEY = 'autotube_shorts_search_v1';

function readSavedShortsSearchTool(): {
  geo: string;
  nicheQuery: string;
  shortsPlatform: ShortsTrendPlatformFilter;
} {
  try {
    const raw = localStorage.getItem(SHORTS_SEARCH_STORAGE_KEY);
    if (!raw) {
      return { geo: 'US', nicheQuery: 'Technology & AI', shortsPlatform: 'all' };
    }
    const parsed = JSON.parse(raw) as Partial<{
      geo: string;
      nicheQuery: string;
      shortsPlatform: ShortsTrendPlatformFilter;
    }>;
    const validGeo =
      typeof parsed.geo === 'string' && ['US', 'GB', 'CA', 'AU'].includes(parsed.geo)
        ? parsed.geo
        : 'US';
    const validPlatform: ShortsTrendPlatformFilter =
      parsed.shortsPlatform === 'youtube-shorts' || parsed.shortsPlatform === 'instagram-reels'
        ? parsed.shortsPlatform
        : 'all';
    return {
      geo: validGeo,
      nicheQuery:
        typeof parsed.nicheQuery === 'string' && parsed.nicheQuery.trim()
          ? parsed.nicheQuery
          : 'Technology & AI',
      shortsPlatform: validPlatform,
    };
  } catch {
    return { geo: 'US', nicheQuery: 'Technology & AI', shortsPlatform: 'all' };
  }
}

type ActiveTab = 'workbench' | 'workflow' | 'settings' | 'exports';

const INITIAL_SCENES: VideoScene[] = [
  {
    id: 'sc_1',
    sceneNumber: 1,
    narration:
      'Every day, researchers uncover invisible cosmic filaments stretching across hundreds of millions of light years.',
    captionText: 'Invisible cosmic filaments across deep space',
    visualPrompt:
      'Deep starry cosmic void with glowing purple accretion rings and drifting stardust',
    motif: 'space',
    durationSeconds: 5.5,
    wordCues: buildLockedWordCues(
      'Every day, researchers uncover invisible cosmic filaments stretching across hundreds of millions of light years.',
      5.2,
    ),
  },
  {
    id: 'sc_2',
    sceneNumber: 2,
    narration:
      'Modern photonic processors now route beams of laser light inside silicon wafers to cut heat and latency.',
    captionText: 'Laser light routed inside silicon chips',
    visualPrompt: 'Perspective blue tech wireframe grid with oscillating laser waveform pulses',
    motif: 'tech',
    durationSeconds: 5.5,
    wordCues: buildLockedWordCues(
      'Modern photonic processors now route beams of laser light inside silicon wafers to cut heat and latency.',
      5.2,
    ),
  },
  {
    id: 'sc_3',
    sceneNumber: 3,
    narration:
      'Two thousand years ago, Greek craftsmen assembled an interlocking bronze gear computer to predict eclipses.',
    captionText: 'Ancient bronze gear computer predicted eclipses',
    visualPrompt: 'Warm golden dust motes orbiting rotating bronze astrolabe rings',
    motif: 'history',
    durationSeconds: 5.5,
    wordCues: buildLockedWordCues(
      'Two thousand years ago, Greek craftsmen assembled an interlocking bronze gear computer to predict eclipses.',
      5.2,
    ),
  },
  {
    id: 'sc_4',
    sceneNumber: 4,
    narration:
      'Four miles beneath the Pacific, hyper-saline brine pools form underwater lakes with their own waves.',
    captionText: 'Underwater lakes four miles beneath the Pacific',
    visualPrompt: 'Deep ocean abyss with bioluminescent caustic light waves',
    motif: 'ocean',
    durationSeconds: 5.5,
    wordCues: buildLockedWordCues(
      'Four miles beneath the Pacific, hyper-saline brine pools form underwater lakes with their own waves.',
      5.2,
    ),
  },
];

const DEFAULT_SETTINGS: StudioSettings = {
  theme: 'dark',
  ttsProvider: 'gemini',
  voiceName: 'Kore',
  stylePrompt: 'Clear, engaging English YouTube documentary narrator',
  speakingRate: 1.0,
  aspectRatio: '9:16',
  captionStyle: 'kinetic',
  captionFontScale: 1.0,
  ambientBedEnabled: false,
  defaultPrivacy: 'private',
  autoSynthesizeOnTopicSelect: true,
  exportQuality: 'high',
  gmailSummaryEnabled: false,
  gmailNotifyEmail: '',
  subscribeOutroEnabled: true,
  subscribeChannelNameOverride: '',
};

const INITIAL_WORKFLOW_RULE_BASE: WorkflowScheduleRule = {
  id: 'wf_default_1',
  name: '',
  isCustomName: false,
  enabled: false,
  topicMode: 'mixed',
  customTopics: [],
  niche: 'Science & Tech Breakthroughs',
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
INITIAL_WORKFLOW_RULE_BASE.name = buildDynamicWorkflowName(INITIAL_WORKFLOW_RULE_BASE);

const DEFAULT_WORKFLOW_RULES: WorkflowScheduleRule[] = [INITIAL_WORKFLOW_RULE_BASE];
const WORKFLOW_LOGS_STORAGE_KEY = 'autotube_workflow_logs_v1';

function SceneDurationInput({
  value,
  ariaLabel,
  onCommit,
}: {
  value: number;
  ariaLabel: string;
  onCommit: (nextSeconds: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = parseFloat(raw);
    const clamped = Number.isFinite(parsed)
      ? Math.max(1.5, Math.min(60, Math.round(parsed * 10) / 10))
      : 5;
    setDraft(String(clamped));
    onCommit(clamped);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^0-9.]/g, '');
        setDraft(cleaned);
        const parsed = parseFloat(cleaned);
        if (Number.isFinite(parsed) && parsed >= 1.5 && parsed <= 60 && !cleaned.endsWith('.')) {
          onCommit(Math.round(parsed * 10) / 10);
        }
      }}
      onBlur={() => commit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className="w-16 px-1.5 py-0.5 text-[11px] font-mono bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 tabular-nums focus:outline-none focus:border-blue-500"
    />
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workbench');
  const [settings, setSettings] = useState<StudioSettings>(() => {
    try {
      const saved = localStorage.getItem('autotube_settings_v3');
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const [availability, setAvailability] = useState<ProviderAvailability | null>(null);
  const [localEnglishVoices, setLocalEnglishVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Saved YouTube Shorts & Instagram Reels viewer trend search state
  const initialSavedSearchRef = useRef(readSavedShortsSearchTool());
  const [geo, setGeo] = useState(initialSavedSearchRef.current.geo);
  const [nicheQuery, setNicheQuery] = useState(initialSavedSearchRef.current.nicheQuery);
  const [shortsPlatform, setShortsPlatform] = useState<ShortsTrendPlatformFilter>(
    initialSavedSearchRef.current.shortsPlatform,
  );
  const [trends, setTrends] = useState<TrendTopic[]>([]);
  const [selectedTrendId, setSelectedTrendId] = useState<string | null>(null);
  const [generatingTopicId, setGeneratingTopicId] = useState<string | null>(null);
  const [isLoadingTrends, setIsLoadingTrends] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        SHORTS_SEARCH_STORAGE_KEY,
        JSON.stringify({ geo, nicheQuery, shortsPlatform }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [geo, nicheQuery, shortsPlatform]);

  // Custom Topic Research & Auto-Generate State
  const [customTopicText, setCustomTopicText] = useState('');
  const [customTopicNotes, setCustomTopicNotes] = useState('');
  const [isGeneratingCustomTopic, setIsGeneratingCustomTopic] = useState(false);
  const [researchedSources, setResearchedSources] = useState<Array<{ title: string; uri: string }>>(
    [],
  );

  // Script & Video State
  const [videoTitle, setVideoTitle] = useState(
    'Hidden Engineering Wonders Across Space, Silicon & History',
  );
  const [videoDescription, setVideoDescription] = useState(
    'Automated short breakdown exploring cosmic filaments, photonic chips, ancient bronze computers, and deep-sea brine pools.',
  );
  const [videoTags, setVideoTags] = useState<string[]>([
    'science',
    'technology',
    'shorts',
    'facts',
  ]);
  const [scenes, setScenes] = useState<VideoScene[]>(INITIAL_SCENES);
  const [targetDurationSeconds, setTargetDurationSeconds] = useState<number>(30);
  const [isGeneratingDescription, setIsGeneratingDescription] = useState(false);

  // Playback & Synced Audio State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef(createParticles(135));
  const decodedAudioMapRef = useRef<Map<string, AudioBuffer>>(new Map());
  const playbackClockRef = useRef<{ startCtxTime: number }>({ startCtxTime: 0 });

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [webSpeechWordIdx, setWebSpeechWordIdx] = useState(-1);

  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [isSynthesizingAudio, setIsSynthesizingAudio] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileProgress, setCompileProgress] = useState<{ pct: number; label: string } | null>(
    null,
  );

  // Exports & Modals
  const [exportsList, setExportsList] = useState<CompiledVideoArtifact[]>([]);
  const [theaterOpen, setTheaterOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [uploadTargetArtifact, setUploadTargetArtifact] = useState<CompiledVideoArtifact | null>(
    null,
  );

  // YouTube Auth & Channel (persisted across reloads, crashes, and workflow errors)
  const [ytChannel, setYtChannel] = useState<YouTubeChannelInfo | null>(() =>
    getSavedYouTubeChannel(),
  );
  const [isSigningInYt, setIsSigningInYt] = useState(false);

  const activeSubscribeOutro = useMemo(
    () =>
      resolveSubscribeOutroConfig({
        enabled: settings.subscribeOutroEnabled,
        ytChannel,
        fallbackChannelName: settings.subscribeChannelNameOverride,
      }),
    [settings.subscribeOutroEnabled, settings.subscribeChannelNameOverride, ytChannel],
  );

  // Workflow Scheduler
  const [workflowRules, setWorkflowRules] = useState<WorkflowScheduleRule[]>(() => {
    try {
      const saved = localStorage.getItem('autotube_workflows_v2');
      if (!saved) return DEFAULT_WORKFLOW_RULES;
      const parsed = JSON.parse(saved) as WorkflowScheduleRule[];
      return parsed.map((r) => {
        const merged: WorkflowScheduleRule = {
          ...DEFAULT_WORKFLOW_RULES[0],
          ...r,
          videosPerRun: Math.max(1, Math.min(25, Number(r.videosPerRun) || 3)),
          customTopics: Array.isArray(r.customTopics) ? r.customTopics : [],
        };
        const isGenericDefaultName =
          !merged.name ||
          merged.name === 'Daily 3-Video Trends Automation' ||
          /^Custom Batch #\d+$/.test(merged.name);
        if (!merged.isCustomName || isGenericDefaultName) {
          merged.isCustomName = false;
          merged.name = buildDynamicWorkflowName(merged);
        }
        return merged;
      });
    } catch {
      return DEFAULT_WORKFLOW_RULES;
    }
  });
  const [workflowLogs, setWorkflowLogs] = useState<WorkflowRunLog[]>(() => {
    try {
      const raw = localStorage.getItem(WORKFLOW_LOGS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as WorkflowRunLog[];
      if (!Array.isArray(parsed)) return [];
      return parsed.slice(0, 20).map((entry) =>
        entry.status === 'running'
          ? {
              ...entry,
              status: 'failed' as const,
              message: `${entry.message} (Interrupted before completion — click Resume if checkpointed)`,
            }
          : entry,
      );
    } catch {
      return [];
    }
  });
  const [workflowCheckpoints, setWorkflowCheckpoints] = useState<Record<string, WorkflowCheckpoint>>(
    () => {
      try {
        const raw = localStorage.getItem('autotube_workflow_checkpoints_v1');
        return raw ? (JSON.parse(raw) as Record<string, WorkflowCheckpoint>) : {};
      } catch {
        return {};
      }
    },
  );
  const [isExecutingBatch, setIsExecutingBatch] = useState(false);

  const saveWorkflowCheckpoint = useCallback((cp: WorkflowCheckpoint) => {
    setWorkflowCheckpoints((prev) => {
      const next = { ...prev, [cp.ruleId]: cp };
      try {
        localStorage.setItem('autotube_workflow_checkpoints_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const clearWorkflowCheckpoint = useCallback((ruleId: string) => {
    setWorkflowCheckpoints((prev) => {
      if (!prev[ruleId]) return prev;
      const next = { ...prev };
      delete next[ruleId];
      try {
        localStorage.setItem('autotube_workflow_checkpoints_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  // Background-proof server job tracking + WakeLock refs
  const downloadedJobArtifactsRef = useRef<Set<string>>(new Set());
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const attachedJobIdRef = useRef<string | null>(null);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock && !wakeLockRef.current && document.visibilityState === 'visible') {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Unsupported or blocked in preview iframe — non-fatal
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      wakeLockRef.current = null;
    }
  }, []);

  // Unified Live Automation Progress Tracker
  const [automationTask, setAutomationTask] = useState<AutomationTaskState | null>(null);
  const stepTickerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopStepTicker = useCallback(() => {
    if (stepTickerRef.current) {
      clearInterval(stepTickerRef.current);
      stepTickerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopStepTicker();
  }, [stopStepTicker]);

  // Toast feedback
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(
    null,
  );

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    try {
      localStorage.setItem('autotube_settings_v3', JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem('autotube_workflows_v2', JSON.stringify(workflowRules));
    } catch {
      // Ignore storage quota issues
    }
  }, [workflowRules]);

  useEffect(() => {
    try {
      localStorage.setItem(
        WORKFLOW_LOGS_STORAGE_KEY,
        JSON.stringify(workflowLogs.slice(0, 20)),
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [workflowLogs]);

  // Load server provider capabilities & local OS English voices
  useEffect(() => {
    void fetchJsonWithRetry<ProviderAvailability>('/api/providers', undefined, {
      maxRetries: 2,
      timeoutMs: 8000,
    })
      .then(({ res, data }) => {
        if (res.ok && data) setAvailability(data);
      })
      .catch(() => {});

    const refreshVoices = () => setLocalEnglishVoices(getLocalEnglishVoices());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }, []);

  // Initialize Firebase Auth listener for YouTube permissions without clearing saved account on reload/errors
  useEffect(() => {
    return initYouTubeAuth((user, hasToken) => {
      if (user?.email) {
        setSettings((prev) =>
          prev.gmailNotifyEmail ? prev : { ...prev, gmailNotifyEmail: user.email || '' },
        );
      }
      if (hasToken) {
        void fetchAuthorizedYouTubeChannel()
          .then((ch) => {
            if (ch) {
              saveYouTubeChannel(ch, user?.email);
              setYtChannel(ch);
            }
          })
          .catch(() => {
            // Keep persisted ytChannel connected across network blips or 1-hour token expiry
          });
      }
    });
  }, []);

  const fetchShortsAndReelsTrends = useCallback(
    async (targetGeo: string, targetPlatform: ShortsTrendPlatformFilter = 'all') => {
      setIsLoadingTrends(true);
      try {
        const ytToken = getCachedYouTubeToken();
        const headers: Record<string, string> = ytToken
          ? { Authorization: `Bearer ${ytToken}` }
          : {};
        const { res, data } = await fetchJsonWithRetry<{
          trends?: TrendTopic[];
          error?: string;
        }>(
          `/api/trends?geo=${encodeURIComponent(targetGeo)}&platform=${encodeURIComponent(targetPlatform)}`,
          { headers },
        );
        if (!res.ok) throw new Error(data.error || 'Failed to fetch Shorts & Reels trends');
        setTrends(data.trends || []);
        const platformLabel =
          targetPlatform === 'youtube-shorts'
            ? 'YouTube Shorts'
            : targetPlatform === 'instagram-reels'
              ? 'Instagram Reels'
              : 'YouTube Shorts & Instagram Reels';
        setNotice({
          text: `Loaded ${(data.trends || []).length} trending ${platformLabel} viewer topics (${targetGeo}).`,
          tone: 'success',
        });
      } catch (err) {
        setNotice({
          text:
            err instanceof Error
              ? err.message
              : 'Unable to fetch YouTube Shorts & Instagram Reels trends',
          tone: 'error',
        });
      } finally {
        setIsLoadingTrends(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchShortsAndReelsTrends(
      initialSavedSearchRef.current.geo,
      initialSavedSearchRef.current.shortsPlatform,
    );
  }, [fetchShortsAndReelsTrends]);

  async function handleSearchNicheTrends(overridePlatform?: ShortsTrendPlatformFilter) {
    if (!nicheQuery.trim()) return;
    const activePlatform = overridePlatform ?? shortsPlatform;
    setIsLoadingTrends(true);
    try {
      const ytToken = getCachedYouTubeToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(ytToken ? { Authorization: `Bearer ${ytToken}` } : {}),
      };
      const { res, data } = await fetchJsonWithRetry<{
        trends?: TrendTopic[];
        error?: string;
      }>('/api/trends/niche', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          niche: nicheQuery.trim(),
          geo,
          platform: activePlatform,
        }),
      });
      if (!res.ok) throw new Error(data.error || 'Shorts & Reels trend search failed');
      setTrends(data.trends || []);
      const platformLabel =
        activePlatform === 'youtube-shorts'
          ? 'YouTube Shorts'
          : activePlatform === 'instagram-reels'
            ? 'Instagram Reels'
            : 'Shorts & Reels';
      setNotice({
        text: `Found ${(data.trends || []).length} viral ${platformLabel} topics people watch for "${nicheQuery.trim()}".`,
        tone: 'success',
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Shorts & Reels niche search error',
        tone: 'error',
      });
    } finally {
      setIsLoadingTrends(false);
    }
  }

  function computeOverallFromSteps(
    steps: AutomationStepProgress[],
    weights: number[],
    itemIndex = 1,
    totalItems = 1,
  ): number {
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;
    let itemPct = 0;
    steps.forEach((st, idx) => {
      const w = weights[idx] ?? 1;
      const p = st.status === 'completed' || st.status === 'skipped' ? 100 : st.percent;
      itemPct += (w / sumW) * p;
    });
    const combined = ((Math.max(1, itemIndex) - 1) * 100 + itemPct) / Math.max(1, totalItems);
    return Math.max(0, Math.min(100, Math.round(combined)));
  }

  function startSmoothStepTicker(
    taskId: string,
    stepId: string,
    weights: number[],
    maxPct = 88,
    onOverallUpdate?: (overall: number) => void,
  ) {
    stopStepTicker();
    stepTickerRef.current = setInterval(() => {
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId || prev.status !== 'running') return prev;
        const nextSteps = prev.steps.map((s) => {
          if (s.id !== stepId || s.status !== 'active') return s;
          const remaining = maxPct - s.percent;
          const bump = Math.max(1.2, remaining * 0.14);
          return { ...s, percent: Math.min(maxPct, Math.round((s.percent + bump) * 10) / 10) };
        });
        const overall = computeOverallFromSteps(
          nextSteps,
          weights,
          prev.currentItemIndex,
          prev.totalItems,
        );
        onOverallUpdate?.(overall);
        return { ...prev, steps: nextSteps, overallPercent: overall };
      });
    }, 260);
  }

  async function runAudioSynthesisAndLock(
    targetScenes = scenes,
    options?: { trackProgress?: boolean },
  ): Promise<VideoScene[]> {
    const trackStandalone = options?.trackProgress ?? true;
    const taskId = `tts_${Date.now()}`;
    const weights = [100];

    if (trackStandalone) {
      setAutomationTask({
        id: taskId,
        scope: 'workbench',
        title: `Synthesizing English Voice (${settings.ttsProvider})`,
        subtitle: `${targetScenes.length} scenes · ${videoTitle}`,
        currentItemIndex: 1,
        totalItems: 1,
        overallPercent: 10,
        status: 'running',
        startedAtMs: Date.now(),
        steps: [
          {
            id: 'tts',
            label: 'English Speech & Caption Sync',
            detail: `Synthesizing ${targetScenes.length} scenes via ${settings.ttsProvider}...`,
            status: 'active',
            percent: 10,
          },
        ],
      });
      startSmoothStepTicker(taskId, 'tts', weights, 90);
    }

    setIsSynthesizingAudio(true);
    decodedAudioMapRef.current = new Map();
    try {
      const { scenes: syncedScenes, decodedMap } = await synthesizeSynchronizedScenes({
        scenes: targetScenes,
        provider: settings.ttsProvider,
        voiceName: settings.voiceName,
        stylePrompt: settings.stylePrompt,
        speakingRate: settings.speakingRate,
      });
      decodedAudioMapRef.current = decodedMap;
      setScenes(syncedScenes);
      setCurrentTime(0);
      if (trackStandalone) {
        stopStepTicker();
        setAutomationTask((prev) =>
          prev && prev.id === taskId
            ? {
                ...prev,
                status: 'completed',
                overallPercent: 100,
                steps: prev.steps.map((s) => ({
                  ...s,
                  status: 'completed',
                  percent: 100,
                  detail: `Locked ${syncedScenes.length} audio clips`,
                })),
              }
            : prev,
        );
      }
      setNotice({
        text: `Synthesized crisp English speech (${settings.ttsProvider}) and locked all subtitle timestamps to exact audio duration.`,
        tone: 'success',
      });
      return syncedScenes;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'English TTS synthesis failed';
      const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
      const fallbackSynced = targetScenes.map((scene) => {
        const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
        const estDuration = Math.max(
          3,
          Math.round((words / (2.4 * settings.speakingRate)) * 10) / 10,
        );
        return {
          ...scene,
          durationSeconds: estDuration,
          audioDurationSeconds: estDuration,
          wordCues: buildLockedWordCues(scene.narration, estDuration),
        };
      });
      setScenes(fallbackSynced);
      setCurrentTime(0);
      if (trackStandalone) {
        stopStepTicker();
        setAutomationTask((prev) =>
          prev && prev.id === taskId
            ? {
                ...prev,
                status: 'failed',
                subtitle: msg,
                steps: prev.steps.map((s) => ({
                  ...s,
                  status: 'failed',
                  detail: msg.slice(0, 80),
                })),
              }
            : prev,
        );
      }
      setNotice({
        text: isQuota
          ? 'Gemini Neural TTS daily free-tier quota reached. Your new script & scenes are loaded — Browser English Speech fallback or another provider in Settings will speak the new script.'
          : msg,
        tone: 'error',
      });
      return fallbackSynced;
    } finally {
      setIsSynthesizingAudio(false);
    }
  }

  function inferMotifForTrend(text: string): VisualMotif {
    return matchBestMotifForText(text);
  }

  function buildScenesFromTrendHeadline(trend: TrendTopic, niche: string): VideoScene[] {
    const primaryMotif = inferMotifForTrend(`${trend.title} ${trend.headline} ${niche}`);
    const cleanHeadline = (trend.headline || trend.title).replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
    const topicName = trend.title.replace(/\s+/g, ' ').trim();
    const stamp = Date.now();

    const secondaryCandidate = inferMotifForTrend(`${cleanHeadline} ${niche}`);
    const secondaryMotif: VisualMotif =
      secondaryCandidate !== primaryMotif
        ? secondaryCandidate
        : primaryMotif === 'code'
          ? 'processor'
          : primaryMotif === 'processor'
            ? 'code'
            : primaryMotif === 'neural'
              ? 'code'
              : primaryMotif === 'finance'
                ? 'tech'
                : primaryMotif === 'science'
                  ? 'neural'
                  : primaryMotif;

    const drafts = [
      {
        narration: `Let us unpack ${topicName} and why this development marks a major shift in ${niche || 'the field'}.`,
        captionText: `Understanding ${topicName.slice(0, 34)}`,
        visualPrompt: `Detailed ${primaryMotif} animation illustrating ${topicName}`,
        motif: primaryMotif,
      },
      {
        narration: `At the core of the story: ${cleanHeadline}.`,
        captionText: cleanHeadline.split(/\s+/).slice(0, 6).join(' '),
        visualPrompt: `Focused ${secondaryMotif} visual breakdown of ${cleanHeadline}`,
        motif: secondaryMotif,
      },
      {
        narration: `What makes ${topicName} stand out is how it reshapes everyday capability, performance, and real-world scale.`,
        captionText: `How ${topicName.slice(0, 26)} changes everything`,
        visualPrompt: `Dynamic ${primaryMotif} architecture showing real-world impact of ${topicName}`,
        motif: primaryMotif,
      },
      {
        narration: `Understanding ${topicName} clearly shows where this technology and its real-world adoption are heading next.`,
        captionText: `The real takeaway on ${topicName.slice(0, 24)}`,
        visualPrompt: `High-contrast ${secondaryMotif} closing scene summarizing ${topicName}`,
        motif: secondaryMotif,
      },
    ];

    return drafts.map((d, idx) => ({
      id: `sc_${stamp}_${idx}`,
      sceneNumber: idx + 1,
      narration: d.narration,
      captionText: d.captionText,
      visualPrompt: d.visualPrompt,
      motif: d.motif,
      durationSeconds: 5,
      wordCues: buildLockedWordCues(d.narration, 5),
    }));
  }

  async function handleGenerateFromTrend(trend: TrendTopic) {
    // Immediate UI reset & visible update so clicking "Use Topic" changes title, scenes & audio right away
    stopAllScheduledAudio();
    decodedAudioMapRef.current = new Map();
    setIsPlaying(false);
    setCurrentTime(0);
    setResearchedSources([]);
    setSelectedTrendId(trend.id);
    setGeneratingTopicId(trend.id);
    setIsGeneratingScript(true);

    const taskId = `trend_${Date.now()}`;
    const weights = [55, 45];
    setAutomationTask({
      id: taskId,
      scope: 'workbench',
      title: `Topic Automation: "${trend.title}"`,
      subtitle: 'Generating subject-focused script, visuals & English voice...',
      currentItemIndex: 1,
      totalItems: 1,
      overallPercent: 8,
      status: 'running',
      startedAtMs: Date.now(),
      steps: [
        {
          id: 'script',
          label: 'Script & Visual Scenes',
          detail: `Drafting scenes for "${trend.title}"...`,
          status: 'active',
          percent: 12,
        },
        {
          id: 'tts',
          label: 'English Voice & Captions',
          detail: settings.autoSynthesizeOnTopicSelect ? 'Queued...' : 'Manual sync selected',
          status: settings.autoSynthesizeOnTopicSelect ? 'pending' : 'skipped',
          percent: settings.autoSynthesizeOnTopicSelect ? 0 : 100,
        },
      ],
    });
    startSmoothStepTicker(taskId, 'script', weights, 90);

    const immediateScenes = buildScenesFromTrendHeadline(trend, nicheQuery || 'Trending News');
    setVideoTitle(trend.title);
    setVideoDescription(
      `${trend.headline || trend.title}\n\nSource: ${trend.sourceName} (${trend.sourceUrl})`,
    );
    setVideoTags(
      Array.from(
        new Set(
          [...trend.title.split(/\s+/).slice(0, 4), nicheQuery, 'shorts']
            .map((t) => t.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase())
            .filter((t) => t.length > 2),
        ),
      ),
    );
    setScenes(immediateScenes);
    setNotice({
      text: `Switched video topic to "${trend.title}". Generating full script & English audio...`,
      tone: 'info',
    });

    let finalScenes = immediateScenes;
    let finalTitle = trend.title;
    let usedHeadlineFallback = false;
    let scriptErrorMsg = '';

    const desiredScenesCount =
      targetDurationSeconds <= 20
        ? 3
        : targetDurationSeconds <= 45
          ? 4
          : targetDurationSeconds <= 70
            ? 6
            : 8;

    try {
      const { res: scriptRes, data: scriptData } = await fetchJsonWithRetry<{
        script?: {
          title: string;
          description: string;
          tags: string[];
          scenes: Array<{
            sceneNumber: number;
            narration: string;
            captionText: string;
            visualPrompt: string;
            motif: VisualMotif;
          }>;
        };
        error?: string;
      }>('/api/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: trend.title,
          niche: nicheQuery || 'Trending News',
          headlineContext: trend.headline || trend.title,
          sourceUrl: trend.sourceUrl,
          aspectRatio: settings.aspectRatio,
          sceneCount: desiredScenesCount,
          targetDurationSeconds,
        }),
      });
      if (!scriptRes.ok || !scriptData.script) {
        throw new Error(scriptData.error || 'Failed to generate script');
      }

      const generated = scriptData.script;

      const perSceneDuration = Math.max(
        3,
        Number((targetDurationSeconds / Math.max(1, generated.scenes.length)).toFixed(1)),
      );
      const rawScenes: VideoScene[] = generated.scenes.map((s, idx) => ({
        id: `sc_${Date.now()}_${idx}`,
        sceneNumber: s.sceneNumber || idx + 1,
        narration: s.narration,
        captionText: s.captionText,
        visualPrompt: s.visualPrompt,
        motif: s.motif || inferMotifForTrend(`${trend.title} ${s.visualPrompt} ${s.narration}`),
        durationSeconds: perSceneDuration,
        wordCues: buildLockedWordCues(s.narration, perSceneDuration),
      }));

      finalScenes = rawScenes;
      finalTitle = generated.title;
      setVideoTitle(generated.title);
      setVideoDescription(
        `${generated.description}\n\nSource: ${trend.sourceName} (${trend.sourceUrl})`,
      );
      setVideoTags(generated.tags || [nicheQuery]);
      setScenes(rawScenes);
      setCurrentTime(0);

      stopStepTicker();
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === 'script'
            ? {
                ...s,
                status: 'completed' as const,
                percent: 100,
                detail: `Created ${rawScenes.length} scenes`,
              }
            : s.id === 'tts' && settings.autoSynthesizeOnTopicSelect
              ? {
                  ...s,
                  status: 'active' as const,
                  percent: 8,
                  detail: `Synthesizing ${settings.ttsProvider} speech...`,
                }
              : s,
        );
        return {
          ...prev,
          steps: nextSteps,
          overallPercent: computeOverallFromSteps(nextSteps, weights),
        };
      });
    } catch (err) {
      usedHeadlineFallback = true;
      scriptErrorMsg = err instanceof Error ? err.message : 'Script API unavailable';
      stopStepTicker();
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === 'script'
            ? {
                ...s,
                status: 'completed' as const,
                percent: 100,
                detail: 'Used headline scene draft',
              }
            : s.id === 'tts' && settings.autoSynthesizeOnTopicSelect
              ? {
                  ...s,
                  status: 'active' as const,
                  percent: 8,
                  detail: `Synthesizing ${settings.ttsProvider} speech...`,
                }
              : s,
        );
        return {
          ...prev,
          steps: nextSteps,
          overallPercent: computeOverallFromSteps(nextSteps, weights),
        };
      });
    } finally {
      setIsGeneratingScript(false);
    }

    try {
      if (settings.autoSynthesizeOnTopicSelect) {
        startSmoothStepTicker(taskId, 'tts', weights, 90);
        await runAudioSynthesisAndLock(finalScenes, { trackProgress: false });
        stopStepTicker();
        setAutomationTask((prev) =>
          prev && prev.id === taskId
            ? {
                ...prev,
                status: 'completed',
                overallPercent: 100,
                subtitle: `Ready: "${finalTitle}"`,
                steps: prev.steps.map((s) =>
                  s.id === 'tts'
                    ? {
                        ...s,
                        status: 'completed',
                        percent: 100,
                        detail: `Locked ${finalScenes.length} scene cues`,
                      }
                    : s,
                ),
              }
            : prev,
        );
      } else {
        setAutomationTask((prev) =>
          prev && prev.id === taskId
            ? { ...prev, status: 'completed', overallPercent: 100, subtitle: `Script ready: "${finalTitle}"` }
            : prev,
        );
      }

      if (usedHeadlineFallback) {
        setNotice({
          text: `Loaded ${finalScenes.length} scenes for "${finalTitle}" (${scriptErrorMsg.slice(0, 90)}).`,
          tone: 'info',
        });
      } else if (!settings.autoSynthesizeOnTopicSelect) {
        setNotice({
          text: `Loaded new script & ${finalScenes.length} scenes for "${finalTitle}". Click Sync English Voice to generate audio.`,
          tone: 'success',
        });
      }
    } finally {
      stopStepTicker();
      setGeneratingTopicId(null);
    }
  }

  async function handleGenerateFromCustomTopic() {
    const cleanTopic = customTopicText.trim();
    if (!cleanTopic || isGeneratingCustomTopic || isGeneratingScript) return;

    stopAllScheduledAudio();
    decodedAudioMapRef.current = new Map();
    setIsPlaying(false);
    setCurrentTime(0);
    setSelectedTrendId(null);
    setResearchedSources([]);
    setIsGeneratingCustomTopic(true);
    setIsGeneratingScript(true);

    const taskId = `custom_${Date.now()}`;
    const weights = [30, 40, 30];
    setAutomationTask({
      id: taskId,
      scope: 'workbench',
      title: `Custom Topic Automation: "${cleanTopic}"`,
      subtitle: 'Searching verified facts, writing scenes & synthesizing English voice...',
      currentItemIndex: 1,
      totalItems: 1,
      overallPercent: 5,
      status: 'running',
      startedAtMs: Date.now(),
      steps: [
        {
          id: 'facts',
          label: 'Searching Facts & Sources',
          detail: `Querying Wikipedia & Google News for "${cleanTopic}"...`,
          status: 'active',
          percent: 10,
        },
        {
          id: 'script',
          label: 'Writing Script & Visuals',
          detail: 'Waiting for researched facts...',
          status: 'pending',
          percent: 0,
        },
        {
          id: 'tts',
          label: 'English Voice & Captions',
          detail: 'Waiting for script...',
          status: 'pending',
          percent: 0,
        },
      ],
    });
    startSmoothStepTicker(taskId, 'facts', weights, 88);

    const immediateCustomScenes = buildScenesFromTrendHeadline(
      {
        id: `custom_draft_${Date.now()}`,
        title: cleanTopic,
        headline: customTopicNotes.trim() || cleanTopic,
        traffic: 'Custom Topic',
        publishedAt: new Date().toUTCString(),
        sourceName: 'Custom Topic',
        sourceUrl: '',
        origin: 'shorts-reels',
      },
      customTopicNotes.trim() || cleanTopic,
    );
    setVideoTitle(cleanTopic);
    setVideoDescription(
      customTopicNotes.trim() || `Fact-checked explainer exploring ${cleanTopic}.`,
    );
    setVideoTags(
      Array.from(
        new Set(
          [...cleanTopic.split(/\s+/).slice(0, 5), 'facts', 'explainer']
            .map((t) => t.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase())
            .filter((t) => t.length > 2),
        ),
      ),
    );
    setScenes(immediateCustomScenes);

    const desiredScenesCount =
      targetDurationSeconds <= 20
        ? 3
        : targetDurationSeconds <= 45
          ? 4
          : targetDurationSeconds <= 70
            ? 6
            : 8;

    setNotice({
      text: `Searching verified facts & building full video + audio for "${cleanTopic}"...`,
      tone: 'info',
    });

    let finalScenes = immediateCustomScenes;
    let finalTitle = cleanTopic;
    let customErrMsg = '';

    try {
      // Step 1: Real Fact Search
      let precomputedResearch: {
        contextLines: string[];
        sources: Array<{ title: string; uri: string }>;
      } = { contextLines: [], sources: [] };
      try {
        const { res: factRes, data: factJson } = await fetchJsonWithRetry<{
          contextLines?: string[];
          sources?: Array<{ title: string; uri: string }>;
        }>('/api/research-facts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: cleanTopic }),
        });
        if (factRes.ok) {
          precomputedResearch = {
            contextLines: factJson.contextLines || [],
            sources: factJson.sources || [],
          };
        }
      } catch {
        // Proceed gracefully to AI script generation
      }

      stopStepTicker();
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === 'facts'
            ? {
                ...s,
                status: 'completed' as const,
                percent: 100,
                detail: `Found ${precomputedResearch.contextLines.length} facts · ${precomputedResearch.sources.length} sources`,
              }
            : s.id === 'script'
              ? {
                  ...s,
                  status: 'active' as const,
                  percent: 10,
                  detail: `Writing ${desiredScenesCount} fact-grounded scenes...`,
                }
              : s,
        );
        return {
          ...prev,
          steps: nextSteps,
          overallPercent: computeOverallFromSteps(nextSteps, weights),
        };
      });
      startSmoothStepTicker(taskId, 'script', weights, 90);

      // Step 2: Script & Visual Scenes using researched facts
      const { res, data } = await fetchJsonWithRetry<{
        script?: {
          title: string;
          description: string;
          tags: string[];
          researchedFacts?: string[];
          scenes: Array<{
            sceneNumber: number;
            narration: string;
            captionText: string;
            visualPrompt: string;
            motif: VisualMotif;
          }>;
        };
        sources?: Array<{ title: string; uri: string }>;
        error?: string;
      }>('/api/custom-topic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          customNotes: customTopicNotes.trim() || undefined,
          aspectRatio: settings.aspectRatio,
          sceneCount: desiredScenesCount,
          targetDurationSeconds,
          useSearchResearch: true,
          precomputedResearch,
        }),
      });
      if (!res.ok || !data.script) {
        throw new Error(data.error || 'Custom topic research failed');
      }

      const generated = data.script;
      const sources = (data.sources || []) as Array<{ title: string; uri: string }>;

      const perSceneDuration = Math.max(
        3,
        Number((targetDurationSeconds / Math.max(1, generated.scenes.length)).toFixed(1)),
      );
      const fallbackMotif = inferMotifForTrend(cleanTopic);

      const rawScenes: VideoScene[] = generated.scenes.map((s, idx) => ({
        id: `sc_custom_${Date.now()}_${idx}`,
        sceneNumber: s.sceneNumber || idx + 1,
        narration: s.narration,
        captionText: s.captionText,
        visualPrompt: s.visualPrompt,
        motif: s.motif || fallbackMotif,
        durationSeconds: perSceneDuration,
        wordCues: buildLockedWordCues(s.narration, perSceneDuration),
      }));

      const factBlock =
        generated.researchedFacts && generated.researchedFacts.length > 0
          ? `\n\nKey Verified Facts:\n${generated.researchedFacts.map((f) => `• ${f}`).join('\n')}`
          : '';
      const sourceBlock =
        sources.length > 0
          ? `\n\nSources:\n${sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n')}`
          : '';

      finalScenes = rawScenes;
      finalTitle = generated.title || cleanTopic;
      setVideoTitle(finalTitle);
      setVideoDescription(`${generated.description || cleanTopic}${factBlock}${sourceBlock}`);
      setVideoTags(generated.tags?.length ? generated.tags : [cleanTopic.toLowerCase(), 'facts']);
      setScenes(rawScenes);
      setResearchedSources(sources);
      setCurrentTime(0);

      stopStepTicker();
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === 'script'
            ? {
                ...s,
                status: 'completed' as const,
                percent: 100,
                detail: `Generated ${rawScenes.length} scenes`,
              }
            : s.id === 'tts'
              ? {
                  ...s,
                  status: 'active' as const,
                  percent: 10,
                  detail: `Synthesizing ${settings.ttsProvider} speech...`,
                }
              : s,
        );
        return {
          ...prev,
          steps: nextSteps,
          overallPercent: computeOverallFromSteps(nextSteps, weights),
        };
      });
    } catch (err) {
      customErrMsg = err instanceof Error ? err.message : 'Unable to research custom topic';
      stopStepTicker();
      setAutomationTask((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const nextSteps = prev.steps.map((s) =>
          s.id === 'script'
            ? {
                ...s,
                status: 'completed' as const,
                percent: 100,
                detail: 'Used fallback topic scenes',
              }
            : s.id === 'tts'
              ? {
                  ...s,
                  status: 'active' as const,
                  percent: 10,
                  detail: `Synthesizing ${settings.ttsProvider} speech...`,
                }
              : s,
        );
        return {
          ...prev,
          steps: nextSteps,
          overallPercent: computeOverallFromSteps(nextSteps, weights),
        };
      });
    } finally {
      setIsGeneratingScript(false);
    }

    try {
      startSmoothStepTicker(taskId, 'tts', weights, 90);
      await runAudioSynthesisAndLock(finalScenes, { trackProgress: false });
      stopStepTicker();
      setAutomationTask((prev) =>
        prev && prev.id === taskId
          ? {
              ...prev,
              status: customErrMsg ? 'failed' : 'completed',
              overallPercent: customErrMsg ? prev.overallPercent : 100,
              subtitle: customErrMsg
                ? `Loaded "${cleanTopic}" with fallback script`
                : `Ready: "${finalTitle}" with synced audio & captions`,
              steps: prev.steps.map((s) =>
                s.id === 'tts'
                  ? {
                      ...s,
                      status: 'completed',
                      percent: 100,
                      detail: `Locked ${finalScenes.length} audio clips`,
                    }
                  : s,
              ),
            }
          : prev,
      );
      if (customErrMsg) {
        setNotice({
          text: `Loaded custom topic "${cleanTopic}" (${customErrMsg.slice(0, 110)}).`,
          tone: 'error',
        });
      }
    } finally {
      stopStepTicker();
      setIsGeneratingCustomTopic(false);
    }
  }

  // Real-time Canvas Preview Loop locked to AudioContext clock when playing
  const totalDuration = getTotalScenesDuration(scenes);
  const stageWidth = settings.aspectRatio === '9:16' ? 720 : 1280;
  const stageHeight = settings.aspectRatio === '9:16' ? 1280 : 720;

  const currentTimeRef = useRef(currentTime);
  const isPlayingRef = useRef(isPlaying);
  const webSpeechWordIdxRef = useRef(webSpeechWordIdx);
  const usingWebSpeechPlayRef = useRef(false);
  const cancelWorkbenchSpeechRef = useRef<(() => void) | null>(null);
  const lastWorkbenchTimeSyncRef = useRef(0);
  currentTimeRef.current = currentTime;
  isPlayingRef.current = isPlaying;
  webSpeechWordIdxRef.current = webSpeechWordIdx;

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const cCtx = canvas.getContext('2d');
        if (cCtx) {
          let t = currentTimeRef.current;
          if (isPlayingRef.current && !usingWebSpeechPlayRef.current) {
            const { ctx } = getAudioEngineContext();
            t = Math.max(0, ctx.currentTime - playbackClockRef.current.startCtxTime);
            let ended = false;
            if (t >= totalDuration) {
              t = totalDuration;
              ended = true;
              isPlayingRef.current = false;
              setIsPlaying(false);
              stopAllScheduledAudio();
            }
            currentTimeRef.current = t;
            const nowMs = performance.now();
            if (ended || nowMs - lastWorkbenchTimeSyncRef.current >= 66) {
              lastWorkbenchTimeSyncRef.current = nowMs;
              setCurrentTime(t);
            }
          }

          renderProceduralVideoFrame({
            ctx: cCtx,
            width: stageWidth,
            height: stageHeight,
            scenes,
            particles: particlesRef.current,
            currentTime: Math.min(totalDuration, t),
            captionStyle: settings.captionStyle,
            captionFontScale: settings.captionFontScale,
            webSpeechActiveWordIndex: usingWebSpeechPlayRef.current
              ? webSpeechWordIdxRef.current
              : -1,
            subscribeOutro: activeSubscribeOutro,
          });
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    totalDuration,
    scenes,
    stageWidth,
    stageHeight,
    settings.captionStyle,
    settings.captionFontScale,
    activeSubscribeOutro,
  ]);

  function startWorkbenchWebSpeech(targetScenes: VideoScene[], offsetSec: number, voice: string) {
    usingWebSpeechPlayRef.current = true;
    isPlayingRef.current = true;
    setIsPlaying(true);
    cancelWorkbenchSpeechRef.current?.();
    cancelWorkbenchSpeechRef.current = speakScenesWithWebSpeech({
      scenes: targetScenes,
      startAtSeconds: offsetSec,
      voiceName: voice,
      speakingRate: settings.speakingRate,
      onTick: (timelineSec, localWordIdx) => {
        currentTimeRef.current = timelineSec;
        setCurrentTime(timelineSec);
        webSpeechWordIdxRef.current = localWordIdx;
        setWebSpeechWordIdx(localWordIdx);
      },
      onEnd: () => {
        usingWebSpeechPlayRef.current = false;
        isPlayingRef.current = false;
        setIsPlaying(false);
        webSpeechWordIdxRef.current = -1;
        setWebSpeechWordIdx(-1);
      },
    });
  }

  async function handlePlayPause() {
    if (isPlaying) {
      cancelWorkbenchSpeechRef.current?.();
      cancelWorkbenchSpeechRef.current = null;
      usingWebSpeechPlayRef.current = false;
      stopAllScheduledAudio();
      isPlayingRef.current = false;
      setIsPlaying(false);
      return;
    }

    const resumeOffset = currentTime >= totalDuration - 0.1 ? 0 : currentTime;

    if (settings.ttsProvider === 'webspeech') {
      try {
        startWorkbenchWebSpeech(scenes, resumeOffset, settings.voiceName);
      } catch (err) {
        usingWebSpeechPlayRef.current = false;
        isPlayingRef.current = false;
        setIsPlaying(false);
        setNotice({
          text: err instanceof Error ? err.message : 'Browser Web Speech unavailable',
          tone: 'error',
        });
      }
      return;
    }

    // Ensure every active scene has its real decoded English audio buffer before playing
    let activeScenes = scenes;
    const missingPlayAudio = scenes.some((s) => !decodedAudioMapRef.current.has(s.id));
    if (missingPlayAudio) {
      activeScenes = await runAudioSynthesisAndLock(scenes);
      if (decodedAudioMapRef.current.size === 0) {
        if (getLocalEnglishVoices().length > 0) {
          startWorkbenchWebSpeech(activeScenes, 0, '');
        }
        return;
      }
    }

    const startOffset = currentTime >= getTotalScenesDuration(activeScenes) - 0.1 ? 0 : currentTime;
    const { ctx } = getAudioEngineContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore
      }
    }
    usingWebSpeechPlayRef.current = false;
    const { audioStartCtxTime } = scheduleSceneAudioPlayback({
      scenes: activeScenes,
      decodedMap: decodedAudioMapRef.current,
      startAtSeconds: startOffset,
      ambientBedEnabled: settings.ambientBedEnabled,
      speakingRate: settings.speakingRate,
    });
    playbackClockRef.current = { startCtxTime: audioStartCtxTime - startOffset };
    currentTimeRef.current = startOffset;
    setCurrentTime(startOffset);
    isPlayingRef.current = true;
    setIsPlaying(true);
  }

  const attachAndMonitorServerJob = useCallback(
    async (jobRef: PersistedServerJobRef): Promise<CompiledVideoArtifact | null> => {
      attachedJobIdRef.current = jobRef.jobId;
      try {
        localStorage.setItem(ACTIVE_SERVER_JOB_KEY, JSON.stringify(jobRef));
      } catch {
        // Ignore storage errors
      }
      void acquireWakeLock();

      let appliedSyncedScenes = false;
      let firstArtifact: CompiledVideoArtifact | null = null;
      let transientErrors = 0;

      const updateLogEntry = (patch: Partial<WorkflowRunLog>) => {
        if (jobRef.kind !== 'workflow' || !jobRef.logId) return;
        setWorkflowLogs((prev) => {
          const exists = prev.some((l) => l.id === jobRef.logId);
          if (!exists) {
            return [
              {
                id: jobRef.logId!,
                timestamp: new Date().toLocaleString(),
                ruleId: jobRef.ruleId,
                ruleName: jobRef.ruleName || 'Automated Workflow',
                status: 'running',
                message: 'Running automated batch uninterrupted on server...',
                progressPercent: 0,
                uploadedVideoIds: [],
                ...patch,
              },
              ...prev,
            ];
          }
          return prev.map((l) => (l.id === jobRef.logId ? { ...l, ...patch } : l));
        });
      };

      const fetchCompletedArtifacts = async (job: ServerJobSnapshot) => {
        for (const meta of job.artifacts || []) {
          const artKey = `${job.jobId}_${meta.index}`;
          if (!downloadedJobArtifactsRef.current.has(artKey)) {
            downloadedJobArtifactsRef.current.add(artKey);
            try {
              const vRes = await fetch(`/api/jobs/${job.jobId}/video/${meta.index}`);
              if (!vRes.ok) {
                downloadedJobArtifactsRef.current.delete(artKey);
                continue;
              }
              const blob = await vRes.blob();
              const artifact: CompiledVideoArtifact = {
                id: `srv_${job.jobId}_${meta.index}`,
                title: meta.title,
                description: meta.description,
                tags: meta.tags,
                filename: meta.filename,
                mimeType: meta.mimeType || 'video/mp4',
                sizeBytes: blob.size || meta.sizeBytes,
                durationSeconds: meta.durationSeconds,
                resolution: meta.resolution,
                blob,
                objectUrl: URL.createObjectURL(blob),
                createdAt: meta.createdAt,
                youtubeResult: meta.youtubeResult,
              };
              if (!firstArtifact) firstArtifact = artifact;
              setExportsList((prev) =>
                prev.some((x) => x.id === artifact.id) ? prev : [artifact, ...prev],
              );
            } catch {
              downloadedJobArtifactsRef.current.delete(artKey);
            }
          } else if (meta.youtubeResult) {
            const targetId = `srv_${job.jobId}_${meta.index}`;
            setExportsList((prev) =>
              prev.map((x) =>
                x.id === targetId && !x.youtubeResult
                  ? { ...x, youtubeResult: meta.youtubeResult }
                  : x,
              ),
            );
          }
        }
      };

      return new Promise<CompiledVideoArtifact | null>((resolve) => {
        let timerId: ReturnType<typeof setInterval> | null = null;
        let inFlight = false;
        let settled = false;

        const cleanup = (clearStorage: boolean) => {
          if (settled) return;
          settled = true;
          if (timerId) clearInterval(timerId);
          document.removeEventListener('visibilitychange', handleWakeResync);
          window.removeEventListener('focus', handleWakeResync);
          if (clearStorage) {
            try {
              const raw = localStorage.getItem(ACTIVE_SERVER_JOB_KEY);
              if (raw) {
                const parsed = JSON.parse(raw) as PersistedServerJobRef;
                if (parsed.jobId === jobRef.jobId) {
                  localStorage.removeItem(ACTIVE_SERVER_JOB_KEY);
                }
              }
            } catch {
              // Ignore
            }
          }
          if (attachedJobIdRef.current === jobRef.jobId) {
            attachedJobIdRef.current = null;
          }
          void releaseWakeLock();
        };

        const pollOnce = async () => {
          if (settled || inFlight) return;
          inFlight = true;
          try {
            const res = await fetch(`/api/jobs/${encodeURIComponent(jobRef.jobId)}`, {
              cache: 'no-store',
              signal: AbortSignal.timeout(10000),
            });
            if (res.status === 404) {
              cleanup(true);
              if (jobRef.kind === 'compile') setIsCompiling(false);
              if (jobRef.kind === 'workflow') setIsExecutingBatch(false);
              resolve(null);
              return;
            }
            if (!res.ok) {
              throw new Error(`Status check returned HTTP ${res.status}`);
            }
            const data = (await res.json()) as { job?: ServerJobSnapshot };
            const job = data.job;
            if (!job) throw new Error('Empty job snapshot');
            transientErrors = 0;

            setAutomationTask({
              id: job.jobId,
              scope: job.kind === 'workflow' ? 'workflow' : 'workbench',
              ruleId: job.ruleId || jobRef.ruleId,
              canResume: Boolean(job.canResume),
              title: job.title,
              subtitle: job.subtitle,
              currentItemIndex: job.currentItemIndex,
              totalItems: job.totalItems,
              overallPercent: job.overallPercent,
              status: job.status,
              startedAtMs: jobRef.startedAtMs,
              steps: job.steps,
            });

            if (job.kind === 'compile') {
              const activeStep = job.steps.find((s) => s.status === 'active');
              setCompileProgress({
                pct: job.overallPercent,
                label: activeStep?.detail || job.subtitle,
              });
              if (!appliedSyncedScenes && job.syncedScenes && job.syncedScenes.length > 0) {
                appliedSyncedScenes = true;
                setScenes(job.syncedScenes);
                setCurrentTime(0);
              }
            }

            if (job.kind === 'workflow') {
              if (job.checkpoint) {
                saveWorkflowCheckpoint(job.checkpoint);
              } else if (job.status === 'completed' && (job.ruleId || jobRef.ruleId)) {
                clearWorkflowCheckpoint(job.ruleId || jobRef.ruleId!);
              }

              const lastLog =
                job.logMessages && job.logMessages.length > 0
                  ? job.logMessages[job.logMessages.length - 1]
                  : job.subtitle;
              updateLogEntry({
                status: job.status,
                progressPercent: job.overallPercent,
                uploadedVideoIds: job.uploadedVideoIds || [],
                message: lastLog,
              });
            }

            if ((job.artifacts || []).length > 0) {
              await fetchCompletedArtifacts(job);
            }

            if (job.status === 'completed') {
              cleanup(true);
              if (job.kind === 'compile') {
                setIsCompiling(false);
                if (firstArtifact) {
                  setNotice({
                    text: `Compiled "${firstArtifact.filename}" (${(firstArtifact.sizeBytes / (1024 * 1024)).toFixed(2)} MB) with continuous full-length English audio & subtitles.`,
                    tone: 'success',
                  });
                }
              } else {
                setIsExecutingBatch(false);
                setNotice({
                  text: `Automated workflow "${job.ruleName || jobRef.ruleName || 'Batch'}" completed ${job.totalItems} video(s).`,
                  tone: 'success',
                });
              }
              resolve(firstArtifact);
            } else if (job.status === 'failed') {
              cleanup(true);
              const errMsg = job.subtitle || job.errorMessage || 'Background job failed';
              if (job.kind === 'compile') {
                setIsCompiling(false);
                setNotice({ text: errMsg, tone: 'error' });
              } else {
                setIsExecutingBatch(false);
                setNotice({
                  text: `${errMsg}. Click Resume Where It Failed to continue from this exact point.`,
                  tone: 'error',
                });
              }
              resolve(null);
            }
          } catch {
            transientErrors += 1;
            if (transientErrors >= 25) {
              cleanup(false);
              if (jobRef.kind === 'compile') setIsCompiling(false);
              if (jobRef.kind === 'workflow') setIsExecutingBatch(false);
              setNotice({
                text: 'Connection paused while app was backgrounded. Reopening will automatically resync completed videos.',
                tone: 'info',
              });
              resolve(null);
            }
          } finally {
            inFlight = false;
          }
        };

        const handleWakeResync = () => {
          if (document.visibilityState === 'visible') {
            void acquireWakeLock();
            void pollOnce();
          }
        };

        document.addEventListener('visibilitychange', handleWakeResync);
        window.addEventListener('focus', handleWakeResync);
        timerId = setInterval(() => {
          void pollOnce();
        }, 900);
        void pollOnce();
      });
    },
    [acquireWakeLock, releaseWakeLock, saveWorkflowCheckpoint, clearWorkflowCheckpoint],
  );

  // Resume polling any background job if the app reloaded/reopened while exporting or running a batch
  useEffect(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_SERVER_JOB_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as PersistedServerJobRef;
      if (!saved?.jobId) return;
      if (Date.now() - saved.startedAtMs > 60 * 60 * 1000) {
        localStorage.removeItem(ACTIVE_SERVER_JOB_KEY);
        return;
      }
      if (saved.kind === 'compile') setIsCompiling(true);
      if (saved.kind === 'workflow') setIsExecutingBatch(true);
      void attachAndMonitorServerJob(saved);
    } catch {
      // Ignore storage corruption
    }
  }, [attachAndMonitorServerJob]);

  async function handleCompileCurrentVideo(): Promise<CompiledVideoArtifact | null> {
    if (isCompiling) return null;
    stopAllScheduledAudio();
    setIsPlaying(false);
    setIsCompiling(true);
    setCompileProgress({ pct: 5, label: 'Submitting background MP4 + audio job to server...' });

    if (settings.ttsProvider === 'webspeech' && decodedAudioMapRef.current.size === 0) {
      setNotice({
        text: 'Note: Browser Web Speech cannot be recorded by servers/browsers — switch to Gemini Neural TTS in Settings to embed voice audio inside exported MP4 files.',
        tone: 'info',
      });
    }

    const startedAtMs = Date.now();
    const needsSynthesis =
      settings.ttsProvider !== 'webspeech' &&
      scenes.some((s) => !decodedAudioMapRef.current.has(s.id));

    try {
      const sanitizedScenes = scenes.map((s) => ({
        id: s.id,
        sceneNumber: s.sceneNumber,
        narration: s.narration,
        captionText: s.captionText,
        visualPrompt: s.visualPrompt,
        motif: s.motif,
        accentColor: s.accentColor,
        customBackgroundUrl: s.customBackgroundUrl,
        durationSeconds: s.durationSeconds,
      }));

      const { res, data } = await fetchJsonWithRetry<{ jobId?: string; error?: string }>(
        '/api/jobs/compile',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: videoTitle,
            description: videoDescription,
            tags: videoTags,
            scenes: sanitizedScenes,
            aspectRatio: settings.aspectRatio,
            captionStyle: settings.captionStyle,
            captionFontScale: settings.captionFontScale,
            ambientBedEnabled: settings.ambientBedEnabled,
            speakingRate: settings.speakingRate,
            exportQuality: settings.exportQuality,
            ttsProvider: settings.ttsProvider,
            voiceName: settings.voiceName,
            stylePrompt: settings.stylePrompt,
            needsTts: needsSynthesis,
            subscribeOutro: activeSubscribeOutro,
          }),
        },
        { maxRetries: 2, timeoutMs: 12000 },
      );

      if (!res.ok || !data.jobId) {
        throw new Error(data.error || 'Failed to start background server compile job');
      }

      return await attachAndMonitorServerJob({
        jobId: data.jobId,
        kind: 'compile',
        startedAtMs,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // If server job endpoint was unreachable (e.g. offline), fall back to local compiler
      if (/fetch|network|timeout|abort/i.test(msg)) {
        try {
          let activeScenes = scenes;
          if (needsSynthesis) {
            activeScenes = await runAudioSynthesisAndLock(scenes, { trackProgress: false });
          }
          const compiled = await compileSynchronizedVideoBlob({
            title: videoTitle,
            description: videoDescription,
            tags: videoTags,
            scenes: activeScenes,
            decodedAudioMap: decodedAudioMapRef.current,
            particles: particlesRef.current,
            aspectRatio: settings.aspectRatio,
            captionStyle: settings.captionStyle,
            captionFontScale: settings.captionFontScale,
            ambientBedEnabled: settings.ambientBedEnabled,
            speakingRate: settings.speakingRate,
            exportQuality: settings.exportQuality,
            subscribeOutro: activeSubscribeOutro,
            onProgress: (pct, label) => setCompileProgress({ pct, label }),
          });
          const artifact: CompiledVideoArtifact = {
            id: `vid_${Date.now()}`,
            title: videoTitle,
            description: videoDescription,
            tags: videoTags,
            filename: compiled.filename,
            mimeType: compiled.mimeType,
            sizeBytes: compiled.blob.size,
            durationSeconds: compiled.durationSeconds,
            resolution: compiled.resolution,
            blob: compiled.blob,
            objectUrl: URL.createObjectURL(compiled.blob),
            createdAt: new Date().toLocaleTimeString(),
          };
          setExportsList((prev) => [artifact, ...prev]);
          setIsCompiling(false);
          setNotice({
            text: `Compiled "${artifact.filename}" (${(artifact.sizeBytes / (1024 * 1024)).toFixed(2)} MB).`,
            tone: 'success',
          });
          return artifact;
        } catch (fallbackErr) {
          setIsCompiling(false);
          setNotice({
            text: fallbackErr instanceof Error ? fallbackErr.message : 'Video compilation failed',
            tone: 'error',
          });
          return null;
        }
      }

      setIsCompiling(false);
      setNotice({
        text: msg || 'Video compilation failed',
        tone: 'error',
      });
      return null;
    }
  }

  async function handleConnectYouTube() {
    setIsSigningInYt(true);
    try {
      const { user } = await signInWithYouTubePermission(getSavedYouTubeEmail());
      if (user.email) {
        setSettings((prev) => ({
          ...prev,
          gmailNotifyEmail: prev.gmailNotifyEmail || user.email || '',
        }));
      }
      const ch = await fetchAuthorizedYouTubeChannel();
      if (ch) {
        saveYouTubeChannel(ch, user.email);
        setYtChannel(ch);
      }
      setNotice({
        text: ch
          ? `Connected YouTube Channel: ${ch.title} (direct upload permission active).`
          : 'Signed in with Google YouTube permissions.',
        tone: 'success',
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Google YouTube sign-in failed',
        tone: 'error',
      });
    } finally {
      setIsSigningInYt(false);
    }
  }

  // Automated Workflow Execution on Server (continues uninterrupted if app is minimized or backgrounded)
  const executeAutomatedBatch = useCallback(
    async (
      rule: WorkflowScheduleRule,
      options?: { resume?: boolean; isScheduled?: boolean },
    ) => {
      if (isExecutingBatch) return;
      setIsExecutingBatch(true);
      const logId = `wlog_${Date.now()}`;
      const startedAtMs = Date.now();

      const existingCp = options?.resume ? workflowCheckpoints[rule.id] : undefined;
      const isResuming = Boolean(options?.resume && existingCp && existingCp.workItems.length > 0);
      if (!isResuming) {
        clearWorkflowCheckpoint(rule.id);
      }

      setWorkflowLogs((prev) => [
        {
          id: logId,
          timestamp: new Date().toLocaleString(),
          ruleId: rule.id,
          ruleName: rule.name,
          status: 'running',
          message: isResuming
            ? `Resuming background workflow from Video ${(existingCp?.currentVideoIndex ?? 0) + 1}/${existingCp?.totalCount ?? rule.videosPerRun}...`
            : 'Starting background-proof workflow on server...',
          progressPercent: isResuming
            ? Math.round(
                ((existingCp?.currentVideoIndex ?? 0) / Math.max(1, existingCp?.totalCount ?? 1)) *
                  100,
              )
            : 2,
          uploadedVideoIds: [],
        },
        ...prev,
      ]);

      try {
        let ytToken: string | null = null;
        if (rule.autoUploadToYouTube && ytChannel) {
          ytToken = getCachedYouTubeToken();
          if (!ytToken && !options?.isScheduled) {
            try {
              ytToken = await ensureFreshYouTubeToken();
            } catch (authErr) {
              throw new Error(
                authErr instanceof Error
                  ? `Google upload session needed (${authErr.message}). Your account stays connected—click Resume.`
                  : 'Google YouTube upload token expired. Your account stays connected—click Resume to refresh upload permission.',
              );
            }
          }
        }
        const { res, data } = await fetchJsonWithRetry<{ jobId?: string; error?: string }>(
          '/api/jobs/workflow',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rule,
              settings: {
                ttsProvider: settings.ttsProvider,
                voiceName: settings.voiceName,
                stylePrompt: settings.stylePrompt,
                speakingRate: settings.speakingRate,
                aspectRatio: settings.aspectRatio,
                captionStyle: settings.captionStyle,
                captionFontScale: settings.captionFontScale,
                ambientBedEnabled: settings.ambientBedEnabled,
                exportQuality: settings.exportQuality,
                subscribeOutro: activeSubscribeOutro,
              },
              ytAccessToken: ytToken || undefined,
              resume: isResuming,
              checkpoint: isResuming ? existingCp : undefined,
            }),
          },
          { maxRetries: 2, timeoutMs: 12000 },
        );

        if (!res.ok || !data.jobId) {
          throw new Error(data.error || 'Failed to launch background workflow job');
        }

        await attachAndMonitorServerJob({
          jobId: data.jobId,
          kind: 'workflow',
          ruleId: rule.id,
          ruleName: rule.name,
          logId,
          startedAtMs,
        });
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : 'Workflow launch failed';
        setIsExecutingBatch(false);
        setWorkflowLogs((prev) =>
          prev.map((l) => (l.id === logId ? { ...l, status: 'failed', message: rawErr } : l)),
        );
        setNotice({
          text: rawErr,
          tone: 'error',
        });
      }
    },
    [
      isExecutingBatch,
      settings,
      ytChannel,
      activeSubscribeOutro,
      workflowCheckpoints,
      clearWorkflowCheckpoint,
      attachAndMonitorServerJob,
    ],
  );

  // Recurring Scheduler Daemon (checks every 15s for matching Weekday + HH:mm)
  useEffect(() => {
    const DAY_NAMES: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const interval = setInterval(() => {
      const now = new Date();
      const day = DAY_NAMES[now.getDay()];
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const triggerKey = `${now.toISOString().slice(0, 10)}_${hhmm}`;

      const dueRule = workflowRules.find(
        (r) =>
          r.enabled &&
          r.daysOfWeek.includes(day) &&
          r.postTimes.includes(hhmm) &&
          r.lastTriggeredKey !== triggerKey,
      );

      if (dueRule && !isExecutingBatch) {
        setWorkflowRules((prev) =>
          prev.map((r) => (r.id === dueRule.id ? { ...r, lastTriggeredKey: triggerKey } : r)),
        );
        void executeAutomatedBatch(dueRule, { isScheduled: true });
      }
    }, 15000);

    return () => clearInterval(interval);
  }, [workflowRules, isExecutingBatch, executeAutomatedBatch]);

  function handleExportSrt() {
    let cursor = 0;
    const lines: string[] = [];
    let idx = 1;
    scenes.forEach((s) => {
      const cues = s.wordCues;
      if (cues && cues.length > 0) {
        for (let i = 0; i < cues.length; i += 5) {
          const chunk = cues.slice(i, i + 5);
          const start = cursor + chunk[0].startOffset;
          const end = cursor + chunk[chunk.length - 1].endOffset;
          lines.push(
            `${idx}\n${formatSrtClock(start)} --> ${formatSrtClock(end)}\n${chunk
              .map((c) => c.word)
              .join(' ')}\n`,
          );
          idx += 1;
        }
      } else {
        lines.push(
          `${idx}\n${formatSrtClock(cursor)} --> ${formatSrtClock(cursor + s.durationSeconds)}\n${s.captionText}\n`,
        );
        idx += 1;
      }
      cursor += s.durationSeconds;
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${
      videoTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 40) || 'subtitles'
    }.srt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function formatSrtClock(sec: number) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.round((sec - Math.floor(sec)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(
      2,
      '0',
    )},${String(ms).padStart(3, '0')}`;
  }

  const activeSceneInfo = getSceneAtTimestamp(scenes, currentTime);
  const latestExport = exportsList[0] || null;

  function handleApplyTargetDuration(nextDuration: number) {
    const safeTotal = Math.max(10, Math.min(180, nextDuration));
    setTargetDurationSeconds(safeTotal);
    const currentTotal = getTotalScenesDuration(scenes) || 1;
    setScenes((prev) =>
      prev.map((s) => {
        const scaled = Math.max(1.5, Math.round((s.durationSeconds / currentTotal) * safeTotal * 10) / 10);
        return {
          ...s,
          durationSeconds: scaled,
          wordCues: buildLockedWordCues(s.narration, scaled),
        };
      }),
    );
    setCurrentTime(0);
    setNotice({
      text: `Updated target video duration to ${safeTotal}s across ${scenes.length} scenes.`,
      tone: 'info',
    });
  }

  async function handleGenerateAiDescription() {
    if (isGeneratingDescription) return;
    setIsGeneratingDescription(true);
    const taskId = `desc_${Date.now()}`;
    const weights = [100];
    setAutomationTask({
      id: taskId,
      scope: 'workbench',
      title: `AI Description & Tags: "${videoTitle}"`,
      subtitle: 'Summarizing all scenes into SEO description & hashtags...',
      currentItemIndex: 1,
      totalItems: 1,
      overallPercent: 12,
      status: 'running',
      startedAtMs: Date.now(),
      steps: [
        {
          id: 'desc',
          label: 'AI Description & SEO Tags',
          detail: `Analyzing ${scenes.length} scenes...`,
          status: 'active',
          percent: 15,
        },
      ],
    });
    startSmoothStepTicker(taskId, 'desc', weights, 90);

    try {
      const { res, data } = await fetchJsonWithRetry<{
        description?: string;
        tags?: string[];
        error?: string;
      }>('/api/description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: videoTitle,
          niche: nicheQuery || 'General',
          scenes: scenes.map((s) => ({
            narration: s.narration,
            captionText: s.captionText,
          })),
        }),
      });
      if (!res.ok || !data.description) {
        throw new Error(data.error || 'Failed to generate AI description');
      }
      setVideoDescription(data.description);
      if (data.tags && data.tags.length > 0) {
        setVideoTags(data.tags);
      }
      stopStepTicker();
      setAutomationTask((prev) =>
        prev && prev.id === taskId
          ? {
              ...prev,
              status: 'completed',
              overallPercent: 100,
              subtitle: 'Generated SEO description & tags.',
              steps: prev.steps.map((s) => ({
                ...s,
                status: 'completed',
                percent: 100,
                detail: `${data.tags?.length || 0} tags created`,
              })),
            }
          : prev,
      );
      setNotice({
        text: 'Generated AI YouTube description and tags tailored to your video script.',
        tone: 'success',
      });
    } catch (err) {
      stopStepTicker();
      const msg = err instanceof Error ? err.message : 'AI description generation failed';
      setAutomationTask((prev) =>
        prev && prev.id === taskId
          ? {
              ...prev,
              status: 'failed',
              subtitle: msg,
              steps: prev.steps.map((s) => ({ ...s, status: 'failed', detail: msg.slice(0, 80) })),
            }
          : prev,
      );
      setNotice({
        text: msg,
        tone: 'error',
      });
    } finally {
      stopStepTicker();
      setIsGeneratingDescription(false);
    }
  }

  function handleAddManualScene() {
    const nextNum = scenes.length + 1;
    const defaultMotif = scenes[scenes.length - 1]?.motif || 'editorial';
    const narration = `Here is another important detail about ${videoTitle} that changes how everything fits together.`;
    const newScene: VideoScene = {
      id: `sc_manual_${Date.now()}`,
      sceneNumber: nextNum,
      narration,
      captionText: `Key Insight #${nextNum}`,
      visualPrompt: `Detailed ${defaultMotif} scene illustrating ${videoTitle}`,
      motif: defaultMotif,
      durationSeconds: 5,
      wordCues: buildLockedWordCues(narration, 5),
    };
    setScenes((prev) => [...prev, newScene]);
    setNotice({
      text: `Added Scene ${String(nextNum).padStart(2, '0')}. Edit its narration, caption, duration, or background below.`,
      tone: 'success',
    });
  }

  function handleDeleteScene(sceneId: string) {
    if (scenes.length <= 1) return;
    decodedAudioMapRef.current.delete(sceneId);
    setScenes((prev) =>
      prev
        .filter((s) => s.id !== sceneId)
        .map((s, idx) => ({ ...s, sceneNumber: idx + 1 })),
    );
    setCurrentTime(0);
  }

  function handleMoveScene(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= scenes.length) return;
    setScenes((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((s, idx) => ({ ...s, sceneNumber: idx + 1 }));
    });
  }

  function handleUploadSceneBgImage(sceneId: string, file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScenes((prev) =>
          prev.map((s) =>
            s.id === sceneId ? { ...s, customBackgroundUrl: reader.result as string } : s,
          ),
        );
      }
    };
    reader.readAsDataURL(file);
  }

  function handleRemoveExport(exportId: string) {
    setExportsList((prev) => {
      const target = prev.find((item) => item.id === exportId);
      if (target?.objectUrl) {
        try {
          URL.revokeObjectURL(target.objectUrl);
        } catch {
          // Ignore revoke error
        }
      }
      return prev.filter((item) => item.id !== exportId);
    });
  }

  function handleApplyAssistantPatch(patch: ChatAssistantPatch) {
    if (patch.title) setVideoTitle(patch.title);
    if (patch.description) setVideoDescription(patch.description);
    if (patch.tags && patch.tags.length > 0) setVideoTags(patch.tags);

    if (patch.addScene) {
      const dur = Math.max(2, patch.addScene.durationSeconds || 5);
      const rawMotif = patch.addScene.motif;
      const safeMotif =
        rawMotif && VALID_MOTIF_SET.has(rawMotif)
          ? rawMotif
          : matchBestMotifForText(
              `${videoTitle} ${patch.addScene.visualPrompt} ${patch.addScene.narration}`,
            );
      const newScene: VideoScene = {
        id: `sc_ai_${Date.now()}`,
        sceneNumber: scenes.length + 1,
        narration: patch.addScene.narration,
        captionText: patch.addScene.captionText,
        visualPrompt: patch.addScene.visualPrompt,
        motif: safeMotif,
        durationSeconds: dur,
        wordCues: buildLockedWordCues(patch.addScene.narration, dur),
      };
      setScenes((prev) => [...prev, newScene]);
    }

    if (patch.updateScene && typeof patch.updateSceneIndex === 'number') {
      const idx = Math.max(0, Math.min(scenes.length - 1, patch.updateSceneIndex - 1));
      setScenes((prev) =>
        prev.map((s, i) => {
          if (i !== idx) return s;
          const nextNarration = patch.updateScene?.narration ?? s.narration;
          const patchMotif = patch.updateScene?.motif;
          const resolvedMotif =
            patchMotif && VALID_MOTIF_SET.has(patchMotif) ? patchMotif : s.motif;
          decodedAudioMapRef.current.delete(s.id);
          return {
            ...s,
            narration: nextNarration,
            captionText: patch.updateScene?.captionText ?? s.captionText,
            visualPrompt: patch.updateScene?.visualPrompt ?? s.visualPrompt,
            motif: resolvedMotif,
            audioDurationSeconds: undefined,
            wordCues: buildLockedWordCues(nextNarration, s.durationSeconds),
          };
        }),
      );
    }

    setNotice({
      text: 'Applied AI Video Assistant edits to your project.',
      tone: 'success',
    });
  }

  return (
    <div className="min-h-screen studio-shell text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Strict 3-Zone Top Bar */}
      <header className="border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#0D1320]/90 sticky top-0 z-30 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('workbench')}
            className="inline-flex items-center gap-2.5 text-base font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-lg bg-blue-600 text-white inline-flex items-center justify-center shadow-xs shrink-0">
              <Film className="w-4 h-4" />
            </span>
            <span>AutoTube Studio</span>
          </button>

          {/* Zone 2: 4 Single-line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                { id: 'workbench', label: 'Workbench' },
                { id: 'workflow', label: 'Workflow' },
                { id: 'settings', label: 'Settings' },
                { id: 'exports', label: `Exports (${exportsList.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors ${
                  activeTab === item.id
                    ? 'border-blue-600 dark:border-blue-500 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Official Google Sign-In / Connected YouTube Channel */}
          <div className="shrink-0">
            {ytChannel ? (
              <button
                type="button"
                onClick={() => {
                  void signOutYouTube();
                  setYtChannel(null);
                }}
                title="Click to disconnect YouTube account"
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-lg whitespace-nowrap shrink-0 max-w-[185px] sm:max-w-[220px] truncate transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">YouTube: {ytChannel.title}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConnectYouTube}
                disabled={isSigningInYt}
                className="gsi-material-button"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{isSigningInYt ? 'Connecting...' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex md:hidden border-t border-slate-200/70 dark:border-slate-800/70 px-4 py-1.5 gap-6 overflow-x-auto text-xs font-medium">
          {(
            [
              { id: 'workbench', label: 'Workbench' },
              { id: 'workflow', label: 'Workflow' },
              { id: 'settings', label: 'Settings' },
              { id: 'exports', label: `Exports (${exportsList.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === item.id
                  ? 'border-blue-600 dark:border-blue-500 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-7 space-y-6">
        {notice && (
          <div
            className={`border rounded-lg px-4 py-3 flex items-center justify-between gap-4 text-xs ${
              notice.tone === 'error'
                ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                : notice.tone === 'success'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121826] text-slate-800 dark:text-slate-200'
            }`}
          >
            <span className="min-w-0 break-words">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'workbench' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-display font-semibold text-slate-900 dark:text-white tracking-tight">
                  Video Production Workbench
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  YouTube Shorts &amp; Instagram Reels Trends · Synchronized English Neural TTS ({settings.ttsProvider}) · Direct YouTube Upload
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <label
                    htmlFor="target-duration-select"
                    className="text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap"
                  >
                    Video Duration:
                  </label>
                  <select
                    id="target-duration-select"
                    value={targetDurationSeconds}
                    onChange={(e) => handleApplyTargetDuration(Number(e.target.value))}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    <option value={15}>15s (Quick Short)</option>
                    <option value={30}>30s (Standard Short)</option>
                    <option value={45}>45s (Deep Short)</option>
                    <option value={60}>60s (Full Short)</option>
                    <option value={90}>90s (Extended)</option>
                  </select>
                </div>

                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {settings.aspectRatio} · {totalDuration.toFixed(1)}s · {scenes.length} scenes
                </span>

                <button
                  type="button"
                  onClick={() => setAssistantOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>AI Video Chat</span>
                </button>
              </div>
            </div>

            {automationTask && (() => {
              const failedRule = automationTask.ruleId
                ? workflowRules.find((r) => r.id === automationTask.ruleId)
                : undefined;
              const cp = automationTask.ruleId
                ? workflowCheckpoints[automationTask.ruleId]
                : undefined;
              return (
                <AutomationProgressPanel
                  task={automationTask}
                  resumeLabel={
                    cp
                      ? `Video ${cp.currentVideoIndex + 1}/${cp.totalCount}${
                          cp.failedStageLabel ? ` · ${cp.failedStageLabel}` : ''
                        }`
                      : undefined
                  }
                  onResume={
                    automationTask.status === 'failed' &&
                    automationTask.canResume &&
                    failedRule &&
                    cp
                      ? () => void executeAutomatedBatch(failedRule, { resume: true })
                      : undefined
                  }
                  onRestart={
                    automationTask.status === 'failed' && failedRule
                      ? () => void executeAutomatedBatch(failedRule)
                      : undefined
                  }
                  onDismiss={() => setAutomationTask(null)}
                />
              );
            })()}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT PANEL: Saved Shorts & Reels Niche Selector + Audio-Locked Script & Scenes */}
              <div className="lg:col-span-5 space-y-5 min-w-0">
                {/* 1. Custom Topic Researcher & Saved YouTube Shorts / Instagram Reels Search */}
                <div className="studio-card rounded-xl p-5 space-y-4 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                      01 · Custom Topic &amp; Shorts/Reels
                    </h2>
                    <button
                      type="button"
                      onClick={() => fetchShortsAndReelsTrends(geo, shortsPlatform)}
                      disabled={isLoadingTrends}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-500 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingTrends ? 'animate-spin' : ''}`} />
                      <span>Live Shorts &amp; Reels</span>
                    </button>
                  </div>

                  {/* Write Custom Topic -> Search Facts & Auto-Generate Video + Audio */}
                  <div className="p-3.5 rounded-lg border border-blue-200/80 dark:border-blue-900/70 bg-blue-50/55 dark:bg-blue-950/20 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-blue-900 dark:text-blue-200">
                        Custom Topic (Search Facts &amp; Auto-Generate)
                      </span>
                      <span className="text-[11px] font-mono text-blue-700 dark:text-blue-300 tabular-nums">
                        ~{targetDurationSeconds}s
                      </span>
                    </div>
                    <input
                      type="text"
                      value={customTopicText}
                      onChange={(e) => setCustomTopicText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleGenerateFromCustomTopic();
                      }}
                      placeholder="Write any topic (e.g. How Solid-State Batteries Work)..."
                      className="w-full min-w-0 px-3 py-2 text-xs bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      value={customTopicNotes}
                      onChange={(e) => setCustomTopicNotes(e.target.value)}
                      placeholder="Optional angle or focus (e.g. include real numbers & engineering milestones)"
                      className="w-full min-w-0 px-3 py-1.5 text-xs bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateFromCustomTopic}
                      disabled={
                        !customTopicText.trim() ||
                        isGeneratingCustomTopic ||
                        isGeneratingScript ||
                        isSynthesizingAudio
                      }
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors"
                    >
                      {isGeneratingCustomTopic ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isGeneratingCustomTopic
                          ? 'Searching Facts & Creating Video + Audio...'
                          : 'Custom Topic: Research & Create Video + Audio'}
                      </span>
                    </button>

                    {researchedSources.length > 0 && (
                      <div className="pt-1 border-t border-blue-200/70 dark:border-blue-900/50 space-y-1">
                        <div className="text-[11px] font-medium text-blue-800 dark:text-blue-300">
                          Researched Web Sources
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {researchedSources.map((src, idx) => (
                            <a
                              key={`${src.uri}_${idx}`}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-white dark:bg-[#0B0F17] border border-blue-200 dark:border-slate-700 text-blue-700 dark:text-blue-300 hover:underline max-w-full"
                            >
                              <span className="truncate max-w-[160px]">{src.title}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Saved YouTube Shorts & Instagram Reels Viewer Trend Search Tool */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Saved Shorts &amp; Reels Viewer Search
                      </span>
                      <div
                        role="group"
                        aria-label="Short-form platform filter"
                        className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] p-0.5 text-[11px]"
                      >
                        {(
                          [
                            { id: 'all', label: 'Shorts & Reels' },
                            { id: 'youtube-shorts', label: 'YT Shorts' },
                            { id: 'instagram-reels', label: 'IG Reels' },
                          ] as const
                        ).map((opt) => {
                          const selected = shortsPlatform === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setShortsPlatform(opt.id);
                                if (nicheQuery.trim()) {
                                  void handleSearchNicheTrends(opt.id);
                                } else {
                                  void fetchShortsAndReelsTrends(geo, opt.id);
                                }
                              }}
                              className={`px-2 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                                selected
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-2">
                      <select
                        value={geo}
                        onChange={(e) => {
                          setGeo(e.target.value);
                          void fetchShortsAndReelsTrends(e.target.value, shortsPlatform);
                        }}
                        className="col-span-3 px-2 py-2 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                        aria-label="Shorts & Reels Region"
                      >
                        <option value="US">US</option>
                        <option value="GB">UK</option>
                        <option value="CA">CA</option>
                        <option value="AU">AU</option>
                      </select>
                      <input
                        type="text"
                        value={nicheQuery}
                        onChange={(e) => setNicheQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSearchNicheTrends();
                        }}
                        placeholder="Niche (e.g. AI, Tech, Fitness)..."
                        className="col-span-5 min-w-0 px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSearchNicheTrends()}
                        disabled={isLoadingTrends}
                        className="col-span-4 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-md whitespace-nowrap overflow-hidden"
                      >
                        <Search className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Find Shorts</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {trends.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50 dark:bg-[#0B0F17]">
                        {isLoadingTrends
                          ? 'Fetching trending YouTube Shorts & Instagram Reels...'
                          : 'Click Live Shorts & Reels or Find Shorts to load topics viewers are watching right now.'}
                      </div>
                    ) : (
                      trends.map((item) => {
                        const active = item.id === selectedTrendId;
                        const isThisGenerating = generatingTopicId === item.id;
                        return (
                          <div
                            key={item.id}
                            className={`p-3 rounded-md border transition-colors ${
                              active
                                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/25'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="truncate min-w-0">
                                {item.sourceName} · {item.traffic}
                              </span>
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                              >
                                <span>Source</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                            <div className="flex items-center justify-between gap-2.5 mt-1.5">
                              <span className="text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-1 min-w-0">
                                {item.title}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleGenerateFromTrend(item)}
                                disabled={isGeneratingScript || isSynthesizingAudio}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded whitespace-nowrap shrink-0"
                              >
                                {isThisGenerating && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>{isThisGenerating ? 'Creating...' : 'Use Topic'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 2. Script, AI Description & Editable Scenes */}
                <div className="studio-card rounded-xl p-5 space-y-4 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                      02 · Script, Description &amp; Scenes
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddManualScene}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Scene</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => runAudioSynthesisAndLock()}
                        disabled={isSynthesizingAudio || isGeneratingScript}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                      >
                        {isSynthesizingAudio ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isSynthesizingAudio ? 'Synthesizing...' : 'Sync English Voice'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Title & AI Description Block */}
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Video Title
                      </label>
                      <input
                        type="text"
                        value={videoTitle}
                        onChange={(e) => setVideoTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          YouTube Description
                        </label>
                        <button
                          type="button"
                          onClick={handleGenerateAiDescription}
                          disabled={isGeneratingDescription}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded disabled:opacity-50 whitespace-nowrap"
                        >
                          {isGeneratingDescription ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Wand2 className="w-3 h-3" />
                          )}
                          <span>
                            {isGeneratingDescription
                              ? 'Generating...'
                              : 'AI Generate Description'}
                          </span>
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={videoDescription}
                        onChange={(e) => setVideoDescription(e.target.value)}
                        placeholder="YouTube video description..."
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                      <input
                        type="text"
                        value={videoTags.join(', ')}
                        onChange={(e) =>
                          setVideoTags(
                            e.target.value
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean),
                          )
                        }
                        placeholder="Tags (comma-separated)..."
                        className="w-full px-3 py-1.5 text-[11px] font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-400 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  {/* Individual Editable Scenes */}
                  <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
                    {scenes.map((scene, idx) => (
                      <div
                        key={scene.id}
                        className="border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] rounded-md p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                              Scene {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="flex items-center gap-1">
                              <SceneDurationInput
                                value={scene.durationSeconds}
                                ariaLabel={`Scene ${idx + 1} duration seconds`}
                                onCommit={(nextDur) => {
                                  setScenes((prev) =>
                                    prev.map((s) =>
                                      s.id === scene.id
                                        ? {
                                            ...s,
                                            durationSeconds: nextDur,
                                            wordCues: buildLockedWordCues(s.narration, nextDur),
                                          }
                                        : s,
                                    ),
                                  );
                                }}
                              />
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">s</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <select
                              value={scene.motif}
                              onChange={(e) =>
                                setScenes((prev) =>
                                  prev.map((s) =>
                                    s.id === scene.id
                                      ? { ...s, motif: e.target.value as VisualMotif }
                                      : s,
                                  ),
                                )
                              }
                              aria-label={`Scene ${idx + 1} background theme`}
                              className="max-w-[190px] px-2 py-1 text-[11px] bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                            >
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

                            <button
                              type="button"
                              onClick={() => handleMoveScene(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                              aria-label="Move scene up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveScene(idx, 1)}
                              disabled={idx === scenes.length - 1}
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                              aria-label="Move scene down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteScene(scene.id)}
                              disabled={scenes.length <= 1}
                              className="p-1 text-slate-500 hover:text-rose-500 disabled:opacity-30"
                              aria-label="Delete scene"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            Spoken Narration Text
                          </span>
                          <textarea
                            rows={2}
                            value={scene.narration}
                            onChange={(e) => {
                              const val = e.target.value;
                              decodedAudioMapRef.current.delete(scene.id);
                              setScenes((prev) =>
                                prev.map((s) =>
                                  s.id === scene.id
                                    ? {
                                        ...s,
                                        narration: val,
                                        audioDurationSeconds: undefined,
                                        wordCues: buildLockedWordCues(val, s.durationSeconds),
                                      }
                                    : s,
                                ),
                              );
                            }}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="space-y-1 min-w-0">
                            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              On-Screen Caption Text
                            </span>
                            <input
                              type="text"
                              value={scene.captionText}
                              onChange={(e) =>
                                setScenes((prev) =>
                                  prev.map((s) =>
                                    s.id === scene.id ? { ...s, captionText: e.target.value } : s,
                                  ),
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <div className="space-y-1 min-w-0">
                            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              Background Visual Prompt
                            </span>
                            <input
                              type="text"
                              value={scene.visualPrompt}
                              onChange={(e) =>
                                setScenes((prev) =>
                                  prev.map((s) =>
                                    s.id === scene.id ? { ...s, visualPrompt: e.target.value } : s,
                                  ),
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded text-slate-600 dark:text-slate-400 focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>

                        {/* Individual Background Accent Color & Custom Background Image */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-500 dark:text-slate-400">Bg Accent:</span>
                            <input
                              type="color"
                              value={scene.accentColor || '#3b82f6'}
                              onChange={(e) =>
                                setScenes((prev) =>
                                  prev.map((s) =>
                                    s.id === scene.id ? { ...s, accentColor: e.target.value } : s,
                                  ),
                                )
                              }
                              className="w-6 h-5 p-0 border border-slate-300 dark:border-slate-700 rounded bg-transparent cursor-pointer"
                              aria-label={`Scene ${idx + 1} accent tint`}
                            />
                            {scene.accentColor && (
                              <button
                                type="button"
                                onClick={() =>
                                  setScenes((prev) =>
                                    prev.map((s) =>
                                      s.id === scene.id ? { ...s, accentColor: undefined } : s,
                                    ),
                                  )
                                }
                                className="text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                              >
                                Reset
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 hover:border-blue-400 rounded cursor-pointer">
                              <ImagePlus className="w-3 h-3 text-blue-500" />
                              <span>
                                {scene.customBackgroundUrl ? 'Replace Image' : 'Upload Bg Image'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  handleUploadSceneBgImage(scene.id, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {scene.customBackgroundUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setScenes((prev) =>
                                    prev.map((s) =>
                                      s.id === scene.id
                                        ? { ...s, customBackgroundUrl: undefined }
                                        : s,
                                    ),
                                  )
                                }
                                className="text-[10px] text-rose-500 hover:underline"
                              >
                                Clear Image
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddManualScene}
                    className="w-full py-2 border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 rounded-md flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Another Scene Manually</span>
                  </button>
                </div>
              </div>

              {/* RIGHT PANEL: Stage, Full-Screen Retry Theater, Timeline, Compile & YouTube Upload */}
              <div className="lg:col-span-7 space-y-5 min-w-0">
                <div className="studio-card rounded-xl overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 text-xs min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        Synchronized Video Preview
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        Scene {activeSceneInfo ? activeSceneInfo.index + 1 : 1}/{scenes.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          stopAllScheduledAudio();
                          setIsPlaying(false);
                          setTheaterOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
                        <span>Full-Screen Preview &amp; Retry</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative bg-slate-950 p-5 flex items-center justify-center min-h-[430px]">
                    <canvas
                      ref={canvasRef}
                      width={stageWidth}
                      height={stageHeight}
                      className="rounded border border-slate-800 shadow-2xl max-h-[520px] w-auto h-auto bg-black"
                    />

                    {(isGeneratingScript || isSynthesizingAudio) && (
                      <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-3">
                        <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
                        <div className="text-sm font-display font-semibold text-white">
                          {isGeneratingScript
                            ? `Building new scenes for "${videoTitle}"`
                            : 'Synthesizing English speech & locking subtitle timings'}
                        </div>
                        <p className="text-xs text-slate-400 max-w-sm">
                          Updating visual prompts, captions, and audio waveforms automatically.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Transport + Compile + Upload Bar (Strictly contained) */}
                  <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePlayPause}
                        disabled={isSynthesizingAudio || isGeneratingScript}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        {isPlaying ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        <span>{isPlaying ? 'Pause' : 'Play With Audio'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          stopAllScheduledAudio();
                          setIsPlaying(false);
                          setCurrentTime(0);
                        }}
                        className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md"
                        aria-label="Restart"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const next = !isMuted;
                          setIsMuted(next);
                          setMasterMute(next);
                        }}
                        className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md"
                        aria-label="Toggle Audio Mute"
                      >
                        {isMuted ? (
                          <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCompileCurrentVideo}
                        disabled={isCompiling || isSynthesizingAudio || isGeneratingScript}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap"
                      >
                        {isCompiling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Film className="w-3.5 h-3.5" />
                        )}
                        <span>{isCompiling ? 'Compiling...' : 'Compile Video'}</span>
                      </button>

                      {latestExport && latestExport.title === videoTitle && (
                        <>
                          <a
                            href={latestExport.objectUrl}
                            download={latestExport.filename}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save File</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => setUploadTargetArtifact(latestExport)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-md whitespace-nowrap"
                          >
                            <UploadCloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Upload to YouTube</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {compileProgress && (
                    <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1420] space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-blue-600 dark:text-blue-300">
                          {compileProgress.label}
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                          {compileProgress.pct}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
                        <div
                          className="h-full bg-blue-500 transition-all"
                          style={{ width: `${compileProgress.pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Audio-Locked Interactive Timeline */}
                <div className="studio-card rounded-xl p-5 space-y-3 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Audio-Locked Scene Timeline
                    </span>
                    <button
                      type="button"
                      onClick={handleExportSrt}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
                    >
                      Download Synced Subtitles (.srt)
                    </button>
                  </div>

                  <div className="flex h-12 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] overflow-hidden">
                    {scenes.map((scene, idx) => {
                      const pct = (scene.durationSeconds / totalDuration) * 100;
                      const isActive = activeSceneInfo?.index === idx;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          onClick={() => {
                            let offset = 0;
                            for (let k = 0; k < idx; k++) offset += scenes[k].durationSeconds;
                            setCurrentTime(offset);
                          }}
                          style={{ width: `${pct}%` }}
                          className={`h-full border-r border-slate-200 dark:border-slate-800 px-2.5 text-left transition-colors overflow-hidden ${
                            isActive
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-slate-900 dark:text-white'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="text-[11px] font-mono tabular-nums truncate">
                            S{idx + 1} · {scene.durationSeconds.toFixed(2)}s
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {scene.captionText}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={totalDuration}
                    step={0.05}
                    value={Math.min(totalDuration, currentTime)}
                    onChange={(e) => setCurrentTime(Number(e.target.value))}
                    className="w-full cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'workflow' && (
          <WorkflowSchedulerView
            rules={workflowRules}
            logs={workflowLogs}
            checkpoints={workflowCheckpoints}
            channel={ytChannel}
            isExecutingBatch={isExecutingBatch}
            automationTask={automationTask}
            onDismissAutomationTask={() => setAutomationTask(null)}
            onUpdateRules={setWorkflowRules}
            onRunRuleNow={(rule) => executeAutomatedBatch(rule)}
            onResumeRule={(rule) => executeAutomatedBatch(rule, { resume: true })}
            onClearCheckpoint={clearWorkflowCheckpoint}
            onConnectYouTube={handleConnectYouTube}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            availability={availability}
            localEnglishVoices={localEnglishVoices}
            ytChannel={ytChannel}
            onChange={setSettings}
            onResyncAudio={async () => {
              await runAudioSynthesisAndLock(scenes);
              setActiveTab('workbench');
            }}
          />
        )}

        {activeTab === 'exports' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-xl font-display font-semibold text-slate-900 dark:text-white">
                Compiled Videos &amp; YouTube Uploads
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Review compiled videos with synchronized English speech and upload directly to your YouTube channel.
              </p>
            </div>

            {exportsList.length === 0 ? (
              <div className="studio-card rounded-xl p-10 text-center">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-200">
                  No compiled videos yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Click Compile Video in the Workbench or run an Automated Workflow batch.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {exportsList.map((item) => (
                  <div
                    key={item.id}
                    className="studio-card rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center"
                  >
                    <div className="md:col-span-5">
                      <video
                        controls
                        src={item.objectUrl}
                        className="w-full max-h-64 rounded border border-slate-200 dark:border-slate-800 bg-black"
                      />
                    </div>
                    <div className="md:col-span-7 space-y-3 min-w-0">
                      <div>
                        <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white truncate">
                          {item.title}
                        </h3>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {item.filename} · {item.resolution} · {item.durationSeconds.toFixed(1)}s ·{' '}
                          {(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB · {item.createdAt}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <a
                          href={item.objectUrl}
                          download={item.filename}
                          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-md whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Video</span>
                        </a>

                        <button
                          type="button"
                          onClick={() => setUploadTargetArtifact(item)}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>
                            {item.youtubeResult
                              ? 'Re-upload to YouTube'
                              : 'Upload Directly to YouTube'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveExport(item.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-md whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>

                      {item.youtubeResult && (
                        <div className="text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center gap-4 pt-1">
                          <span>
                            Published ({item.youtubeResult.privacyStatus}) · ID{' '}
                            <span className="font-mono">{item.youtubeResult.videoId}</span>
                          </span>
                          <a
                            href={item.youtubeResult.studioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-300 hover:underline"
                          >
                            <span>Open YouTube Studio</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Full-Screen Preview & Retry Theater Modal */}
      <FullScreenTheaterModal
        open={theaterOpen}
        onClose={() => setTheaterOpen(false)}
        title={videoTitle}
        scenes={scenes}
        decodedAudioMap={decodedAudioMapRef.current}
        particles={particlesRef.current}
        aspectRatio={settings.aspectRatio}
        captionStyle={settings.captionStyle}
        captionFontScale={settings.captionFontScale}
        ambientBedEnabled={settings.ambientBedEnabled}
        speakingRate={settings.speakingRate}
        ttsProvider={settings.ttsProvider}
        voiceName={settings.voiceName}
        subscribeOutro={activeSubscribeOutro}
        onRetryWholeVideoWithAudio={async () => {
          const syncedScenes = await runAudioSynthesisAndLock(scenes);
          return { scenes: syncedScenes, decodedMap: decodedAudioMapRef.current };
        }}
        onOpenYouTubeUpload={async () => {
          setTheaterOpen(false);
          const matchedExport =
            latestExport && latestExport.title === videoTitle ? latestExport : null;
          const target = matchedExport || (await handleCompileCurrentVideo());
          if (target) setUploadTargetArtifact(target);
        }}
      />

      {/* Explicit Confirmation Modal Before Uploading Directly to YouTube */}
      <YouTubeUploadModal
        open={Boolean(uploadTargetArtifact)}
        onClose={() => setUploadTargetArtifact(null)}
        artifact={uploadTargetArtifact}
        channel={ytChannel}
        defaultPrivacy={settings.defaultPrivacy}
        onRequireSignIn={handleConnectYouTube}
        onUploadComplete={(artifactId, res) => {
          setExportsList((prev) =>
            prev.map((a) => (a.id === artifactId ? { ...a, youtubeResult: res } : a)),
          );
          setNotice({
            text: `Uploaded video ${res.videoId} to YouTube (${res.privacyStatus}).`,
            tone: 'success',
          });
        }}
      />
      {/* AI Video Producer Chat Bot Drawer */}
      <VideoAssistantModal
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        videoTitle={videoTitle}
        videoDescription={videoDescription}
        niche={nicheQuery || 'General'}
        aspectRatio={settings.aspectRatio}
        totalDuration={totalDuration}
        scenes={scenes}
        onApplyPatch={handleApplyAssistantPatch}
      />
    </div>
  );
}
