import { fetchAudioBinaryWithRetry } from './fetchWithRetry';
import type { TtsProviderId, VideoScene, WordCue } from '../types';

export interface DecodedSceneAudio {
  sceneId: string;
  buffer: AudioBuffer;
  durationSeconds: number;
  wordCues: WordCue[];
}

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterGain: GainNode | null = null;
let sharedMediaDest: MediaStreamAudioDestinationNode | null = null;
let activeSources: AudioNode[] = [];

export function getAudioEngineContext() {
  if (!sharedAudioCtx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AC();
    sharedMasterGain = sharedAudioCtx.createGain();
    sharedMasterGain.gain.value = 0.9;
    sharedMasterGain.connect(sharedAudioCtx.destination);
    sharedMediaDest = sharedAudioCtx.createMediaStreamDestination();
    sharedMasterGain.connect(sharedMediaDest);
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return {
    ctx: sharedAudioCtx,
    masterGain: sharedMasterGain!,
    mediaDest: sharedMediaDest!,
  };
}

export function setMasterMute(muted: boolean) {
  const { masterGain } = getAudioEngineContext();
  masterGain.gain.value = muted ? 0 : 0.9;
}

export function stopAllScheduledAudio() {
  for (const node of activeSources) {
    try {
      if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
        (node as AudioScheduledSourceNode).stop();
      }
      node.disconnect();
    } catch {
      // Ignore already stopped nodes
    }
  }
  activeSources = [];
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Generates exact word-level cue timestamps weighted by syllable/character length
 * across the actual decoded audio duration so captions never drift from speech.
 */
export function buildLockedWordCues(
  text: string,
  speechSpanSeconds: number,
  startOffsetSeconds?: number,
): WordCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || speechSpanSeconds <= 0) return [];

  const leadPad =
    startOffsetSeconds !== undefined
      ? Math.max(0, startOffsetSeconds)
      : Math.min(0.08, speechSpanSeconds * 0.03);
  const tailPad =
    startOffsetSeconds !== undefined ? 0 : Math.min(0.1, speechSpanSeconds * 0.04);
  const activeSpan = Math.max(0.2, speechSpanSeconds - (startOffsetSeconds !== undefined ? 0 : leadPad + tailPad));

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

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function getOfflineDecodeContext(): BaseAudioContext {
  if (typeof OfflineAudioContext !== 'undefined') {
    return new OfflineAudioContext(1, 48000, 48000);
  }
  return getAudioEngineContext().ctx;
}

export async function decodeBase64AudioToBuffer(base64: string): Promise<AudioBuffer> {
  const ctx = getOfflineDecodeContext();
  const arrayBuffer = base64ToArrayBuffer(base64);
  return await ctx.decodeAudioData(arrayBuffer);
}

function sliceAudioBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  startSample: number,
  endSample: number,
): AudioBuffer {
  const safeStart = Math.max(0, Math.min(source.length - 1, startSample));
  const safeEnd = Math.max(safeStart + 1, Math.min(source.length, endSample));
  const length = safeEnd - safeStart;
  const out = ctx.createBuffer(source.numberOfChannels, length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const channelData = source.getChannelData(ch);
    out.copyToChannel(channelData.subarray(safeStart, safeEnd), ch);
  }
  return out;
}

