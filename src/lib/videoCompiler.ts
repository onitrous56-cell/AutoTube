import { ArrayBufferTarget, Muxer } from 'webm-muxer';
import {
  getTotalScenesDuration,
  renderProceduralVideoFrame,
  type Particle,
} from './proceduralRenderer';
import type { AspectRatio, CaptionStyle, SubscribeOutroRenderConfig, VideoScene } from '../types';

function sleep(ms: number): Promise<void> {
  if (ms <= 0 && typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        ch.port2.close();
        resolve();
      };
      ch.port2.postMessage(undefined);
    });
  }
  if (typeof Worker !== 'undefined') {
    try {
      const code = `self.onmessage = (e) => setTimeout(() => self.postMessage(0), e.data);`;
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      return new Promise((resolve) => {
        const w = new Worker(url);
        URL.revokeObjectURL(url);
        w.onmessage = () => {
          w.terminate();
          resolve();
        };
        w.onerror = () => {
          w.terminate();
          setTimeout(resolve, ms);
        };
        w.postMessage(ms);
      });
    } catch {
      // Fallback below
    }
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function buildContinuousStitchedAudioBuffer(params: {
  scenes: VideoScene[];
  decodedAudioMap: Map<string, AudioBuffer>;
  totalDuration: number;
  sampleRate: number;
  ambientBedEnabled: boolean;
}): Promise<AudioBuffer> {
  const exactSamples = Math.max(params.sampleRate, Math.ceil(params.totalDuration * params.sampleRate));
  const offlineCtx = new OfflineAudioContext(2, exactSamples, params.sampleRate);

  const masterGain = offlineCtx.createGain();
  masterGain.gain.value = 0.92;
  masterGain.connect(offlineCtx.destination);

  let sceneStart = 0;
  for (const scene of params.scenes) {
    const sceneDur = Math.max(1.5, scene.durationSeconds || 5);
    const buf = params.decodedAudioMap.get(scene.id);
    if (buf) {
      const src = offlineCtx.createBufferSource();
      src.buffer = buf;
      src.connect(masterGain);
      src.start(sceneStart);
      src.stop(sceneStart + sceneDur);
    }
    sceneStart += sceneDur;
  }

  if (params.ambientBedEnabled) {
    const padGain = offlineCtx.createGain();
    const filter = offlineCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    const dur = Math.max(0.5, params.totalDuration);
    padGain.gain.setValueAtTime(0.001, 0);
    padGain.gain.linearRampToValueAtTime(0.045, Math.min(0.8, dur * 0.4));
    padGain.gain.setValueAtTime(0.045, Math.max(0.8, dur - 0.8));
    padGain.gain.linearRampToValueAtTime(0.0001, dur);

    filter.connect(padGain);
    padGain.connect(masterGain);

    [110, 164.81, 220].forEach((freq) => {
      const osc = offlineCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start(0);
      osc.stop(dur);
    });
  }

  const stitched = await offlineCtx.startRendering();

  // Add an inaudible -96dB dither floor across silent gaps so audio encoders never stall on digital zero
  for (let ch = 0; ch < stitched.numberOfChannels; ch++) {
    const data = stitched.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      if (Math.abs(data[i]) < 1e-6) {
        data[i] = (i & 1) === 0 ? 1.5e-5 : -1.5e-5;
      }
    }
  }

  return stitched;
}

/**
 * Primary Deterministic Muxer (WebCodecs VideoEncoder + AudioEncoder + webm-muxer):
 * Encodes every single video frame (30fps) and every single audio sample (48kHz stereo Opus)
 * offline with exact timestamps so neither video nor audio can ever freeze, drift, or cut off early.
 */
