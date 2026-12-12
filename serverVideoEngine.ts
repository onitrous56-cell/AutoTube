import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getBackgroundPreset, matchBestMotifForText } from './src/lib/backgroundCatalog';
import { getChannelInitials, getOutroTimingWindow } from './src/lib/subscribeOutro';
import type {
  AspectRatio,
  AutomationStepProgress,
  CaptionStyle,
  PrivacyStatus,
  SubscribeOutroRenderConfig,
  TtsProviderId,
  VideoScene,
  WordCue,
  WorkflowBatchWorkItem,
  WorkflowCheckpoint,
  WorkflowCheckpointStage,
  WorkflowScheduleRule,
} from './src/types';

export interface ServerTtsResult {
  provider: string;
  voiceName: string;
  mimeType: string;
  audioBase64: string;
}

export interface ServerVideoArtifactMeta {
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
  filePath: string;
  youtubeResult?: {
    videoId: string;
    studioUrl: string;
    watchUrl: string;
    privacyStatus: PrivacyStatus;
  };
}

export interface ServerJobState {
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
  artifacts: Array<Omit<ServerVideoArtifactMeta, 'filePath'>>;
  uploadedVideoIds: string[];
  logMessages: string[];
  updatedAtMs: number;
}

export interface CompileJobRequestPayload {
  title: string;
  description: string;
  tags: string[];
  scenes: VideoScene[];
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  ambientBedEnabled: boolean;
  speakingRate: number;
  exportQuality: 'standard' | 'high';
  ttsProvider: TtsProviderId;
  voiceName: string;
  stylePrompt: string;
  needsTts?: boolean;
  subscribeOutro?: SubscribeOutroRenderConfig;
}

export interface WorkflowJobRequestPayload {
  rule: WorkflowScheduleRule;
  settings: {
    ttsProvider: TtsProviderId;
    voiceName: string;
    stylePrompt: string;
    speakingRate: number;
    aspectRatio: AspectRatio;
    captionStyle: CaptionStyle;
    captionFontScale: number;
    ambientBedEnabled: boolean;
    exportQuality: 'standard' | 'high';
    subscribeOutro?: SubscribeOutroRenderConfig;
  };
  ytAccessToken?: string;
  resume?: boolean;
  checkpoint?: WorkflowCheckpoint;
}

export interface ServerEngineDeps {
  synthesizeTts: (params: {
    text: string;
    provider: 'gemini' | 'google-cloud-tts' | 'openai' | 'elevenlabs' | 'n8n';
    voiceName: string;
    stylePrompt?: string;
    speakingRate: number;
  }) => Promise<ServerTtsResult>;
  fetchWebFactsForTopic: (topic: string) => Promise<{
    contextLines: string[];
    sources: Array<{ title: string; uri: string }>;
  }>;
  generateScriptForTopic: (params: {
    kind: 'trend' | 'custom';
    topic: string;
    niche: string;
    headline?: string;
    sourceUrl?: string;
    customNotes?: string;
    aspectRatio: AspectRatio;
    sceneCount: number;
    targetDurationSeconds: number;
    preferredMotif?: string;
    useSearchResearch: boolean;
    precomputedResearch?: {
      contextLines: string[];
      sources: Array<{ title: string; uri: string }>;
    };
  }) => Promise<{
    title: string;
    description: string;
    tags: string[];
    scenes: Array<{
      sceneNumber: number;
      narration: string;
      captionText: string;
      visualPrompt: string;
      motif: string;
    }>;
    sources: Array<{ title: string; uri: string }>;
  }>;
  generateDescriptionForProject: (params: {
    title: string;
    niche: string;
    scenes: Array<{ narration: string }>;
  }) => Promise<{ description: string; tags: string[] }>;
  discoverWorkflowTrends: (params: {
    niche: string;
    geo: string;
    ytToken?: string;
    minCount: number;
  }) => Promise<
    Array<{
      title: string;
      headline?: string;
      sourceUrl?: string;
    }>
  >;
}

const JOBS_ROOT_DIR = '/tmp/autotube_jobs';
const serverJobs = new Map<
  string,
  {
    state: ServerJobState;
    artifactFiles: Map<number, ServerVideoArtifactMeta>;
    workDir: string;
    createdAtMs: number;
  }
>();

// Cached scene PCM WAV files in memory for rapid retries & resumes
const serverScenePcmCache = new Map<string, Int16Array>();

function toPublicArtifact(meta: ServerVideoArtifactMeta): Omit<ServerVideoArtifactMeta, 'filePath'> {
  return {
    index: meta.index,
    title: meta.title,
    description: meta.description,
    tags: meta.tags,
    filename: meta.filename,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    durationSeconds: meta.durationSeconds,
    resolution: meta.resolution,
    createdAt: meta.createdAt,
    youtubeResult: meta.youtubeResult,
  };
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function pruneOldJobs() {
  ensureDir(JOBS_ROOT_DIR);
  const cutoff = Date.now() - 90 * 60 * 1000;
  for (const [id, entry] of serverJobs.entries()) {
    if (entry.state.status !== 'running' && entry.createdAtMs < cutoff) {
      serverJobs.delete(id);
      try {
        fs.rmSync(entry.workDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

function escapeXml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToAssBgr(hex: string, alpha = '00'): string {
  const clean = (hex || '#38bdf8').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = clean.slice(0, 2).toUpperCase();
    const g = clean.slice(2, 4).toUpperCase();
    const b = clean.slice(4, 6).toUpperCase();
    return `&H${alpha}${b}${g}${r}`;
  }
  return `&H${alpha}F8BD38`;
}

function formatAssTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.round((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function buildLockedWordCuesServer(
  text: string,
  speechSpanSeconds: number,
  startOffsetSeconds = 0.02,
): WordCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || speechSpanSeconds <= 0) return [];

  const leadPad = Math.max(0, startOffsetSeconds);
  const activeSpan = Math.max(0.2, speechSpanSeconds - leadPad);

  const weights = words.map((w) => {
    const clean = w.replace(/[^a-zA-Z0-9]/g, '');
    const numericBonus = /\d/.test(clean) ? clean.length * 1.8 : 0;
    const base = Math.max(2, clean.length + numericBonus);
    const pauseBonus = /[.,!?;:]$/.test(w) ? 3.2 : 0;
    return base + pauseBonus;
  });
  const totalWeight = weights.reduce((acc, val) => acc + val, 0) || 1;

  let cursor = leadPad;
  return words.map((word, idx) => {
    const slice = (weights[idx] / totalWeight) * activeSpan;
    const cue: WordCue = {
      word,
      startOffset: cursor,
      endOffset: cursor + slice,
    };
    cursor += slice;
    return cue;
  });
}

function estimateSpokenWeight(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 10;
  return words.reduce((acc, w) => {
    const digits = (w.match(/\d/g) || []).length;
    const punct = /[.,!?;:]$/.test(w) ? 3 : 0;
    return acc + Math.max(3, w.length + digits * 2.5 + punct);
  }, 0);
}

function createWavBufferFromPcm16Mono(pcm: Int16Array, sampleRate = 48000): Buffer {
  const byteLength = pcm.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + byteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byteRate
  header.writeUInt16LE(2, 32); // blockAlign
  header.writeUInt16LE(16, 34); // bitsPerSample
  header.write('data', 36);
  header.writeUInt32LE(byteLength, 40);

  const dataBuf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return Buffer.concat([header, dataBuf]);
}

function extractPcm16FromCanonicalWav(wavBuf: Buffer): Int16Array {
  if (wavBuf.length < 44 || wavBuf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new Error('Normalized WAV missing RIFF header.');
  }
  let offset = 12;
  while (offset + 8 <= wavBuf.length) {
    const chunkId = wavBuf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = wavBuf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const start = offset + 8;
      const end = Math.min(wavBuf.length, start + chunkSize);
      const sampleCount = Math.floor((end - start) / 2);
      const pcm = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        pcm[i] = wavBuf.readInt16LE(start + i * 2);
      }
      return pcm;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error('Normalized WAV did not contain PCM data chunk.');
}

function runFfmpegAsync(
  args: string[],
  options?: {
    totalDurationSec?: number;
    onProgressPct?: (pct: number) => void;
  },
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    ff.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });

    if (options?.onProgressPct && options.totalDurationSec && options.totalDurationSec > 0) {
      let stdoutBuf = '';
      ff.stdout.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf8');
        const matches = stdoutBuf.match(/out_time_ms=(\d+)/g);
        if (matches && matches.length > 0) {
          const last = matches[matches.length - 1];
          const us = Number(last.split('=')[1]);
          if (Number.isFinite(us)) {
            const sec = us / 1_000_000;
            const pct = Math.max(0, Math.min(99, Math.round((sec / options.totalDurationSec!) * 100)));
            options.onProgressPct?.(pct);
          }
          stdoutBuf = stdoutBuf.slice(-400);
        }
      });
    }

    ff.on('error', (err) => reject(err));
    ff.on('close', (code) => {
      resolve({ code: code ?? 1, stderr });
    });
  });
}

async function normalizeAudioTo48kMonoPcm(
  rawBuf: Buffer,
  mimeType: string,
  workDir: string,
  tag: string,
): Promise<Int16Array> {
  const isRiff = rawBuf.length >= 12 && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF';
  const isPcm = !isRiff && /l16|pcm/i.test(mimeType);
  const rawExt = isRiff ? 'wav' : isPcm ? 'pcm' : /mp3|mpeg/i.test(mimeType) ? 'mp3' : 'bin';
  const rawPath = path.join(workDir, `raw_${tag}.${rawExt}`);
  const normPath = path.join(workDir, `norm_${tag}.wav`);

  fs.writeFileSync(rawPath, rawBuf);

  const inputArgs: string[] = [];
  if (isPcm) {
    const rateMatch = mimeType.match(/rate=(\d+)/i);
    const pcmRate = rateMatch?.[1] || '24000';
    inputArgs.push('-f', 's16le', '-ar', pcmRate, '-ac', '1', '-i', rawPath);
  } else {
    inputArgs.push('-i', rawPath);
  }

  const res = await runFfmpegAsync([
    '-y',
    ...inputArgs,
    '-ar',
    '48000',
    '-ac',
    '1',
    '-c:a',
    'pcm_s16le',
    normPath,
  ]);
  if (res.code !== 0 || !fs.existsSync(normPath)) {
    throw new Error(`Audio normalization failed: ${res.stderr.slice(-260)}`);
  }

  const wavBuf = fs.readFileSync(normPath);
  try {
    fs.unlinkSync(rawPath);
    fs.unlinkSync(normPath);
  } catch {
    // Ignore
  }
  return extractPcm16FromCanonicalWav(wavBuf);
}