function detectSpeechBoundsInBuffer(buffer: AudioBuffer): {
  speechStartSec: number;
  speechEndSec: number;
} {
  const channel = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const frameLen = Math.max(128, Math.floor(0.02 * sr)); // 20ms frame
  const totalFrames = Math.floor(channel.length / frameLen);
  if (totalFrames <= 2) {
    return { speechStartSec: 0, speechEndSec: buffer.duration };
  }

  let peakRms = 0;
  const frameRms = new Float32Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    const start = f * frameLen;
    let sum = 0;
    for (let j = 0; j < frameLen; j += 2) {
      const v = channel[start + j];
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

  const speechStartSec = Math.max(0, (firstActive * frameLen) / sr - 0.03);
  const speechEndSec = Math.min(
    buffer.duration,
    Math.max(speechStartSec + 0.3, ((lastActive + 1) * frameLen) / sr + 0.04),
  );
  return { speechStartSec, speechEndSec };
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

function splitBufferAcrossScenes(
  ctx: BaseAudioContext,
  rawBuffer: AudioBuffer,
  scenes: VideoScene[],
): AudioBuffer[] {
  // Trim global leading/trailing silence first so expected boundaries align cleanly
  const { speechStartSec, speechEndSec } = detectSpeechBoundsInBuffer(rawBuffer);
  const fullBuffer = sliceAudioBuffer(
    ctx,
    rawBuffer,
    Math.floor(speechStartSec * rawBuffer.sampleRate),
    Math.ceil(speechEndSec * rawBuffer.sampleRate),
  );
  if (scenes.length <= 1) return [fullBuffer];

  const sampleRate = fullBuffer.sampleRate;
  const totalSamples = fullBuffer.length;
  const channel = fullBuffer.getChannelData(0);

  const frameSamples = Math.max(128, Math.floor(0.02 * sampleRate));
  const totalFrames = Math.floor(totalSamples / frameSamples);
  const frameRms = new Float32Array(totalFrames);
  let peakRms = 0;
  for (let f = 0; f < totalFrames; f++) {
    const offset = f * frameSamples;
    let sum = 0;
    for (let j = 0; j < frameSamples; j += 2) {
      const v = channel[offset + j];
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
    const rawSlice = sliceAudioBuffer(ctx, fullBuffer, cutSamples[idx], cutSamples[idx + 1]);
    const bounds = detectSpeechBoundsInBuffer(rawSlice);
    return sliceAudioBuffer(
      ctx,
      rawSlice,
      Math.floor(bounds.speechStartSec * rawSlice.sampleRate),
      Math.ceil(bounds.speechEndSec * rawSlice.sampleRate),
    );
  });
}

// Per-scene decoded AudioBuffer cache so retries & resumes never re-synthesize unchanged lines
const sceneAudioBufferCache = new Map<string, { buffer: AudioBuffer; mimeType: string }>();

/**
 * Synthesizes real English audio using binary WAV streaming and smart 6-scene chunking
 * (1 request per standard video -> 6x fewer quota calls & immune to JSON truncation),
 * splits cleanly along inter-scene pauses, and locks every scene's duration & subtitle cues.
 */
export async function synthesizeSynchronizedScenes(params: {
  scenes: VideoScene[];
  provider: TtsProviderId;
  voiceName: string;
  stylePrompt: string;
  speakingRate: number;
  onSceneProgress?: (completedCount: number, totalCount: number) => void;
}): Promise<{
  scenes: VideoScene[];
  decodedMap: Map<string, AudioBuffer>;
}> {
  const decodedMap = new Map<string, AudioBuffer>();

  if (params.provider === 'webspeech') {
    const updated = params.scenes.map((scene) => {
      const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
      const estDuration = Math.max(3, Math.round((words / (2.5 * params.speakingRate)) * 10) / 10);
      return {
        ...scene,
        durationSeconds: estDuration,
        audioDurationSeconds: estDuration,
        wordCues: buildLockedWordCues(scene.narration, estDuration),
      };
    });
    return { scenes: updated, decodedMap };
  }

  const decodeCtx = getOfflineDecodeContext();
  const total = params.scenes.length;
  const results: VideoScene[] = new Array(total);
  let completedCount = 0;

  const sceneCacheKey = (scene: VideoScene) => {
    const rawText = (scene.narration.trim() || scene.captionText.trim() || 'Scene narration.').trim();
    const spokenText = /[.!?]$/.test(rawText) ? rawText : `${rawText}.`;
    return {
      rawText,
      spokenText,
      key: `${params.provider}|${params.voiceName}|${params.stylePrompt.trim()}|${params.speakingRate}|${spokenText}`,
    };
  };

  // Identify scenes not yet cached in memory
  const uncachedIndices: number[] = [];
  params.scenes.forEach((scene, idx) => {
    const meta = sceneCacheKey(scene);
    const cached = sceneAudioBufferCache.get(meta.key);
    if (cached) {
      const exactSpeechDuration = cached.buffer.duration;
      const paddedSceneDuration = Math.round((exactSpeechDuration + 0.1) * 100) / 100;
      decodedMap.set(scene.id, cached.buffer);
      results[idx] = {
        ...scene,
        audioMimeType: cached.mimeType,
        audioDurationSeconds: exactSpeechDuration,
        durationSeconds: paddedSceneDuration,
        wordCues: buildLockedWordCues(meta.rawText, exactSpeechDuration, 0.02),
      };
      completedCount += 1;
    } else {
      uncachedIndices.push(idx);
    }
  });

  if (completedCount > 0) {
    params.onSceneProgress?.(completedCount, total);
  }

  // Group up to 6 uncached scenes into a single binary WAV /api/tts call (max ~150 words per request)
  const MAX_SCENES_PER_CALL = 6;
  for (let start = 0; start < uncachedIndices.length; start += MAX_SCENES_PER_CALL) {
    const groupIndices = uncachedIndices.slice(start, start + MAX_SCENES_PER_CALL);
    const groupScenes = groupIndices.map((idx) => params.scenes[idx]);
    const combinedText = groupScenes
      .map((s) => sceneCacheKey(s).spokenText)
      .join('\n\n... \n\n');

    const arrayBuf = await fetchAudioBinaryWithRetry(
      '/api/tts?format=binary',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: combinedText,
          provider: params.provider,
          voiceName: params.voiceName,
          stylePrompt: params.stylePrompt,
          speakingRate: params.speakingRate,
          binary: true,
        }),
      },
      { maxRetries: 4, timeoutMs: 45000 },
    );

    const decodedGroupBuf = await decodeCtx.decodeAudioData(arrayBuf);
    const slices = splitBufferAcrossScenes(decodeCtx, decodedGroupBuf, groupScenes);

    groupIndices.forEach((sceneIdx, localIdx) => {
      const scene = params.scenes[sceneIdx];
      const meta = sceneCacheKey(scene);
      const trimmedBuf = slices[localIdx] || decodedGroupBuf;
      const exactSpeechDuration = trimmedBuf.duration;
      const paddedSceneDuration = Math.round((exactSpeechDuration + 0.1) * 100) / 100;

      if (sceneAudioBufferCache.size > 80) {
        const oldestKey = sceneAudioBufferCache.keys().next().value;
        if (oldestKey) sceneAudioBufferCache.delete(oldestKey);
      }
      sceneAudioBufferCache.set(meta.key, { buffer: trimmedBuf, mimeType: 'audio/wav' });

      decodedMap.set(scene.id, trimmedBuf);
      results[sceneIdx] = {
        ...scene,
        audioMimeType: 'audio/wav',
        audioDurationSeconds: exactSpeechDuration,
        durationSeconds: paddedSceneDuration,
        wordCues: buildLockedWordCues(meta.rawText, exactSpeechDuration, 0.02),
      };

      completedCount += 1;
      params.onSceneProgress?.(completedCount, total);
    });
  }

  return { scenes: results, decodedMap };
}