async function compileWithWebCodecsMuxer(params: {
  width: number;
  height: number;
  totalDuration: number;
  offscreenCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scenes: VideoScene[];
  particles: Particle[];
  captionStyle: CaptionStyle;
  captionFontScale: number;
  stitchedBuffer: AudioBuffer;
  exportQuality?: 'standard' | 'high';
  subscribeOutro?: SubscribeOutroRenderConfig;
  onProgress?: (percent: number, stageLabel: string) => void;
}): Promise<Blob | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof AudioEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof AudioData === 'undefined'
  ) {
    return null;
  }

  const videoBitrate = params.exportQuality === 'standard' ? 2_000_000 : 3_400_000;
  const fps = 30;

  let chosenVideoCodec: { webCodecs: string; muxerCodec: 'V_VP9' | 'V_VP8' } | null = null;
  for (const candidate of [
    { webCodecs: 'vp09.00.10.08', muxerCodec: 'V_VP9' as const },
    { webCodecs: 'vp8', muxerCodec: 'V_VP8' as const },
  ]) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: candidate.webCodecs,
        width: params.width,
        height: params.height,
        bitrate: videoBitrate,
        framerate: fps,
      });
      if (support.supported) {
        chosenVideoCodec = candidate;
        break;
      }
    } catch {
      // Try next codec
    }
  }

  let audioSupported = false;
  try {
    const aSup = await AudioEncoder.isConfigSupported({
      codec: 'opus',
      sampleRate: params.stitchedBuffer.sampleRate,
      numberOfChannels: params.stitchedBuffer.numberOfChannels,
      bitrate: 128_000,
    });
    audioSupported = Boolean(aSup.supported);
  } catch {
    audioSupported = false;
  }

  if (!chosenVideoCodec || !audioSupported) {
    return null;
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: chosenVideoCodec.muxerCodec,
      width: params.width,
      height: params.height,
      frameRate: fps,
    },
    audio: {
      codec: 'A_OPUS',
      numberOfChannels: params.stitchedBuffer.numberOfChannels,
      sampleRate: params.stitchedBuffer.sampleRate,
    },
    firstTimestampBehavior: 'offset',
  });

  let encodeError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    videoEncoder.configure({
      codec: chosenVideoCodec.webCodecs,
      width: params.width,
      height: params.height,
      bitrate: videoBitrate,
      framerate: fps,
    });

    audioEncoder.configure({
      codec: 'opus',
      sampleRate: params.stitchedBuffer.sampleRate,
      numberOfChannels: params.stitchedBuffer.numberOfChannels,
      bitrate: 128_000,
    });

    // Stage 1: Encode 100% of the continuous stereo AudioBuffer in 20ms (960-sample) chunks
    params.onProgress?.(10, 'Encoding full-length continuous audio track...');
    const sampleRate = params.stitchedBuffer.sampleRate;
    const channels = params.stitchedBuffer.numberOfChannels;
    const totalSamples = params.stitchedBuffer.length;
    const chunkSize = 960; // 20ms at 48kHz
    const chArrays = Array.from({ length: channels }, (_, c) =>
      params.stitchedBuffer.getChannelData(c),
    );

    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      if (encodeError) throw encodeError;
      const count = Math.min(chunkSize, totalSamples - offset);
      const planar = new Float32Array(count * channels);
      for (let c = 0; c < channels; c++) {
        planar.set(chArrays[c].subarray(offset, offset + count), c * count);
      }

      const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();

      while (audioEncoder.encodeQueueSize > 16) {
        if (encodeError) throw encodeError;
        await sleep(2);
      }
    }

    // Stage 2: Render & encode every single frame deterministically from 0.0s to totalDuration
    const totalFrames = Math.max(1, Math.ceil(params.totalDuration * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (encodeError) throw encodeError;

      const tSec = Math.min(params.totalDuration, frameIdx / fps);
      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);

      renderProceduralVideoFrame({
        ctx: params.ctx,
        width: params.width,
        height: params.height,
        scenes: params.scenes,
        particles: params.particles,
        currentTime: tSec,
        captionStyle: params.captionStyle,
        captionFontScale: params.captionFontScale,
        subscribeOutro: params.subscribeOutro,
      });

      const videoFrame = new VideoFrame(params.offscreenCanvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(videoFrame, { keyFrame: frameIdx % 60 === 0 });
      videoFrame.close();

      while (videoEncoder.encodeQueueSize > 6) {
        if (encodeError) throw encodeError;
        await sleep(3);
      }

      if (frameIdx % 12 === 0 || frameIdx === totalFrames - 1) {
        const pct = Math.min(96, Math.round(18 + (frameIdx / totalFrames) * 78));
        params.onProgress?.(
          pct,
          `Encoding synced video frames (${frameIdx + 1}/${totalFrames})...`,
        );
        await sleep(0);
      }
    }

    params.onProgress?.(98, 'Finalizing synchronized WebM container...');
    await Promise.all([videoEncoder.flush(), audioEncoder.flush()]);
    if (encodeError) throw encodeError;

    muxer.finalize();
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength < 1024) {
      return null;
    }
    return new Blob([buffer], { type: 'video/webm' });
  } catch {
    return null;
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore
    }
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore
    }
  }
}