function detectSpeechBoundsInPcm(pcm: Int16Array, sampleRate = 48000): {
  startSample: number;
  endSample: number;
} {
  const frameLen = Math.max(128, Math.floor(0.02 * sampleRate));
  const totalFrames = Math.floor(pcm.length / frameLen);
  if (totalFrames <= 2) {
    return { startSample: 0, endSample: pcm.length };
  }

  let peakRms = 0;
  const frameRms = new Float32Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    const start = f * frameLen;
    let sum = 0;
    for (let j = 0; j < frameLen; j += 2) {
      const v = pcm[start + j] / 32768;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / (frameLen / 2));
    frameRms[f] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  const threshold = Math.max(0.008, peakRms * 0.075);
  let firstActive = 0;
  while (firstActive < totalFrames - 1 && frameRms[firstActive] < threshold) {
    firstActive += 1;
  }
  let lastActive = totalFrames - 1;
  while (lastActive > firstActive && frameRms[lastActive] < threshold) {
    lastActive -= 1;
  }

  const startSample = Math.max(0, firstActive * frameLen - Math.floor(0.03 * sampleRate));
  const endSample = Math.min(
    pcm.length,
    Math.max(
      startSample + Math.floor(0.3 * sampleRate),
      (lastActive + 1) * frameLen + Math.floor(0.04 * sampleRate),
    ),
  );
  return { startSample, endSample };
}

