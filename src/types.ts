import type { CatalogMotifId } from './lib/backgroundCatalog';

export type AspectRatio = '9:16' | '16:9';
export type VisualMotif = CatalogMotifId;
export type TtsProviderId =
  | 'gemini'
  | 'webspeech'
  | 'google-cloud-tts'
  | 'openai'
  | 'elevenlabs'
  | 'n8n';
export type CaptionStyle = 'kinetic' | 'lower-third' | 'minimal' | 'off';
export type PrivacyStatus = 'private' | 'unlisted' | 'public';

export type ShortsTrendPlatformFilter = 'all' | 'youtube-shorts' | 'instagram-reels';

export interface TrendTopic {
  id: string;
  title: string;
  traffic: string;
  publishedAt: string;
  sourceName: string;
  sourceUrl: string;
  headline: string;
  platform?: 'youtube-shorts' | 'instagram-reels' | 'both';
  origin:
    | 'youtube-shorts'
    | 'instagram-reels'
    | 'shorts-reels'
    | 'google-trends'
    | 'google-search';
}

export interface WordCue {
  word: string;
  startOffset: number; // seconds relative to scene start
  endOffset: number;   // seconds relative to scene start
}

export interface VideoScene {
  id: string;
  sceneNumber: number;
  narration: string;
  captionText: string;
  visualPrompt: string;
  motif: VisualMotif;
  accentColor?: string;
  customBackgroundUrl?: string;
  durationSeconds: number;
  audioDurationSeconds?: number;
  audioBase64?: string;
  audioMimeType?: string;
  wordCues?: WordCue[];
}

export interface ChatAssistantPatch {
  title?: string;
  description?: string;
  tags?: string[];
  addScene?: {
    narration: string;
    captionText: string;
    visualPrompt: string;
    motif: VisualMotif;
    durationSeconds?: number;
  };
  updateSceneIndex?: number;
  updateScene?: {
    narration?: string;
    captionText?: string;
    visualPrompt?: string;
    motif?: VisualMotif;
  };
}

export interface VideoChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  patch?: ChatAssistantPatch;
  applied?: boolean;
}

export interface SubscribeOutroRenderConfig {
  enabled: boolean;
  channelName: string;
  subscriberCountLabel?: string;
}

export interface StudioSettings {
  theme: 'dark' | 'light';
  ttsProvider: TtsProviderId;
  voiceName: string;
  stylePrompt: string;
  speakingRate: number;
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  ambientBedEnabled: boolean;
  defaultPrivacy: PrivacyStatus;
  autoSynthesizeOnTopicSelect: boolean;
  exportQuality: 'standard' | 'high';
  gmailSummaryEnabled: boolean;
  gmailNotifyEmail: string;
  subscribeOutroEnabled: boolean;
  subscribeChannelNameOverride: string;
}

export interface ProviderAvailability {
  geminiReady: boolean;
  googleTrendsReady: boolean;
  ttsProviders: Record<TtsProviderId, boolean>;
}

export interface CompiledVideoArtifact {
  id: string;
  title: string;
  description: string;
  tags: string[];
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  resolution: string;
  blob: Blob;
  objectUrl: string;
  createdAt: string;
  youtubeResult?: {
    videoId: string;
    studioUrl: string;
    watchUrl: string;
    privacyStatus: PrivacyStatus;
  };
}

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
}

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type WorkflowTopicMode = 'trending' | 'custom' | 'mixed';

export interface WorkflowScheduleRule {
  id: string;
  name: string;
  isCustomName?: boolean;
  enabled: boolean;
  topicMode?: WorkflowTopicMode;
  customTopics?: string[];
  niche: string;
  geo: string;
  videosPerRun: number;
  daysOfWeek: Weekday[];
  postTimes: string[]; // HH:mm in 24h local time
  privacyStatus: PrivacyStatus;
  autoUploadToYouTube: boolean;
  targetDurationSeconds?: number;
  aspectRatio?: AspectRatio;
  preferredMotif?: VisualMotif | 'auto';
  captionStyle?: CaptionStyle;
  customNotes?: string;
  useSearchResearch?: boolean;
  aiGeneratedDescription?: boolean;
  lastTriggeredKey?: string;
}

export type WorkflowCheckpointStage =
  | 'init'
  | 'facts'
  | 'script'
  | 'description'
  | 'tts'
  | 'compile'
  | 'upload';

export interface WorkflowBatchWorkItem {
  kind: 'custom' | 'trend';
  title: string;
  headline?: string;
  sourceUrl?: string;
}

export interface WorkflowCheckpoint {
  ruleId: string;
  ruleName: string;
  workItems: WorkflowBatchWorkItem[];
  totalCount: number;
  currentVideoIndex: number; // 0-based index
  completedStage: WorkflowCheckpointStage;
  uploadedVideoIds: string[];
  completedVideosCount: number;
  cachedFacts?: {
    contextLines: string[];
    sources: Array<{ title: string; uri: string }>;
  };
  cachedScript?: {
    title: string;
    description: string;
    tags: string[];
    scenes: VideoScene[];
  };
  cachedDescription?: {
    description: string;
    tags: string[];
  };
  failedStageLabel?: string;
  errorMessage?: string;
  updatedAt: string;
}

export interface WorkflowRunLog {
  id: string;
  timestamp: string;
  ruleId?: string;
  ruleName: string;
  status: 'running' | 'completed' | 'failed';
  message: string;
  progressPercent?: number;
  uploadedVideoIds: string[];
}

export interface AutomationStepProgress {
  id: string;
  label: string;
  detail?: string;
  status: 'pending' | 'active' | 'completed' | 'skipped' | 'failed';
  percent: number;
}

export interface AutomationTaskState {
  id: string;
  scope: 'workbench' | 'workflow';
  ruleId?: string;
  canResume?: boolean;
  title: string;
  subtitle: string;
  currentItemIndex: number;
  totalItems: number;
  overallPercent: number;
  status: 'running' | 'completed' | 'failed';
  startedAtMs: number;
  steps: AutomationStepProgress[];
}