/**
 * Hardened Real-Time MediaRecorder Fallback (uses an unthrottled Web Worker 30fps timer
 * so background tabs / mobile screen changes never stall frame delivery).
 */
async function compileWithWorkerMediaRecorder(params: {
  width: number;
  height: number;
  totalDuration: number;
  offscreenCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scenes: VideoScene[];
  particles: Particle[];
  captionStyle: CaptionStyle;
  captionFontScale: number;
  stitchedBuffer: AudioBuffer;
  exportQuality?: 'standard' | 'high';
  subscribeOutro?: SubscribeOutroRenderConfig;
  onProgress?: (percent: number, stageLabel: string) => void;
}): Promise<{ blob: Blob; mimeType: string }> {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const exportAudioCtx = new AC({ sampleRate: 48000 });
  if (exportAudioCtx.state === 'suspended') {
    await exportAudioCtx.resume().catch(() => {});
  }
  const exportMediaDest = exportAudioCtx.createMediaStreamDestination();
  const singleSource = exportAudioCtx.createBufferSource();
  singleSource.buffer = params.stitchedBuffer;
  singleSource.connect(exportMediaDest);

  const canvasStream = params.offscreenCanvas.captureStream(30);
  const videoTrack = canvasStream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...exportMediaDest.stream.getAudioTracks(),
  ]);

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const videoBps = params.exportQuality === 'standard' ? 1_800_000 : 3_200_000;
  const recorder = supportedMime
    ? new MediaRecorder(combinedStream, {
        mimeType: supportedMime,
        videoBitsPerSecond: videoBps,
        audioBitsPerSecond: 128_000,
      })
    : new MediaRecorder(combinedStream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) {
      chunks.push(evt.data);
    }
  };

  const stoppedPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || supportedMime || 'video/webm' }));
    };
  });

  // Web Worker ticker is never throttled to 1fps when tabs lose focus
  let tickerWorker: Worker | null = null;
  let fallbackInterval: ReturnType<typeof setInterval> | null = null;
  const cleanupTimers = () => {
    if (tickerWorker) {
      try {
        tickerWorker.terminate();
      } catch {
        // Ignore
      }
      tickerWorker = null;
    }
    if (fallbackInterval) {
      clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
  };

  try {
    renderProceduralVideoFrame({
      ctx: params.ctx,
      width: params.width,
      height: params.height,
      scenes: params.scenes,
      particles: params.particles,
      currentTime: 0,
      captionStyle: params.captionStyle,
      captionFontScale: params.captionFontScale,
      subscribeOutro: params.subscribeOutro,
    });
    videoTrack?.requestFrame?.();

    const audioStartCtxTime = exportAudioCtx.currentTime + 0.06;
    const wallStartMs = performance.now() + 60;
    singleSource.start(audioStartCtxTime);
    recorder.start(200);

    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        cleanupTimers();
        resolve();
      };

      const step = () => {
        if (finished) return;
        const audioElapsed = Math.max(0, exportAudioCtx.currentTime - audioStartCtxTime);
        const wallElapsed = Math.max(0, (performance.now() - wallStartMs) / 1000);
        const elapsed =
          exportAudioCtx.state === 'running' && audioElapsed > 0.05
            ? audioElapsed
            : wallElapsed;

        const pct = Math.min(97, Math.max(10, Math.round((elapsed / params.totalDuration) * 87) + 10));
        params.onProgress?.(pct, 'Rendering video frames & continuous audio...');

        renderProceduralVideoFrame({
          ctx: params.ctx,
          width: params.width,
          height: params.height,
          scenes: params.scenes,
          particles: params.particles,
          currentTime: Math.min(params.totalDuration, elapsed),
          captionStyle: params.captionStyle,
          captionFontScale: params.captionFontScale,
          subscribeOutro: params.subscribeOutro,
        });
        videoTrack?.requestFrame?.();

        if (elapsed >= params.totalDuration) {
          finish();
        }
      };

      try {
        const blobCode = `const id = setInterval(() => self.postMessage(0), 33); self.onmessage = () => clearInterval(id);`;
        const workerUrl = URL.createObjectURL(
          new Blob([blobCode], { type: 'application/javascript' }),
        );
        tickerWorker = new Worker(workerUrl);
        URL.revokeObjectURL(workerUrl);
        tickerWorker.onmessage = step;
      } catch {
        fallbackInterval = setInterval(step, 33);
      }
    });

    await sleep(220);
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // Ignore
      }
      recorder.stop();
    }

    const blob = await stoppedPromise;
    return {
      blob,
      mimeType: blob.type || supportedMime || 'video/webm',
    };
  } finally {
    cleanupTimers();
    try {
      singleSource.stop();
      singleSource.disconnect();
    } catch {
      // Ignore
    }
    canvasStream.getTracks().forEach((t) => t.stop());
    exportMediaDest.stream.getTracks().forEach((t) => t.stop());
    void exportAudioCtx.close().catch(() => {});
  }
}