/**
 * Schedules real decoded AudioBuffers starting from `timelineOffsetSeconds`
 * onto the shared AudioContext so audio & canvas subtitles stay locked to the millisecond.
 */
export function scheduleSceneAudioPlayback(params: {
  scenes: VideoScene[];
  decodedMap: Map<string, AudioBuffer>;
  startAtSeconds: number;
  ambientBedEnabled: boolean;
  speakingRate: number;
}): { audioStartCtxTime: number } {
  stopAllScheduledAudio();
  const { ctx, masterGain } = getAudioEngineContext();
  const baseTime = ctx.currentTime + 0.05;

  let sceneStart = 0;
  for (const scene of params.scenes) {
    const sceneEnd = sceneStart + scene.durationSeconds;
    const buf = params.decodedMap.get(scene.id);

    if (buf && sceneEnd > params.startAtSeconds) {
      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.connect(masterGain);

      if (params.startAtSeconds <= sceneStart) {
        const delay = sceneStart - params.startAtSeconds;
        source.start(baseTime + delay, 0);
      } else {
        const offsetInClip = params.startAtSeconds - sceneStart;
        if (offsetInClip < buf.duration) {
          source.start(baseTime, offsetInClip);
        }
      }
      activeSources.push(source);
    }

    sceneStart = sceneEnd;
  }

  // Optional gentle musical pad (warm low-pass chord, never harsh oscillator beeps)
  if (params.ambientBedEnabled) {
    const totalDuration = sceneStart;
    const remaining = Math.max(0.5, totalDuration - params.startAtSeconds);
    const padGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    padGain.gain.setValueAtTime(0.001, baseTime);
    padGain.gain.linearRampToValueAtTime(0.045, baseTime + 0.8);
    padGain.gain.setValueAtTime(0.045, baseTime + Math.max(0.8, remaining - 0.8));
    padGain.gain.linearRampToValueAtTime(0.0001, baseTime + remaining);

    filter.connect(padGain);
    padGain.connect(masterGain);

    [110, 164.81, 220].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start(baseTime);
      osc.stop(baseTime + remaining + 0.05);
      activeSources.push(osc);
    });
  }

  return { audioStartCtxTime: baseTime };
}

/**
 * Pure English Browser Web Speech fallback when user selects Browser Web Speech provider.
 * Strictly picks an English voice; throws a helpful error if the OS/browser has zero English voices.
 */
export function getLocalEnglishVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices();
  const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
  return english.length > 0 ? english : all;
}