function splitPcmAcrossScenes(
  rawPcm: Int16Array,
  scenes: VideoScene[],
  sampleRate = 48000,
): Int16Array[] {
  const { startSample, endSample } = detectSpeechBoundsInPcm(rawPcm, sampleRate);
  const fullPcm = rawPcm.subarray(startSample, endSample);
  if (scenes.length <= 1) return [fullPcm];

  const totalSamples = fullPcm.length;
  const frameSamples = Math.max(128, Math.floor(0.02 * sampleRate));
  const totalFrames = Math.floor(totalSamples / frameSamples);
  const frameRms = new Float32Array(totalFrames);
  let peakRms = 0;
  for (let f = 0; f < totalFrames; f++) {
    const offset = f * frameSamples;
    let sum = 0;
    for (let j = 0; j < frameSamples; j += 2) {
      const v = fullPcm[offset + j] / 32768;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / (frameSamples / 2));
    frameRms[f] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  const silenceThreshold = Math.max(0.01, peakRms * 0.075);
  const silenceRuns: Array<{ midSample: number; durationFrames: number }> = [];
  let runStart = -1;
  for (let f = 0; f < totalFrames; f++) {
    if (frameRms[f] <= silenceThreshold) {
      if (runStart === -1) runStart = f;
    } else if (runStart !== -1) {
      const len = f - runStart;
      if (len >= 4) {
        silenceRuns.push({
          midSample: Math.floor(((runStart + f) / 2) * frameSamples),
          durationFrames: len,
        });
      }
      runStart = -1;
    }
  }

  const weights = scenes.map((s) => estimateSpokenWeight(s.narration));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const cutSamples: number[] = [0];
  let cumulative = 0;
  const searchRadius = Math.floor(2.2 * sampleRate);

  for (let i = 0; i < scenes.length - 1; i++) {
    cumulative += weights[i];
    const approxSample = Math.floor((cumulative / totalWeight) * totalSamples);
    const prevCut = cutSamples[cutSamples.length - 1];
    const minSample = prevCut + Math.floor(0.65 * sampleRate);
    const maxSample = totalSamples - Math.floor(0.65 * sampleRate);
    const searchStart = Math.max(minSample, approxSample - searchRadius);
    const searchEnd = Math.min(maxSample, approxSample + searchRadius);

    const candidates = silenceRuns.filter(
      (r) => r.midSample >= searchStart && r.midSample <= searchEnd,
    );

    if (candidates.length > 0) {
      let best = candidates[0];
      let bestScore = -Infinity;
      for (const c of candidates) {
        const distSec = Math.abs(c.midSample - approxSample) / sampleRate;
        const durationSec = c.durationFrames * 0.02;
        const score = durationSec * 3.0 - distSec * 0.55;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      cutSamples.push(best.midSample);
    } else if (searchEnd > searchStart + frameSamples) {
      let bestSample = Math.max(minSample, Math.min(maxSample, approxSample));
      let lowestEnergy = Number.POSITIVE_INFINITY;
      const winFrames = 4;
      const startF = Math.floor(searchStart / frameSamples);
      const endF = Math.floor(searchEnd / frameSamples) - winFrames;
      for (let f = startF; f <= endF; f++) {
        let energy = 0;
        for (let k = 0; k < winFrames; k++) energy += frameRms[f + k];
        if (energy < lowestEnergy) {
          lowestEnergy = energy;
          bestSample = Math.floor((f + winFrames / 2) * frameSamples);
        }
      }
      cutSamples.push(bestSample);
    } else {
      cutSamples.push(Math.max(minSample, Math.min(maxSample, approxSample)));
    }
  }
  cutSamples.push(totalSamples);

  return scenes.map((_, idx) => {
    const rawSlice = fullPcm.subarray(cutSamples[idx], cutSamples[idx + 1]);
    const b = detectSpeechBoundsInPcm(rawSlice, sampleRate);
    return rawSlice.subarray(b.startSample, b.endSample);
  });
}

async function synthesizeAndLockScenesServer(params: {
  scenes: VideoScene[];
  provider: TtsProviderId;
  voiceName: string;
  stylePrompt: string;
  speakingRate: number;
  workDir: string;
  deps: ServerEngineDeps;
  onSceneProgress?: (done: number, total: number) => void;
}): Promise<{ scenes: VideoScene[]; sceneWavPaths: Array<string | null> }> {
  if (params.provider === 'webspeech') {
    const silentScenes = params.scenes.map((s) => ({
      ...s,
      durationSeconds: Math.max(1.5, s.durationSeconds || 5),
      wordCues: s.wordCues || buildLockedWordCuesServer(s.narration, Math.max(1.5, s.durationSeconds || 5)),
    }));
    return { scenes: silentScenes, sceneWavPaths: silentScenes.map(() => null) };
  }

  const total = params.scenes.length;
  const updatedScenes: VideoScene[] = new Array(total);
  const sceneWavPaths: Array<string | null> = new Array(total).fill(null);
  let completed = 0;

  const sceneCacheKey = (scene: VideoScene) => {
    const rawText = (scene.narration.trim() || scene.captionText.trim() || 'Scene narration.').trim();
    const spokenText = /[.!?]$/.test(rawText) ? rawText : `${rawText}.`;
    return {
      rawText,
      spokenText,
      key: `${params.provider}|${params.voiceName}|${params.stylePrompt.trim()}|${params.speakingRate}|${spokenText}`,
    };
  };

  const uncachedIndices: number[] = [];
  params.scenes.forEach((scene, idx) => {
    const meta = sceneCacheKey(scene);
    const cachedPcm = serverScenePcmCache.get(meta.key);
    if (cachedPcm) {
      const wavPath = path.join(params.workDir, `scene_${idx}.wav`);
      fs.writeFileSync(wavPath, createWavBufferFromPcm16Mono(cachedPcm, 48000));
      sceneWavPaths[idx] = wavPath;
      const speechDur = cachedPcm.length / 48000;
      const paddedDur = Math.round((speechDur + 0.1) * 100) / 100;
      updatedScenes[idx] = {
        ...scene,
        audioMimeType: 'audio/wav',
        audioDurationSeconds: speechDur,
        durationSeconds: paddedDur,
        wordCues: buildLockedWordCuesServer(meta.rawText, speechDur, 0.02),
      };
      completed += 1;
    } else {
      uncachedIndices.push(idx);
    }
  });

  if (completed > 0) {
    params.onSceneProgress?.(completed, total);
  }

  const MAX_SCENES_PER_CALL = 6;
  for (let start = 0; start < uncachedIndices.length; start += MAX_SCENES_PER_CALL) {
    const groupIndices = uncachedIndices.slice(start, start + MAX_SCENES_PER_CALL);
    const groupScenes = groupIndices.map((idx) => params.scenes[idx]);
    const combinedText = groupScenes.map((s) => sceneCacheKey(s).spokenText).join('\n\n... \n\n');

    const ttsRes = await params.deps.synthesizeTts({
      text: combinedText,
      provider: params.provider,
      voiceName: params.voiceName,
      stylePrompt: params.stylePrompt,
      speakingRate: params.speakingRate,
    });

    const rawBuf = Buffer.from(ttsRes.audioBase64, 'base64');
    const pcmGroup = await normalizeAudioTo48kMonoPcm(
      rawBuf,
      ttsRes.mimeType,
      params.workDir,
      `grp_${start}`,
    );
    const slices = splitPcmAcrossScenes(pcmGroup, groupScenes, 48000);

    groupIndices.forEach((sceneIdx, localIdx) => {
      const scene = params.scenes[sceneIdx];
      const meta = sceneCacheKey(scene);
      const pcmSlice = slices[localIdx] || pcmGroup;

      if (serverScenePcmCache.size > 100) {
        const oldestKey = serverScenePcmCache.keys().next().value;
        if (oldestKey) serverScenePcmCache.delete(oldestKey);
      }
      serverScenePcmCache.set(meta.key, pcmSlice);

      const wavPath = path.join(params.workDir, `scene_${sceneIdx}.wav`);
      fs.writeFileSync(wavPath, createWavBufferFromPcm16Mono(pcmSlice, 48000));
      sceneWavPaths[sceneIdx] = wavPath;

      const speechDur = pcmSlice.length / 48000;
      const paddedDur = Math.round((speechDur + 0.1) * 100) / 100;
      updatedScenes[sceneIdx] = {
        ...scene,
        audioMimeType: 'audio/wav',
        audioDurationSeconds: speechDur,
        durationSeconds: paddedDur,
        wordCues: buildLockedWordCuesServer(meta.rawText, speechDur, 0.02),
      };

      completed += 1;
      params.onSceneProgress?.(completed, total);
    });
  }

  return { scenes: updatedScenes, sceneWavPaths };
}

function buildArchetypeSvgGeometry(
  archetype: string,
  variant: number,
  w: number,
  h: number,
  accent: string,
  secondary: string,
  particle: string,
  hudLabel: string,
  sceneTitle: string,
): string {
  const cx = w / 2;
  const cy = Math.round(h * 0.42);
  const scale = w < h ? 1 : 0.92;
  const rBase = Math.round(Math.min(w, h) * 0.28 * scale);

  // Subtle ambient particles (deterministic positions)
  let particlesSvg = '';
  for (let i = 0; i < 28; i++) {
    const px = Math.round(((i * 197 + variant * 73) % 94 + 3) * (w / 100));
    const py = Math.round(((i * 313 + variant * 131) % 88 + 6) * (h / 100));
    const pr = 1.6 + (i % 4) * 1.1;
    const op = (0.18 + (i % 5) * 0.11).toFixed(2);
    particlesSvg += `<circle cx="${px}" cy="${py}" r="${pr}" fill="${particle}" fill-opacity="${op}"/>`;
  }

  // Engineering grid lines
  let gridSvg = '';
  const step = Math.round(w / 9);
  for (let gx = step; gx < w; gx += step) {
    gridSvg += `<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="${accent}" stroke-opacity="0.06" stroke-width="1"/>`;
  }
  for (let gy = step; gy < h; gy += step) {
    gridSvg += `<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="${accent}" stroke-opacity="0.06" stroke-width="1"/>`;
  }

  let motifSvg = '';
  switch (archetype) {
    case 'code': {
      const boxW = Math.round(w * 0.78);
      const boxH = Math.round(h * 0.34);
      const bx = cx - boxW / 2;
      const by = cy - boxH / 2;
      let lines = '';
      for (let i = 0; i < 9; i++) {
        const lw = Math.round(boxW * (0.25 + ((i * 37 + variant * 19) % 55) / 100));
        const lx = bx + 36 + ((i % 3) * 22);
        const ly = by + 76 + i * 32;
        const col = i % 3 === 0 ? accent : i % 3 === 1 ? secondary : particle;
        lines += `<rect x="${lx}" y="${ly}" width="${lw}" height="10" rx="5" fill="${col}" fill-opacity="0.55"/>`;
      }
      motifSvg = `
        <rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="18" fill="#050b14" fill-opacity="0.72" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
        <circle cx="${bx + 28}" cy="${by + 26}" r="6" fill="#fb7185"/>
        <circle cx="${bx + 50}" cy="${by + 26}" r="6" fill="#fbbf24"/>
        <circle cx="${bx + 72}" cy="${by + 26}" r="6" fill="#34d399"/>
        ${lines}
      `;
      break;
    }
    case 'processor': {
      const s = rBase * 1.45;
      const x0 = cx - s / 2;
      const y0 = cy - s / 2;
      let pins = '';
      for (let i = 0; i < 8; i++) {
        const pos = x0 + 26 + i * ((s - 52) / 7);
        pins += `<line x1="${pos}" y1="${y0 - 28}" x2="${pos}" y2="${y0}" stroke="${accent}" stroke-width="4" stroke-opacity="0.75"/>`;
        pins += `<line x1="${pos}" y1="${y0 + s}" x2="${pos}" y2="${y0 + s + 28}" stroke="${accent}" stroke-width="4" stroke-opacity="0.75"/>`;
      }
      motifSvg = `
        ${pins}
        <rect x="${x0}" y="${y0}" width="${s}" height="${s}" rx="20" fill="#060f1c" fill-opacity="0.78" stroke="${accent}" stroke-width="3" stroke-opacity="0.85"/>
        <rect x="${x0 + 34}" y="${y0 + 34}" width="${s - 68}" height="${s - 68}" rx="12" fill="${accent}" fill-opacity="0.1" stroke="${secondary}" stroke-width="2" stroke-opacity="0.75"/>
        <rect x="${cx - 48}" y="${cy - 48}" width="96" height="96" rx="14" fill="${secondary}" fill-opacity="0.22" stroke="${particle}" stroke-width="2"/>
      `;
      break;
    }
    case 'neural':
    case 'lattice': {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + variant * 0.4;
        const rad = i % 2 === 0 ? rBase * 0.92 : rBase * 0.52;
        pts.push([Math.round(cx + Math.cos(ang) * rad), Math.round(cy + Math.sin(ang) * rad)]);
      }
      let edges = '';
      for (let i = 0; i < pts.length; i++) {
        const next = pts[(i + 1) % pts.length];
        const opp = pts[(i + 3) % pts.length];
        edges += `<line x1="${pts[i][0]}" y1="${pts[i][1]}" x2="${next[0]}" y2="${next[1]}" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>`;
        edges += `<line x1="${pts[i][0]}" y1="${pts[i][1]}" x2="${opp[0]}" y2="${opp[1]}" stroke="${secondary}" stroke-opacity="0.28" stroke-width="1.5"/>`;
      }
      const nodes = pts
        .map(
          ([nx, ny], idx) =>
            `<circle cx="${nx}" cy="${ny}" r="${idx % 2 === 0 ? 11 : 7}" fill="${idx % 2 === 0 ? accent : secondary}" fill-opacity="0.88"/>`,
        )
        .join('');
      motifSvg = `${edges}<circle cx="${cx}" cy="${cy}" r="22" fill="${particle}" fill-opacity="0.35" stroke="${accent}" stroke-width="2"/>${nodes}`;
      break;
    }
    case 'market': {
      const bw = Math.round(w * 0.78);
      const bx = cx - bw / 2;
      const by = cy - 110;
      let bars = '';
      let pathD = '';
      for (let i = 0; i < 10; i++) {
        const bh = 45 + ((i * 43 + variant * 29) % 140);
        const x = bx + 20 + i * ((bw - 40) / 10);
        const y = by + 210 - bh;
        const up = (i + variant) % 3 !== 0;
        bars += `<rect x="${x}" y="${y}" width="24" height="${bh}" rx="4" fill="${up ? accent : secondary}" fill-opacity="0.58"/>`;
        pathD += `${i === 0 ? 'M' : 'L'}${x + 12} ${y - 14} `;
      }
      motifSvg = `${bars}<path d="${pathD}" fill="none" stroke="${particle}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    }
    case 'helix': {
      let rungs = '';
      let p1 = '';
      let p2 = '';
      for (let i = 0; i <= 14; i++) {
        const y = cy - rBase + (i / 14) * (rBase * 2);
        const phase = i * 0.55 + variant;
        const x1 = cx + Math.sin(phase) * (rBase * 0.48);
        const x2 = cx - Math.sin(phase) * (rBase * 0.48);
        p1 += `${i === 0 ? 'M' : 'L'}${x1.toFixed(1)} ${y.toFixed(1)} `;
        p2 += `${i === 0 ? 'M' : 'L'}${x2.toFixed(1)} ${y.toFixed(1)} `;
        rungs += `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${particle}" stroke-opacity="0.4" stroke-width="2.5"/>`;
      }
      motifSvg = `${rungs}<path d="${p1}" fill="none" stroke="${accent}" stroke-width="5"/><path d="${p2}" fill="none" stroke="${secondary}" stroke-width="5"/>`;
      break;
    }
    case 'spectrum':
    case 'fluid': {
      let bars = '';
      for (let i = 0; i < 18; i++) {
        const x = cx - 230 + i * 26;
        const bh = 38 + Math.round(Math.abs(Math.sin(i * 0.55 + variant)) * 180);
        bars += `<rect x="${x}" y="${cy - bh / 2}" width="14" height="${bh}" rx="7" fill="${i % 2 === 0 ? accent : secondary}" fill-opacity="0.72"/>`;
      }
      motifSvg = bars;
      break;
    }
    case 'orbital':
    case 'radar':
    case 'chronicle':
    default: {
      motifSvg = `
        <circle cx="${cx}" cy="${cy}" r="${rBase}" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="3" stroke-dasharray="14 8"/>
        <circle cx="${cx}" cy="${cy}" r="${Math.round(rBase * 0.7)}" fill="none" stroke="${secondary}" stroke-opacity="0.55" stroke-width="2.5"/>
        <circle cx="${cx}" cy="${cy}" r="${Math.round(rBase * 0.38)}" fill="${accent}" fill-opacity="0.16" stroke="${particle}" stroke-width="2"/>
        <line x1="${cx - rBase - 30}" y1="${cy}" x2="${cx + rBase + 30}" y2="${cy}" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.5"/>
        <line x1="${cx}" y1="${cy - rBase - 30}" x2="${cx}" y2="${cy + rBase + 30}" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.5"/>
      `;
      break;
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="72%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/>
      <stop offset="35%" stop-color="${getCenterStop(variant)}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#02050b" stop-opacity="1"/>
    </radialGradient>
    <radialGradient id="glow" cx="50%" cy="42%" r="40%">
      <stop offset="0%" stop-color="${secondary}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${secondary}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="#030712"/>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <circle cx="${cx}" cy="${cy}" r="${Math.round(rBase * 1.45)}" fill="url(#glow)"/>
  ${gridSvg}
  ${particlesSvg}
  ${motifSvg}
  <rect x="${Math.round(w * 0.08)}" y="${Math.round(h * 0.06)}" width="${Math.round(w * 0.84)}" height="44" rx="10" fill="#050a14" fill-opacity="0.68" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.5"/>
  <text x="${Math.round(w * 0.11)}" y="${Math.round(h * 0.06) + 28}" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="16" font-weight="600" fill="${accent}" letter-spacing="2">${escapeXml(hudLabel)}</text>
  <text x="${cx}" y="${Math.round(h * 0.68)}" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="22" font-weight="600" fill="${particle}" fill-opacity="0.72">${escapeXml(sceneTitle.slice(0, 44))}</text>
</svg>`;
}

function getCenterStop(variant: number): string {
  const shades = ['#0a192f', '#12102c', '#091f26', '#1e1222'];
  return shades[variant % shades.length];
}

function buildAssSubtitlesFile(params: {
  scenes: VideoScene[];
  width: number;
  height: number;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  accentHex: string;
}): string {
  const isVertical = params.height > params.width;
  const baseFontSize = Math.round((isVertical ? 46 : 38) * Math.max(0.7, Math.min(1.4, params.captionFontScale || 1)));
  const marginV = isVertical ? 235 : 75;
  const accentAss = hexToAssBgr(params.accentHex, '00');

  const borderStyle = params.captionStyle === 'lower-third' ? 3 : 1;
  const outline = params.captionStyle === 'lower-third' ? 14 : 3.5;
  const primaryColor = params.captionStyle === 'kinetic' ? accentAss : '&H00FFFFFF';

  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${params.width}`,
    `PlayResY: ${params.height}`,
    'WrapStyle: 1',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Main,Noto Sans,${baseFontSize},${primaryColor},&H00FFFFFF,&H00040812,&H96050A14,-1,0,0,0,100,100,0,0,${borderStyle},${outline},1.5,2,46,46,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  let timelineCursor = 0;
  for (const scene of params.scenes) {
    const sceneDur = Math.max(1.5, scene.durationSeconds || 5);
    const cues =
      scene.wordCues && scene.wordCues.length > 0
        ? scene.wordCues
        : buildLockedWordCuesServer(scene.narration || scene.captionText, sceneDur, 0.02);

    if (params.captionStyle === 'kinetic' && cues.length > 0) {
      const chunkSize = isVertical ? 4 : 6;
      for (let i = 0; i < cues.length; i += chunkSize) {
        const chunk = cues.slice(i, i + chunkSize);
        const startSec = timelineCursor + chunk[0].startOffset;
        const endSec =
          i + chunkSize < cues.length
            ? timelineCursor + cues[i + chunkSize].startOffset
            : timelineCursor + sceneDur - 0.03;

        const safeEnd = Math.max(startSec + 0.15, endSec);
        const karaokeText = chunk
          .map((c) => {
            const wordDurCs = Math.max(8, Math.round((c.endOffset - c.startOffset) * 100));
            const cleanWord = c.word.replace(/[\r\n{}]+/g, ' ').trim();
            return `{\\kf${wordDurCs}}${cleanWord}`;
          })
          .join(' ');
        lines.push(
          `Dialogue: 0,${formatAssTimestamp(startSec)},${formatAssTimestamp(safeEnd)},Main,,0,0,0,,${karaokeText}`,
        );
      }
    } else {
      const rawCap = (scene.captionText || scene.narration || '')
        .replace(/[\r\n{}]+/g, ' ')
        .trim();
      if (rawCap) {
        lines.push(
          `Dialogue: 0,${formatAssTimestamp(timelineCursor + 0.05)},${formatAssTimestamp(
            timelineCursor + sceneDur - 0.05,
          )},Main,,0,0,0,,${rawCap}`,
        );
      }
    }

    timelineCursor += sceneDur;
  }

  return lines.join('\n');
}

function buildSubscribeOutroOverlaySvg(params: {
  width: number;
  height: number;
  outro: SubscribeOutroRenderConfig;
  accentHex: string;
}): string {
  const { width: w, height: h, outro, accentHex } = params;
  const isVertical = h > w;
  const cardW = Math.round(isVertical ? w * 0.84 : w * 0.6);
  const cardH = Math.round(isVertical ? h * 0.43 : h * 0.52);
  const cardX = Math.round((w - cardW) / 2);
  const cardY = Math.round(isVertical ? h * 0.16 : h * 0.11);
  const cx = Math.round(w / 2);

  const channelName = (outro.channelName || 'Our Channel').trim();
  const initials = getChannelInitials(channelName);
  const headline = `Subscribe to ${channelName}`;

  // Responsive wrap up to 2 lines so any connected channel name fits cleanly
  const maxCharsPerLine = isVertical ? 21 : 28;
  const words = headline.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (test.length > maxCharsPerLine && cur) {
      lines.push(cur);
      cur = word;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  const displayLines = lines.slice(0, 2);
  const longestLen = Math.max(...displayLines.map((l) => l.length), 12);
  const headFontSize = Math.max(
    22,
    Math.min(isVertical ? 40 : 44, Math.round((cardW * 0.8) / (longestLen * 0.54))),
  );

  const avatarR = Math.round(Math.min(cardW, cardH) * 0.135);
  const avatarY = Math.round(cardY + cardH * 0.3);
  const eyebrowY = Math.round(cardY + cardH * 0.11);
  const headlineY = Math.round(cardY + cardH * (displayLines.length > 1 ? 0.48 : 0.51));
  const lineStep = Math.round(headFontSize * 1.18);
  const subY = Math.round(cardY + cardH * (displayLines.length > 1 ? 0.665 : 0.63));
  const subText = outro.subscriberCountLabel
    ? `${outro.subscriberCountLabel} · Tap to join`
    : 'Hit Subscribe for new Shorts';

  const ctaH = Math.round(cardH * 0.165);
  const ctaW = Math.round(cardW * 0.56);
  const bellSize = ctaH;
  const totalRowW = ctaW + 14 + bellSize;
  const ctaX = Math.round(cx - totalRowW / 2);
  const ctaY = Math.round(cardY + cardH * 0.74);
  const ctaRx = Math.round(ctaH / 2);

  const playBox = Math.round(ctaH * 0.44);
  const playX = Math.round(ctaX + ctaW * 0.16);
  const playY = Math.round(ctaY + ctaH * 0.5);
  const bellCx = Math.round(ctaX + ctaW + 14 + bellSize / 2);
  const bellCy = Math.round(ctaY + ctaH / 2);
  const bellR = Math.round(bellSize * 0.22);

  const headlineSvg = displayLines
    .map(
      (ln, idx) =>
        `<text x="${cx}" y="${headlineY + idx * lineStep}" text-anchor="middle" dominant-baseline="middle" font-family="Noto Sans, sans-serif" font-size="${headFontSize}" font-weight="700" fill="#ffffff">${escapeXml(ln)}</text>`,
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="scrim" cx="50%" cy="${isVertical ? '37%' : '39%'}" r="65%">
      <stop offset="0%" stop-color="#040710" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#040710" stop-opacity="0.24"/>
    </radialGradient>
    <linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ef4444" stop-opacity="0.9"/>
      <stop offset="50%" stop-color="#f97316" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0.88"/>
    </linearGradient>
    <linearGradient id="sheen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="ctaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#dc2626"/>
      <stop offset="100%" stop-color="#ef4444"/>
    </linearGradient>
    <linearGradient id="ctaShine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#scrim)"/>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="22" fill="#0a0f1d" fill-opacity="0.93" stroke="url(#rim)" stroke-width="2.5"/>
  <rect x="${cardX + 2}" y="${cardY + 2}" width="${cardW - 4}" height="${Math.round(cardH * 0.44)}" rx="20" fill="url(#sheen)"/>
  <text x="${cx}" y="${eyebrowY}" text-anchor="middle" dominant-baseline="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="${Math.max(12, Math.round(cardW * 0.025))}" font-weight="700" fill="#f87171" letter-spacing="2">THANKS FOR WATCHING</text>
  <circle cx="${cx}" cy="${avatarY}" r="${avatarR + 9}" fill="none" stroke="#ef4444" stroke-opacity="0.32" stroke-width="2"/>
  <circle cx="${cx}" cy="${avatarY}" r="${avatarR}" fill="#0f172a" stroke="url(#rim)" stroke-width="3.5"/>
  <text x="${cx}" y="${avatarY + 2}" text-anchor="middle" dominant-baseline="middle" font-family="Noto Sans, sans-serif" font-size="${Math.round(avatarR * 0.78)}" font-weight="700" fill="#f8fafc">${escapeXml(initials)}</text>
  ${headlineSvg}
  <text x="${cx}" y="${subY}" text-anchor="middle" dominant-baseline="middle" font-family="Noto Sans, sans-serif" font-size="${Math.max(14, Math.round(cardW * 0.031))}" font-weight="500" fill="#cbd5e1" fill-opacity="0.88">${escapeXml(subText)}</text>
  <rect x="${ctaX}" y="${ctaY}" width="${ctaW}" height="${ctaH}" rx="${ctaRx}" fill="url(#ctaGrad)"/>
  <rect x="${ctaX + Math.round(ctaW * 0.25)}" y="${ctaY}" width="${Math.round(ctaW * 0.4)}" height="${ctaH}" fill="url(#ctaShine)"/>
  <rect x="${Math.round(playX - playBox * 0.62)}" y="${Math.round(playY - playBox * 0.46)}" width="${Math.round(playBox * 1.24)}" height="${Math.round(playBox * 0.92)}" rx="6" fill="#ffffff" fill-opacity="0.96"/>
  <polygon points="${Math.round(playX - playBox * 0.14)},${Math.round(playY - playBox * 0.24)} ${Math.round(playX + playBox * 0.28)},${playY} ${Math.round(playX - playBox * 0.14)},${Math.round(playY + playBox * 0.24)}" fill="#dc2626"/>
  <text x="${Math.round(ctaX + ctaW * 0.61)}" y="${Math.round(ctaY + ctaH * 0.52)}" text-anchor="middle" dominant-baseline="middle" font-family="Noto Sans, sans-serif" font-size="${Math.max(15, Math.round(ctaH * 0.38))}" font-weight="700" fill="#ffffff" letter-spacing="1.2">SUBSCRIBE</text>
  <circle cx="${bellCx}" cy="${bellCy}" r="${Math.round(bellSize / 2)}" fill="#ffffff" fill-opacity="0.1" stroke="#ffffff" stroke-opacity="0.25" stroke-width="1.5"/>
  <path d="M ${bellCx - bellR} ${bellCy + Math.round(bellR * 0.55)} L ${bellCx + bellR} ${bellCy + Math.round(bellR * 0.55)} L ${bellCx + Math.round(bellR * 0.72)} ${bellCy - Math.round(bellR * 0.2)} A ${Math.round(bellR * 0.72)} ${Math.round(bellR * 0.72)} 0 1 0 ${bellCx - Math.round(bellR * 0.72)} ${bellCy - Math.round(bellR * 0.2)} Z" fill="#fbbf24"/>
  <circle cx="${bellCx}" cy="${bellCy + Math.round(bellR * 0.8)}" r="${Math.max(3, Math.round(bellR * 0.25))}" fill="#fbbf24"/>
</svg>`;
}

async function compileVideoOnServerFfmpeg(params: {
  title: string;
  scenes: VideoScene[];
  sceneWavPaths: Array<string | null>;
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  ambientBedEnabled: boolean;
  exportQuality: 'standard' | 'high';
  subscribeOutro?: SubscribeOutroRenderConfig;
  workDir: string;
  outputFilename: string;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{ filePath: string; sizeBytes: number; durationSeconds: number; resolution: string }> {
  const width = params.aspectRatio === '9:16' ? 720 : 1280;
  const height = params.aspectRatio === '9:16' ? 1280 : 720;
  const scaleW = Math.round(width * 1.08);
  const scaleH = Math.round(height * 1.08);

  let totalDuration = 0;
  const inputArgs: string[] = ['-y', '-progress', 'pipe:1', '-nostats'];
  const filterChains: string[] = [];

  const firstPreset = getBackgroundPreset(params.scenes[0]?.motif);
  const accentHex = params.scenes[0]?.accentColor || firstPreset.colors.accent;

  // Prepare visual inputs (index 0 .. N-1)
  params.scenes.forEach((scene, i) => {
    const dur = Math.max(1.5, Number(scene.durationSeconds) || 5);
    totalDuration += dur;

    let visualInputPath = '';
    if (scene.customBackgroundUrl && scene.customBackgroundUrl.startsWith('data:image/')) {
      const m = scene.customBackgroundUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
      if (m?.[2]) {
        const ext = m[1].includes('png') ? 'png' : 'jpg';
        visualInputPath = path.join(params.workDir, `custom_${i}.${ext}`);
        fs.writeFileSync(visualInputPath, Buffer.from(m[2], 'base64'));
      }
    }

    if (!visualInputPath) {
      const preset = getBackgroundPreset(scene.motif);
      const effectiveAccent = scene.accentColor || preset.colors.accent;
      const svgContent = buildArchetypeSvgGeometry(
        preset.archetype,
        preset.variant,
        width,
        height,
        effectiveAccent,
        preset.colors.secondary,
        preset.colors.particle,
        preset.hudLabel,
        scene.captionText || params.title,
      );
      visualInputPath = path.join(params.workDir, `scene_${i}.svg`);
      fs.writeFileSync(visualInputPath, svgContent);
    }

    inputArgs.push('-loop', '1', '-framerate', '30', '-t', dur.toFixed(3), '-i', visualInputPath);
    const fadeIn = i === 0 ? '' : ',fade=t=in:st=0:d=0.22';
    filterChains.push(
      `[${i}:v]scale=${scaleW}:${scaleH}:force_original_aspect_ratio=increase,crop=${width}:${height}:'(iw-ow)/2+sin(t*0.85+${i})*14':'(ih-oh)/2+cos(t*0.65+${i})*16',setsar=1${fadeIn}[v${i}]`,
    );
  });

  // Prepare audio inputs (index N .. 2N-1)
  const audioInputBaseIdx = params.scenes.length;
  params.scenes.forEach((scene, i) => {
    const dur = Math.max(1.5, Number(scene.durationSeconds) || 5);
    const wavPath = params.sceneWavPaths[i];
    const inIdx = audioInputBaseIdx + i;
    if (wavPath && fs.existsSync(wavPath)) {
      inputArgs.push('-i', wavPath);
      filterChains.push(
        `[${inIdx}:a]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=${dur.toFixed(
          3,
        )},atrim=0:${dur.toFixed(3)}[a${i}]`,
      );
    } else {
      inputArgs.push('-f', 'lavfi', '-t', dur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
      filterChains.push(`[${inIdx}:a]atrim=0:${dur.toFixed(3)}[a${i}]`);
    }
  });

  let nextInputIdx = audioInputBaseIdx + params.scenes.length;
  const vInputs = params.scenes.map((_, i) => `[v${i}]`).join('');
  const aInputs = params.scenes.map((_, i) => `[a${i}]`).join('');

  if (params.ambientBedEnabled) {
    const ambBaseIdx = nextInputIdx++;
    inputArgs.push(
      '-f',
      'lavfi',
      '-t',
      totalDuration.toFixed(3),
      '-i',
      `aevalsrc=0.015*(sin(2*PI*110*t)+sin(2*PI*164.81*t)+sin(2*PI*220*t)):s=48000:c=stereo`,
    );
    filterChains.push(`${aInputs}concat=n=${params.scenes.length}:v=0:a=1[avoice]`);
    filterChains.push(
      `[${ambBaseIdx}:a]lowpass=f=280[aamb];[avoice][aamb]amix=inputs=2:duration=first:dropout_transition=0[aout]`,
    );
  } else {
    filterChains.push(`${aInputs}concat=n=${params.scenes.length}:v=0:a=1[aout]`);
  }

  let videoStageTag = 'vconcat';
  filterChains.push(`${vInputs}concat=n=${params.scenes.length}:v=1:a=0[${videoStageTag}]`);

  if (params.subscribeOutro?.enabled) {
    const outroInIdx = nextInputIdx++;
    const { outroStart, outroDuration } = getOutroTimingWindow(totalDuration);
    const outroSvg = buildSubscribeOutroOverlaySvg({
      width,
      height,
      outro: params.subscribeOutro,
      accentHex,
    });
    const outroPath = path.join(params.workDir, 'outro_overlay.svg');
    fs.writeFileSync(outroPath, outroSvg);
    inputArgs.push('-loop', '1', '-framerate', '30', '-t', outroDuration.toFixed(3), '-i', outroPath);
    filterChains.push(
      `[${outroInIdx}:v]scale=${width}:${height},format=rgba,fade=t=in:st=0:d=0.35:alpha=1,setpts=PTS-STARTPTS+${outroStart.toFixed(
        3,
      )}/TB[voutro]`,
    );
    filterChains.push(
      `[${videoStageTag}][voutro]overlay=0:0:enable='gte(t,${outroStart.toFixed(3)})':eof_action=pass[vwith_outro]`,
    );
    videoStageTag = 'vwith_outro';
  }

  if (params.captionStyle !== 'off') {
    const assPath = path.join(params.workDir, 'subtitles.ass');
    const assContent = buildAssSubtitlesFile({
      scenes: params.scenes,
      width,
      height,
      captionStyle: params.captionStyle,
      captionFontScale: params.captionFontScale,
      accentHex,
    });
    fs.writeFileSync(assPath, assContent);
    const safeAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    filterChains.push(`[${videoStageTag}]ass='${safeAssPath}'[vout]`);
  } else {
    filterChains.push(`[${videoStageTag}]null[vout]`);
  }

  const outPath = path.join(params.workDir, params.outputFilename);
  const crf = params.exportQuality === 'standard' ? '25' : '21';

  const fullArgs = [
    ...inputArgs,
    '-filter_complex',
    filterChains.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    crf,
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    outPath,
  ];

  params.onProgress?.(12, 'Encoding synchronized MP4 frames & 48kHz audio...');
  const res = await runFfmpegAsync(fullArgs, {
    totalDurationSec: totalDuration,
    onProgressPct: (pct) => {
      const scaled = Math.min(97, Math.max(14, Math.round(12 + pct * 0.85)));
      params.onProgress?.(scaled, `Rendering MP4 video + synced audio (${scaled}%)...`);
    },
  });

  if (res.code !== 0 || !fs.existsSync(outPath)) {
    throw new Error(`Server FFmpeg export failed: ${res.stderr.slice(-360)}`);
  }

  const stat = fs.statSync(outPath);
  if (stat.size < 2048) {
    throw new Error('Exported MP4 file was unexpectedly empty.');
  }

  params.onProgress?.(100, 'Compilation complete (100% synced video & audio)');
  return {
    filePath: outPath,
    sizeBytes: stat.size,
    durationSeconds: Number(totalDuration.toFixed(2)),
    resolution: `${width}x${height}`,
  };
}

function formatServerYouTubeUploadError(status: number, rawBody: string): string {
  const trimmed = rawBody.trim();
  if (/uploadLimitExceeded/i.test(trimmed)) {
    return 'YouTube daily upload limit reached for this channel. Your account stays connected and your compiled MP4 is saved in Exports so you can upload later or click Resume after the daily limit resets.';
  }
  if (/quotaExceeded|dailyLimitExceeded/i.test(trimmed)) {
    return 'YouTube API daily quota exceeded for today. Your account stays connected and your compiled MP4 is saved in Exports.';
  }
  if (status === 401 || /UNAUTHENTICATED|Invalid Credentials|authError/i.test(trimmed)) {
    return 'Google YouTube upload token expired (1-hour limit). Your account stays connected and your compiled MP4 is saved in Exports—click Resume to refresh permission.';
  }
  if (/youtubeSignupRequired/i.test(trimmed)) {
    return 'This Google account does not have a YouTube channel created yet.';
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      return `YouTube upload failed (${status}): ${parsed.error.message}`;
    }
  } catch {
    // Non-JSON response
  }
  return `YouTube upload failed (${status}): ${trimmed.slice(0, 220) || 'Unknown YouTube API error'}`;
}

async function uploadVideoFileToYouTubeServer(params: {
  filePath: string;
  sizeBytes: number;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: PrivacyStatus;
  accessToken: string;
}): Promise<{
  videoId: string;
  studioUrl: string;
  watchUrl: string;
  privacyStatus: PrivacyStatus;
}> {
  const metadata = {
    snippet: {
      title: params.title.slice(0, 95),
      description: params.description.slice(0, 4900),
      tags: params.tags.slice(0, 15),
      categoryId: '28',
    },
    status: {
      privacyStatus: params.privacyStatus,
      selfDeclaredMadeForKids: false,
    },
  };

  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(params.sizeBytes),
        'X-Upload-Content-Type': 'video/mp4',
      },
      body: JSON.stringify(metadata),
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!initRes.ok) {
    const txt = await initRes.text().catch(() => '');
    throw new Error(formatServerYouTubeUploadError(initRes.status, txt));
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload Location header.');
  }

  const fileBytes = fs.readFileSync(params.filePath);
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(fileBytes.length),
    },
    body: fileBytes,
    signal: AbortSignal.timeout(90000),
  });
  if (!putRes.ok) {
    const txt = await putRes.text().catch(() => '');
    throw new Error(formatServerYouTubeUploadError(putRes.status, txt));
  }
  const uploaded = (await putRes.json()) as { id?: string };
  if (!uploaded.id) {
    throw new Error('YouTube upload completed without returning a video ID.');
  }

  return {
    videoId: uploaded.id,
    studioUrl: `https://studio.youtube.com/video/${uploaded.id}/edit`,
    watchUrl: `https://www.youtube.com/watch?v=${uploaded.id}`,
    privacyStatus: params.privacyStatus,
  };
}

export function createServerJobManager(deps: ServerEngineDeps) {
  function computeOverall(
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

  function startCompileJob(payload: CompileJobRequestPayload): { jobId: string } {
    pruneOldJobs();
    const jobId = `job_cmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const workDir = path.join(JOBS_ROOT_DIR, jobId);
    ensureDir(workDir);

    const needsTts = payload.ttsProvider !== 'webspeech' && (payload.needsTts ?? true);
    const weights = [28, 72];
    const initialState: ServerJobState = {
      jobId,
      kind: 'compile',
      status: 'running',
      overallPercent: 5,
      currentItemIndex: 1,
      totalItems: 1,
      title: `Exporting Video: "${payload.title}"`,
      subtitle: 'Running uninterrupted background export on server...',
      steps: [
        {
          id: 'verify_audio',
          label: 'Audio Track Prep',
          detail: needsTts ? `Synthesizing ${payload.ttsProvider} speech...` : 'Preparing audio...',
          status: needsTts ? 'active' : 'completed',
          percent: needsTts ? 10 : 100,
        },
        {
          id: 'compile_video',
          label: 'Background MP4 + Audio Export',
          detail: needsTts ? 'Waiting for audio track...' : 'Starting FFmpeg encoder...',
          status: needsTts ? 'pending' : 'active',
          percent: 0,
        },
      ],
      artifacts: [],
      uploadedVideoIds: [],
      logMessages: [`Started server export for "${payload.title}"`],
      updatedAtMs: Date.now(),
    };

    const artifactFiles = new Map<number, ServerVideoArtifactMeta>();
    serverJobs.set(jobId, { state: initialState, artifactFiles, workDir, createdAtMs: Date.now() });

    void (async () => {
      try {
        const entry = serverJobs.get(jobId)!;
        const setStep = (stepId: string, patch: Partial<AutomationStepProgress>) => {
          entry.state.steps = entry.state.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
          entry.state.overallPercent = computeOverall(entry.state.steps, weights, 1, 1);
          entry.state.updatedAtMs = Date.now();
        };

        const { scenes: lockedScenes, sceneWavPaths } = await synthesizeAndLockScenesServer({
          scenes: payload.scenes,
          provider: payload.ttsProvider,
          voiceName: payload.voiceName,
          stylePrompt: payload.stylePrompt,
          speakingRate: payload.speakingRate,
          workDir,
          deps,
          onSceneProgress: (done, tot) => {
            setStep('verify_audio', {
              status: done >= tot ? 'completed' : 'active',
              percent: Math.round((done / Math.max(1, tot)) * 100),
              detail: `Synthesized English scene ${done}/${tot}`,
            });
          },
        });

        entry.state.syncedScenes = lockedScenes;
        setStep('verify_audio', {
          status: 'completed',
          percent: 100,
          detail: `Locked ${lockedScenes.length} audio clips`,
        });
        setStep('compile_video', {
          status: 'active',
          percent: 6,
          detail: 'Rendering background MP4 frames & synced audio...',
        });

        const slug =
          payload.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 48) || 'autotube_video';
        const filename = `${slug}.mp4`;

        const compiled = await compileVideoOnServerFfmpeg({
          title: payload.title,
          scenes: lockedScenes,
          sceneWavPaths,
          aspectRatio: payload.aspectRatio,
          captionStyle: payload.captionStyle,
          captionFontScale: payload.captionFontScale,
          ambientBedEnabled: payload.ambientBedEnabled,
          exportQuality: payload.exportQuality,
          subscribeOutro: payload.subscribeOutro,
          workDir,
          outputFilename: filename,
          onProgress: (pct, label) => {
            setStep('compile_video', {
              status: pct >= 100 ? 'completed' : 'active',
              percent: pct,
              detail: label,
            });
          },
        });

        const artifactMeta: ServerVideoArtifactMeta = {
          index: 0,
          title: payload.title,
          description: payload.description,
          tags: payload.tags,
          filename,
          mimeType: 'video/mp4',
          sizeBytes: compiled.sizeBytes,
          durationSeconds: compiled.durationSeconds,
          resolution: compiled.resolution,
          createdAt: new Date().toLocaleTimeString(),
          filePath: compiled.filePath,
        };
        entry.artifactFiles.set(0, artifactMeta);
        entry.state.artifacts = [toPublicArtifact(artifactMeta)];
        entry.state.status = 'completed';
        entry.state.overallPercent = 100;
        entry.state.subtitle = `Exported "${filename}" (${(compiled.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`;
        entry.state.steps = entry.state.steps.map((s) => ({ ...s, status: 'completed', percent: 100 }));
        entry.state.updatedAtMs = Date.now();
      } catch (err) {
        const entry = serverJobs.get(jobId);
        if (entry) {
          const msg = err instanceof Error ? err.message : 'Server video export failed';
          entry.state.status = 'failed';
          entry.state.errorMessage = msg;
          entry.state.subtitle = msg;
          entry.state.steps = entry.state.steps.map((s) =>
            s.status === 'active' ? { ...s, status: 'failed', detail: msg.slice(0, 80) } : s,
          );
          entry.state.updatedAtMs = Date.now();
        }
      }
    })();

    return { jobId };
  }

  function startWorkflowJob(payload: WorkflowJobRequestPayload): { jobId: string } {
    pruneOldJobs();
    const jobId = `job_wf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const workDir = path.join(JOBS_ROOT_DIR, jobId);
    ensureDir(workDir);

    const { rule, settings, ytAccessToken } = payload;
    const weights = [16, 20, 10, 20, 24, 10];
    const STAGE_RANK: Record<WorkflowCheckpointStage, number> = {
      init: 0,
      facts: 1,
      script: 2,
      description: 3,
      tts: 4,
      compile: 5,
      upload: 6,
    };

    const existingCp = payload.resume ? payload.checkpoint : undefined;
    const isResuming = Boolean(payload.resume && existingCp && existingCp.workItems.length > 0);
    const willUpload = Boolean(rule.autoUploadToYouTube && ytAccessToken);
    const useSearchResearch = rule.useSearchResearch !== false;
    const aiGenDescription = rule.aiGeneratedDescription !== false;

    const makeSteps = (
      doResearch: boolean,
      doDesc: boolean,
      doUpload: boolean,
      completedUpTo: WorkflowCheckpointStage = 'init',
    ): AutomationStepProgress[] => {
      const rank = STAGE_RANK[completedUpTo];
      return [
        {
          id: 'facts',
          label: 'Fact Research',
          detail:
            rank >= STAGE_RANK.facts
              ? 'Restored from checkpoint'
              : doResearch
                ? 'Queued...'
                : 'Trend context ready',
          status: rank >= STAGE_RANK.facts ? 'completed' : 'pending',
          percent: rank >= STAGE_RANK.facts ? 100 : 0,
        },
        {
          id: 'script',
          label: 'Script & Visuals',
          detail: rank >= STAGE_RANK.script ? 'Restored from checkpoint' : 'Waiting...',
          status: rank >= STAGE_RANK.script ? 'completed' : 'pending',
          percent: rank >= STAGE_RANK.script ? 100 : 0,
        },
        {
          id: 'description',
          label: 'AI Description & Tags',
          detail: !doDesc
            ? 'Skipped'
            : rank >= STAGE_RANK.description
              ? 'Restored from checkpoint'
              : 'Waiting...',
          status: !doDesc
            ? 'skipped'
            : rank >= STAGE_RANK.description
              ? 'completed'
              : 'pending',
          percent: !doDesc || rank >= STAGE_RANK.description ? 100 : 0,
        },
        {
          id: 'tts',
          label: 'English Neural TTS',
          detail: rank >= STAGE_RANK.tts ? 'Restored from checkpoint' : 'Waiting...',
          status: rank >= STAGE_RANK.tts ? 'completed' : 'pending',
          percent: rank >= STAGE_RANK.tts ? 100 : 0,
        },
        {
          id: 'compile',
          label: 'Background MP4 + Audio',
          detail: rank >= STAGE_RANK.compile ? 'Restored from checkpoint' : 'Waiting...',
          status: rank >= STAGE_RANK.compile ? 'completed' : 'pending',
          percent: rank >= STAGE_RANK.compile ? 100 : 0,
        },
        {
          id: 'upload',
          label: 'YouTube Upload',
          detail: !doUpload
            ? 'Local export only'
            : rank >= STAGE_RANK.upload
              ? 'Uploaded'
              : 'Waiting...',
          status: !doUpload
            ? 'skipped'
            : rank >= STAGE_RANK.upload
              ? 'completed'
              : 'pending',
          percent: !doUpload || rank >= STAGE_RANK.upload ? 100 : 0,
        },
      ];
    };

    const initialState: ServerJobState = {
      jobId,
      kind: 'workflow',
      ruleId: rule.id,
      ruleName: rule.name,
      status: 'running',
      overallPercent: isResuming
        ? Math.round(((existingCp?.currentVideoIndex ?? 0) / Math.max(1, existingCp?.totalCount ?? 1)) * 100)
        : 2,
      currentItemIndex: (existingCp?.currentVideoIndex ?? 0) + 1,
      totalItems: existingCp?.totalCount ?? Math.max(1, rule.videosPerRun),
      title: `Workflow: ${rule.name}`,
      subtitle: isResuming
        ? `Resuming in background from Video ${(existingCp?.currentVideoIndex ?? 0) + 1}/${existingCp?.totalCount ?? rule.videosPerRun}...`
        : 'Running automated batch uninterrupted in background...',
      steps: makeSteps(useSearchResearch, aiGenDescription, willUpload),
      canResume: false,
      checkpoint: existingCp,
      artifacts: [],
      uploadedVideoIds: [...(existingCp?.uploadedVideoIds || [])],
      logMessages: [
        isResuming
          ? `Resuming workflow "${rule.name}" at Video ${(existingCp?.currentVideoIndex ?? 0) + 1}...`
          : `Started background workflow "${rule.name}"`,
      ],
      updatedAtMs: Date.now(),
    };

    const artifactFiles = new Map<number, ServerVideoArtifactMeta>();
    serverJobs.set(jobId, { state: initialState, artifactFiles, workDir, createdAtMs: Date.now() });

    void (async () => {
      const entry = serverJobs.get(jobId)!;
      let activeStageLabel = 'Topic Discovery';
      let currentCheckpoint: WorkflowCheckpoint | null = existingCp ? { ...existingCp } : null;

      try {
        const topicMode = rule.topicMode || 'mixed';
        const customQueue = (rule.customTopics || []).map((t) => t.trim()).filter(Boolean);
        const ruleDuration = rule.targetDurationSeconds || 30;
        const ruleSceneCount =
          ruleDuration <= 20 ? 3 : ruleDuration <= 45 ? 4 : ruleDuration <= 70 ? 6 : 8;
        const perSceneSeconds = Math.max(3, Number((ruleDuration / ruleSceneCount).toFixed(1)));
        const ruleAspectRatio = rule.aspectRatio || settings.aspectRatio;
        const ruleCaptionStyle = rule.captionStyle || settings.captionStyle;
        const preferredMotif =
          rule.preferredMotif && rule.preferredMotif !== 'auto' ? rule.preferredMotif : undefined;

        let workItems: WorkflowBatchWorkItem[] = [];
        let startVideoIdx = 0;
        const uploadedIds: string[] = [...(existingCp?.uploadedVideoIds || [])];

        if (isResuming && existingCp) {
          workItems = existingCp.workItems;
          startVideoIdx = Math.max(0, Math.min(existingCp.totalCount - 1, existingCp.currentVideoIndex));
        } else {
          if (topicMode === 'custom' || topicMode === 'mixed') {
            for (const ct of customQueue) {
              workItems.push({ kind: 'custom', title: ct });
            }
          }
          if (topicMode === 'custom' && workItems.length === 0) {
            throw new Error(
              'This workflow rule is set to Custom Topics Only, but no custom topics are queued.',
            );
          }
          if (topicMode === 'trending' || (topicMode === 'mixed' && workItems.length < rule.videosPerRun)) {
            const trends = await deps.discoverWorkflowTrends({
              niche: rule.niche,
              geo: rule.geo,
              ytToken: ytAccessToken,
              minCount: rule.videosPerRun,
            });
            for (const tr of trends) {
              workItems.push({
                kind: 'trend',
                title: tr.title,
                headline: tr.headline,
                sourceUrl: tr.sourceUrl,
              });
            }
          }
          if (workItems.length === 0) {
            throw new Error('No custom or live trend topics available to generate workflow batch.');
          }
        }

        const count = Math.min(rule.videosPerRun, workItems.length);
        entry.state.totalItems = count;

        const saveCp = (patch: Partial<WorkflowCheckpoint>) => {
          currentCheckpoint = {
            ruleId: rule.id,
            ruleName: rule.name,
            workItems: workItems.slice(0, count),
            totalCount: count,
            currentVideoIndex: currentCheckpoint?.currentVideoIndex ?? 0,
            completedStage: currentCheckpoint?.completedStage ?? 'init',
            uploadedVideoIds: [...uploadedIds],
            completedVideosCount: currentCheckpoint?.completedVideosCount ?? 0,
            cachedFacts: currentCheckpoint?.cachedFacts,
            cachedScript: currentCheckpoint?.cachedScript,
            cachedDescription: currentCheckpoint?.cachedDescription,
            ...patch,
            updatedAt: new Date().toLocaleTimeString(),
          };
          entry.state.checkpoint = currentCheckpoint;
          entry.state.updatedAtMs = Date.now();
        };

        if (!isResuming) {
          saveCp({ currentVideoIndex: 0, completedStage: 'init', completedVideosCount: 0 });
        }

        const updateStep = (
          vNum: number,
          stepId: string,
          patch: Partial<AutomationStepProgress>,
          subtitleOverride?: string,
        ) => {
          entry.state.currentItemIndex = vNum;
          entry.state.totalItems = count;
          if (subtitleOverride) entry.state.subtitle = subtitleOverride;
          entry.state.steps = entry.state.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
          entry.state.overallPercent = computeOverall(entry.state.steps, weights, vNum, count);
          entry.state.updatedAtMs = Date.now();
        };

        for (let i = startVideoIdx; i < count; i++) {
          const item = workItems[i];
          const vNum = i + 1;
          const doFacts = item.kind === 'custom' || useSearchResearch;
          const resumingThis = isResuming && i === startVideoIdx && Boolean(existingCp);
          const resumeRank = resumingThis ? STAGE_RANK[existingCp!.completedStage] : 0;

          entry.state.currentItemIndex = vNum;
          entry.state.subtitle = `Video ${vNum} of ${count}: "${item.title}"`;
          entry.state.steps = makeSteps(
            doFacts,
            aiGenDescription,
            willUpload,
            resumingThis ? existingCp!.completedStage : 'init',
          );

          // 1. Facts
          activeStageLabel = `Video ${vNum}/${count} · Fact Research`;
          let precomputedResearch: {
            contextLines: string[];
            sources: Array<{ title: string; uri: string }>;
          } = { contextLines: [], sources: [] };

          if (resumingThis && resumeRank >= STAGE_RANK.facts && existingCp?.cachedFacts) {
            precomputedResearch = existingCp.cachedFacts;
          } else {
            if (doFacts) {
              updateStep(vNum, 'facts', {
                status: 'active',
                percent: 25,
                detail: `Searching verified facts for "${item.title}"...`,
              });
              entry.state.logMessages.push(`[Video ${vNum}/${count}] Researching "${item.title}"...`);
              try {
                precomputedResearch = await deps.fetchWebFactsForTopic(item.title);
              } catch {
                // Graceful fallback
              }
              updateStep(vNum, 'facts', {
                status: 'completed',
                percent: 100,
                detail: `Found ${precomputedResearch.contextLines.length} facts · ${precomputedResearch.sources.length} sources`,
              });
            } else {
              updateStep(vNum, 'facts', {
                status: 'completed',
                percent: 100,
                detail: 'Using Shorts & Reels trend context',
              });
            }
            saveCp({
              currentVideoIndex: i,
              completedStage: 'facts',
              cachedFacts: precomputedResearch,
            });
          }

          // 2. Script
          activeStageLabel = `Video ${vNum}/${count} · Script & Visuals`;
          let scriptTitle = item.title;
          let scriptDescription = item.title;
          let scriptTags: string[] = [rule.niche || 'explainer'];
          let rawScenes: VideoScene[] = [];
          let groundedSources = precomputedResearch.sources;

          if (resumingThis && resumeRank >= STAGE_RANK.script && existingCp?.cachedScript) {
            scriptTitle = existingCp.cachedScript.title;
            scriptDescription = existingCp.cachedScript.description;
            scriptTags = existingCp.cachedScript.tags;
            rawScenes = existingCp.cachedScript.scenes;
          } else {
            updateStep(vNum, 'script', {
              status: 'active',
              percent: 25,
              detail: `Writing ${ruleSceneCount} scenes for "${item.title}"...`,
            });
            entry.state.logMessages.push(`[Video ${vNum}/${count}] Writing script for "${item.title}"...`);
            try {
              const gen = await deps.generateScriptForTopic({
                kind: doFacts ? 'custom' : 'trend',
                topic: item.title,
                niche: rule.niche,
                headline: item.headline,
                sourceUrl: item.sourceUrl,
                customNotes: rule.customNotes,
                aspectRatio: ruleAspectRatio,
                sceneCount: ruleSceneCount,
                targetDurationSeconds: ruleDuration,
                preferredMotif: rule.preferredMotif || 'auto',
                useSearchResearch,
                precomputedResearch,
              });
              scriptTitle = gen.title || item.title;
              scriptDescription = gen.description || item.title;
              scriptTags = gen.tags.length > 0 ? gen.tags : [rule.niche || 'shorts'];
              if (gen.sources.length > 0) groundedSources = gen.sources;
              rawScenes = gen.scenes.map((s, idx) => ({
                id: `wf_sc_${Date.now()}_${i}_${idx}`,
                sceneNumber: s.sceneNumber || idx + 1,
                narration: s.narration,
                captionText: s.captionText,
                visualPrompt: s.visualPrompt,
                motif: preferredMotif || s.motif || matchBestMotifForText(`${item.title} ${s.visualPrompt}`),
                durationSeconds: perSceneSeconds,
              }));
            } catch {
              const fallbackMotif = preferredMotif || matchBestMotifForText(item.title);
              rawScenes = Array.from({ length: ruleSceneCount }, (_, idx) => {
                const fact = precomputedResearch.contextLines[idx];
                const narration = fact
                  ? fact.slice(0, 180)
                  : `Let us explore ${item.title} and how it shapes ${rule.niche || 'modern science'} today.`;
                return {
                  id: `wf_fb_${Date.now()}_${i}_${idx}`,
                  sceneNumber: idx + 1,
                  narration,
                  captionText: item.title.slice(0, 36),
                  visualPrompt: `Detailed ${fallbackMotif} visuals illustrating ${item.title}`,
                  motif: fallbackMotif,
                  durationSeconds: perSceneSeconds,
                };
              });
            }

            updateStep(vNum, 'script', {
              status: 'completed',
              percent: 100,
              detail: `Created ${rawScenes.length} scenes`,
            });
            saveCp({
              currentVideoIndex: i,
              completedStage: 'script',
              cachedFacts: { contextLines: precomputedResearch.contextLines, sources: groundedSources },
              cachedScript: {
                title: scriptTitle,
                description: scriptDescription,
                tags: scriptTags,
                scenes: rawScenes,
              },
            });
          }

          // 3. Description
          activeStageLabel = `Video ${vNum}/${count} · AI Description`;
          let finalDescription = scriptDescription;
          let finalTags = scriptTags;

          if (resumingThis && resumeRank >= STAGE_RANK.description && existingCp?.cachedDescription) {
            finalDescription = existingCp.cachedDescription.description;
            finalTags = existingCp.cachedDescription.tags;
          } else {
            if (aiGenDescription && item.kind === 'trend' && !useSearchResearch) {
              updateStep(vNum, 'description', {
                status: 'active',
                percent: 30,
                detail: 'Generating SEO description & tags...',
              });
              try {
                const descOut = await deps.generateDescriptionForProject({
                  title: scriptTitle,
                  niche: rule.niche,
                  scenes: rawScenes.map((s) => ({ narration: s.narration })),
                });
                if (descOut.description) finalDescription = descOut.description;
                if (descOut.tags.length > 0) finalTags = descOut.tags;
              } catch {
                // Keep primary description
              }
              updateStep(vNum, 'description', {
                status: 'completed',
                percent: 100,
                detail: 'AI description & tags ready',
              });
            } else if (!aiGenDescription) {
              finalDescription = rawScenes.map((s) => s.narration).join(' ');
            } else {
              updateStep(vNum, 'description', {
                status: 'completed',
                percent: 100,
                detail: 'Included in researched script',
              });
            }

            if (groundedSources.length > 0) {
              finalDescription += `\n\nSources:\n${groundedSources.map((s) => `- ${s.title}: ${s.uri}`).join('\n')}`;
            } else if (item.sourceUrl) {
              finalDescription += `\n\nSource: ${item.sourceUrl}`;
            }

            saveCp({
              currentVideoIndex: i,
              completedStage: 'description',
              cachedDescription: { description: finalDescription, tags: finalTags },
            });
          }

          // 4. English Neural TTS (Runs directly on Node server!)
          activeStageLabel = `Video ${vNum}/${count} · English Neural TTS`;
          updateStep(vNum, 'tts', {
            status: 'active',
            percent: 10,
            detail: `Synthesizing ${rawScenes.length} English scenes...`,
          });
          entry.state.logMessages.push(`[Video ${vNum}/${count}] Synthesizing English speech...`);

          const videoDir = path.join(workDir, `v_${i}`);
          ensureDir(videoDir);
          const ttsProvider = settings.ttsProvider === 'webspeech' ? 'gemini' : settings.ttsProvider;
          const voiceName = settings.ttsProvider === 'webspeech' ? 'Kore' : settings.voiceName;

          const { scenes: syncedScenes, sceneWavPaths } = await synthesizeAndLockScenesServer({
            scenes: rawScenes,
            provider: ttsProvider,
            voiceName,
            stylePrompt: settings.stylePrompt,
            speakingRate: settings.speakingRate,
            workDir: videoDir,
            deps,
            onSceneProgress: (done, tot) => {
              updateStep(vNum, 'tts', {
                status: done >= tot ? 'completed' : 'active',
                percent: Math.round((done / Math.max(1, tot)) * 100),
                detail: `Synthesized scene audio ${done}/${tot}`,
              });
            },
          });

          saveCp({
            currentVideoIndex: i,
            completedStage: 'tts',
            cachedScript: {
              title: scriptTitle,
              description: scriptDescription,
              tags: scriptTags,
              scenes: syncedScenes,
            },
          });

          // 5. Server FFmpeg MP4 Export
          activeStageLabel = `Video ${vNum}/${count} · Background MP4 Export`;
          updateStep(vNum, 'compile', {
            status: 'active',
            percent: 8,
            detail: `Encoding ${ruleAspectRatio} MP4 & synced audio...`,
          });
          entry.state.logMessages.push(`[Video ${vNum}/${count}] Exporting synchronized MP4...`);

          const slug =
            scriptTitle
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_|_$/g, '')
              .slice(0, 44) || `video_${vNum}`;
          const filename = `${slug}.mp4`;

          const compiled = await compileVideoOnServerFfmpeg({
            title: scriptTitle,
            scenes: syncedScenes,
            sceneWavPaths,
            aspectRatio: ruleAspectRatio,
            captionStyle: ruleCaptionStyle,
            captionFontScale: settings.captionFontScale,
            ambientBedEnabled: settings.ambientBedEnabled,
            exportQuality: settings.exportQuality,
            subscribeOutro: settings.subscribeOutro,
            workDir: videoDir,
            outputFilename: filename,
            onProgress: (pct, label) => {
              updateStep(vNum, 'compile', {
                status: pct >= 100 ? 'completed' : 'active',
                percent: pct,
                detail: label,
              });
            },
          });

          // Save compiled MP4 artifact immediately so it is never lost if YouTube upload fails
          const artifactMeta: ServerVideoArtifactMeta = {
            index: i,
            title: scriptTitle,
            description: finalDescription,
            tags: finalTags,
            filename,
            mimeType: 'video/mp4',
            sizeBytes: compiled.sizeBytes,
            durationSeconds: compiled.durationSeconds,
            resolution: compiled.resolution,
            createdAt: new Date().toLocaleTimeString(),
            filePath: compiled.filePath,
          };
          entry.artifactFiles.set(i, artifactMeta);
          entry.state.artifacts.push(toPublicArtifact(artifactMeta));

          saveCp({ currentVideoIndex: i, completedStage: 'compile' });

          // 6. Optional Direct YouTube Upload from Server
          activeStageLabel = `Video ${vNum}/${count} · YouTube Upload`;
          if (willUpload && ytAccessToken) {
            updateStep(vNum, 'upload', {
              status: 'active',
              percent: 25,
              detail: `Uploading (${rule.privacyStatus}) to YouTube...`,
            });
            entry.state.logMessages.push(`[Video ${vNum}/${count}] Uploading to YouTube...`);
            const ytResult = await uploadVideoFileToYouTubeServer({
              filePath: compiled.filePath,
              sizeBytes: compiled.sizeBytes,
              title: scriptTitle,
              description: finalDescription,
              tags: finalTags,
              privacyStatus: rule.privacyStatus,
              accessToken: ytAccessToken,
            });
            artifactMeta.youtubeResult = ytResult;
            entry.artifactFiles.set(i, artifactMeta);
            entry.state.artifacts = entry.state.artifacts.map((a) =>
              a.index === i ? toPublicArtifact(artifactMeta) : a,
            );
            uploadedIds.push(ytResult.videoId);
            entry.state.uploadedVideoIds = [...uploadedIds];
            updateStep(vNum, 'upload', {
              status: 'completed',
              percent: 100,
              detail: `Uploaded ID ${ytResult.videoId}`,
            });
          }

          if (i + 1 < count) {
            saveCp({
              currentVideoIndex: i + 1,
              completedStage: 'init',
              completedVideosCount: i + 1,
              cachedFacts: undefined,
              cachedScript: undefined,
              cachedDescription: undefined,
            });
          }
        }

        entry.state.checkpoint = undefined;
        entry.state.canResume = false;
        entry.state.status = 'completed';
        entry.state.overallPercent = 100;
        entry.state.subtitle = `Completed all ${count} video(s) in "${rule.name}".`;
        entry.state.steps = entry.state.steps.map((s) =>
          s.status === 'skipped' ? s : { ...s, status: 'completed', percent: 100 },
        );
        entry.state.logMessages.push(
          `Completed ${count} video(s).${
            uploadedIds.length > 0 ? ` Uploaded to YouTube: ${uploadedIds.join(', ')}` : ' Ready in Exports.'
          }`,
        );
        entry.state.updatedAtMs = Date.now();
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : 'Workflow execution failed';
        const fullErr = `${activeStageLabel}: ${rawErr}`;
        if (currentCheckpoint) {
          currentCheckpoint.failedStageLabel = activeStageLabel;
          currentCheckpoint.errorMessage = rawErr;
          currentCheckpoint.updatedAt = new Date().toLocaleTimeString();
        }
        entry.state.checkpoint = currentCheckpoint || undefined;
        entry.state.canResume = Boolean(currentCheckpoint && currentCheckpoint.workItems.length > 0);
        entry.state.failedStageLabel = activeStageLabel;
        entry.state.errorMessage = rawErr;
        entry.state.status = 'failed';
        entry.state.subtitle = fullErr;
        entry.state.steps = entry.state.steps.map((s) =>
          s.status === 'active' ? { ...s, status: 'failed', detail: rawErr.slice(0, 80) } : s,
        );
        entry.state.logMessages.push(fullErr);
        entry.state.updatedAtMs = Date.now();
      }
    })();

    return { jobId };
  }

  function getJob(jobId: string): ServerJobState | null {
    const entry = serverJobs.get(jobId);
    return entry ? entry.state : null;
  }

  function getArtifactFile(
    jobId: string,
    index: number,
  ): { filePath: string; filename: string; mimeType: string; sizeBytes: number } | null {
    const entry = serverJobs.get(jobId);
    const meta = entry?.artifactFiles.get(index);
    if (!meta || !fs.existsSync(meta.filePath)) return null;
    return {
      filePath: meta.filePath,
      filename: meta.filename,
      mimeType: meta.mimeType,
      sizeBytes: meta.sizeBytes,
    };
  }

  return {
    startCompileJob,
    startWorkflowJob,
    getJob,
    getArtifactFile,
  };
}