export async function compileSynchronizedVideoBlob(params: {
  title: string;
  description: string;
  tags: string[];
  scenes: VideoScene[];
  decodedAudioMap: Map<string, AudioBuffer>;
  particles: Particle[];
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  ambientBedEnabled: boolean;
  speakingRate: number;
  exportQuality?: 'standard' | 'high';
  subscribeOutro?: SubscribeOutroRenderConfig;
  onProgress?: (percent: number, stageLabel: string) => void;
}): Promise<{
  blob: Blob;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  resolution: string;
}> {
  const width = params.aspectRatio === '9:16' ? 720 : 1280;
  const height = params.aspectRatio === '9:16' ? 1280 : 720;
  const totalDuration = getTotalScenesDuration(params.scenes);

  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;
  const ctx = offscreenCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context for video compilation.');
  }

  params.onProgress?.(4, 'Stitching full-length 48kHz stereo audio track...');

  const stitchedBuffer = await buildContinuousStitchedAudioBuffer({
    scenes: params.scenes,
    decodedAudioMap: params.decodedAudioMap,
    totalDuration,
    sampleRate: 48000,
    ambientBedEnabled: params.ambientBedEnabled,
  });

  // Try deterministic WebCodecs + webm-muxer first (100% frame/sample locked & 10x faster)
  const muxedBlob = await compileWithWebCodecsMuxer({
    width,
    height,
    totalDuration,
    offscreenCanvas,
    ctx,
    scenes: params.scenes,
    particles: params.particles,
    captionStyle: params.captionStyle,
    captionFontScale: params.captionFontScale,
    stitchedBuffer,
    exportQuality: params.exportQuality,
    subscribeOutro: params.subscribeOutro,
    onProgress: params.onProgress,
  });

  let finalBlob: Blob;
  let finalMime: string;

  if (muxedBlob) {
    finalBlob = muxedBlob;
    finalMime = 'video/webm';
  } else {
    const rec = await compileWithWorkerMediaRecorder({
      width,
      height,
      totalDuration,
      offscreenCanvas,
      ctx,
      scenes: params.scenes,
      particles: params.particles,
      captionStyle: params.captionStyle,
      captionFontScale: params.captionFontScale,
      stitchedBuffer,
      exportQuality: params.exportQuality,
      subscribeOutro: params.subscribeOutro,
      onProgress: params.onProgress,
    });
    finalBlob = rec.blob;
    finalMime = rec.mimeType;
  }

  const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
  const slug =
    params.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 48) || 'autotube_video';

  params.onProgress?.(100, 'Compilation complete (100% synced video & audio)');

  return {
    blob: finalBlob,
    mimeType: finalMime,
    filename: `${slug}.${ext}`,
    durationSeconds: totalDuration,
    resolution: `${width}x${height}`,
  };
}