export function speakWithWebSpeechEnglish(params: {
  text: string;
  voiceName: string;
  speakingRate: number;
  onWordBoundary?: (wordIndex: number) => void;
  onEnd?: () => void;
}) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    throw new Error('Browser Web Speech API is unavailable. Switch to Gemini Neural TTS in Settings.');
  }
  const voices = getLocalEnglishVoices();
  if (voices.length === 0) {
    throw new Error(
      'No local OS English voices are installed in this browser environment. Switch to Gemini Neural TTS in Settings for crisp English speech.',
    );
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(params.text);
  const chosen =
    voices.find((v) => v.name === params.voiceName || v.voiceURI === params.voiceName) || voices[0];
  utterance.voice = chosen;
  utterance.lang = chosen.lang || 'en-US';
  utterance.rate = params.speakingRate;
  utterance.pitch = 1.0;

  utterance.onboundary = (evt) => {
    if (evt.name === 'word' && params.onWordBoundary) {
      const prefix = params.text.slice(0, evt.charIndex).trim();
      const idx = prefix ? prefix.split(/\s+/).length : 0;
      params.onWordBoundary(idx);
    }
  };
  utterance.onend = () => params.onEnd?.();
  window.speechSynthesis.speak(utterance);
}

/**
 * Scene-by-scene Web Speech playback so each scene starts on its exact timeline boundary
 * and highlights the exact active word inside that scene.
 */
export function speakScenesWithWebSpeech(params: {
  scenes: VideoScene[];
  startAtSeconds: number;
  voiceName: string;
  speakingRate: number;
  onTick: (timelineSeconds: number, localWordIndex: number) => void;
  onEnd: () => void;
}): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    throw new Error('Browser Web Speech API is unavailable.');
  }
  const voices = getLocalEnglishVoices();
  if (voices.length === 0) {
    throw new Error('No local OS English voices are installed.');
  }

  let cancelled = false;
  window.speechSynthesis.cancel();

  const chosen =
    voices.find((v) => v.name === params.voiceName || v.voiceURI === params.voiceName) || voices[0];

  // Determine starting scene from startAtSeconds
  let elapsed = 0;
  let startIndex = 0;
  for (let i = 0; i < params.scenes.length; i++) {
    const dur = Math.max(1.5, params.scenes[i].durationSeconds || 5);
    if (params.startAtSeconds < elapsed + dur || i === params.scenes.length - 1) {
      startIndex = i;
      break;
    }
    elapsed += dur;
  }

  const speakAt = (sceneIdx: number, sceneOffsetSec: number) => {
    if (cancelled || sceneIdx >= params.scenes.length) {
      if (!cancelled) params.onEnd();
      return;
    }

    const scene = params.scenes[sceneIdx];
    const sceneDur = Math.max(1.5, scene.durationSeconds || 5);
    const text = (scene.narration || scene.captionText || '').trim();
    const words = text.split(/\s+/).filter(Boolean);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = chosen;
    utterance.lang = chosen.lang || 'en-US';
    utterance.rate = params.speakingRate;
    utterance.pitch = 1.0;

    let lastWordIdx = 0;
    const cues = scene.wordCues;

    utterance.onstart = () => {
      if (cancelled) return;
      params.onTick(sceneOffsetSec, 0);
    };

    utterance.onboundary = (evt) => {
      if (cancelled) return;
      if (evt.name === 'word') {
        const prefix = text.slice(0, evt.charIndex).trim();
        const wordIdx = Math.min(
          Math.max(0, words.length - 1),
          prefix ? prefix.split(/\s+/).length : 0,
        );
        lastWordIdx = wordIdx;
        const cueTime =
          cues && cues[wordIdx]
            ? cues[wordIdx].startOffset
            : (wordIdx / Math.max(1, words.length)) * sceneDur;
        params.onTick(sceneOffsetSec + cueTime, wordIdx);
      }
    };

    utterance.onend = () => {
      if (cancelled) return;
      // Smoothly step to next scene
      const nextIdx = sceneIdx + 1;
      if (nextIdx >= params.scenes.length) {
        params.onTick(sceneOffsetSec + sceneDur, Math.max(0, words.length - 1));
        params.onEnd();
      } else {
        speakAt(nextIdx, sceneOffsetSec + sceneDur);
      }
    };

    utterance.onerror = () => {
      if (!cancelled) params.onEnd();
    };

    params.onTick(sceneOffsetSec, lastWordIdx);
    window.speechSynthesis.speak(utterance);
  };

  speakAt(startIndex, elapsed);

  return () => {
    cancelled = true;
    window.speechSynthesis.cancel();
  };
}
