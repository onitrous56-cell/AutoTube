import { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  UploadCloud,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getAudioEngineContext,
  getLocalEnglishVoices,
  scheduleSceneAudioPlayback,
  setMasterMute,
  speakScenesWithWebSpeech,
  stopAllScheduledAudio,
} from '../lib/audioEngine';
import {
  getSceneAtTimestamp,
  getTotalScenesDuration,
  renderProceduralVideoFrame,
  type Particle,
} from '../lib/proceduralRenderer';
import type {
  AspectRatio,
  CaptionStyle,
  SubscribeOutroRenderConfig,
  TtsProviderId,
  VideoScene,
} from '../types';

interface FullScreenTheaterModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  scenes: VideoScene[];
  decodedAudioMap: Map<string, AudioBuffer>;
  particles: Particle[];
  aspectRatio: AspectRatio;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  ambientBedEnabled: boolean;
  speakingRate: number;
  ttsProvider?: TtsProviderId;
  voiceName?: string;
  subscribeOutro?: SubscribeOutroRenderConfig;
  onRetryWholeVideoWithAudio: () => Promise<{
    scenes: VideoScene[];
    decodedMap: Map<string, AudioBuffer>;
  } | void>;
  onOpenYouTubeUpload: () => void;
}

export function FullScreenTheaterModal({
  open,
  onClose,
  title,
  scenes,
  decodedAudioMap,
  particles,
  aspectRatio,
  captionStyle,
  captionFontScale,
  ambientBedEnabled,
  speakingRate,
  ttsProvider = 'gemini',
  voiceName = '',
  subscribeOutro,
  onRetryWholeVideoWithAudio,
  onOpenYouTubeUpload,
}: FullScreenTheaterModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(captionStyle !== 'off');
  const [currentTime, setCurrentTime] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [webSpeechWordIdx, setWebSpeechWordIdx] = useState(-1);

  // Refs prevent stale closures and avoid restarting requestAnimationFrame on every tick
  const scenesRef = useRef(scenes);
  const decodedMapRef = useRef(decodedAudioMap);
  const currentTimeRef = useRef(currentTime);
  const isPlayingRef = useRef(isPlaying);
  const webSpeechWordIdxRef = useRef(webSpeechWordIdx);
  const usingWebSpeechRef = useRef(false);
  const cancelWebSpeechRef = useRef<(() => void) | null>(null);

  scenesRef.current = scenes;
  decodedMapRef.current = decodedAudioMap;
  currentTimeRef.current = currentTime;
  isPlayingRef.current = isPlaying;
  webSpeechWordIdxRef.current = webSpeechWordIdx;

  const clockRef = useRef<{ startCtxTime: number }>({ startCtxTime: 0 });
  const lastTimeUiSyncRef = useRef(0);

  const totalDuration = getTotalScenesDuration(scenes);
  const width = aspectRatio === '9:16' ? 720 : 1280;
  const height = aspectRatio === '9:16' ? 1280 : 720;

  function handleExitFullScreen() {
    cancelWebSpeechRef.current?.();
    cancelWebSpeechRef.current = null;
    stopAllScheduledAudio();
    setIsPlaying(false);
    setWebSpeechWordIdx(-1);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }

  // Close with Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleExitFullScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function startPlaybackAt(
    offsetSec: number,
    overrideScenes?: VideoScene[],
    overrideMap?: Map<string, AudioBuffer>,
  ) {
    const activeScenes = overrideScenes ?? scenesRef.current;
    const activeMap = overrideMap ?? decodedMapRef.current;
    const activeTotal = getTotalScenesDuration(activeScenes);

    cancelWebSpeechRef.current?.();
    cancelWebSpeechRef.current = null;
    stopAllScheduledAudio();

    if (activeMap.size === 0) {
      if (getLocalEnglishVoices().length > 0) {
        usingWebSpeechRef.current = true;
        currentTimeRef.current = offsetSec;
        setCurrentTime(offsetSec);
        isPlayingRef.current = true;
        setIsPlaying(true);
        try {
          cancelWebSpeechRef.current = speakScenesWithWebSpeech({
            scenes: activeScenes,
            startAtSeconds: offsetSec,
            voiceName: ttsProvider === 'webspeech' ? voiceName : '',
            speakingRate,
            onTick: (timelineSec, localWordIdx) => {
              currentTimeRef.current = timelineSec;
              setCurrentTime(timelineSec);
              webSpeechWordIdxRef.current = localWordIdx;
              setWebSpeechWordIdx(localWordIdx);
            },
            onEnd: () => {
              usingWebSpeechRef.current = false;
              isPlayingRef.current = false;
              setIsPlaying(false);
              webSpeechWordIdxRef.current = -1;
              setWebSpeechWordIdx(-1);
            },
          });
        } catch {
          usingWebSpeechRef.current = false;
          isPlayingRef.current = false;
          setIsPlaying(false);
        }
      }
      return;
    }

    usingWebSpeechRef.current = false;
    webSpeechWordIdxRef.current = -1;
    setWebSpeechWordIdx(-1);

    const { ctx } = getAudioEngineContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore resume rejection if browser blocked autoplay
      }
    }

    const { audioStartCtxTime } = scheduleSceneAudioPlayback({
      scenes: activeScenes,
      decodedMap: activeMap,
      startAtSeconds: offsetSec,
      ambientBedEnabled,
      speakingRate,
    });

    clockRef.current = {
      startCtxTime: audioStartCtxTime - offsetSec,
    };
    const safeOffset = Math.min(activeTotal, Math.max(0, offsetSec));
    currentTimeRef.current = safeOffset;
    setCurrentTime(safeOffset);
    isPlayingRef.current = true;
    setIsPlaying(true);
  }

  function handlePause() {
    cancelWebSpeechRef.current?.();
    cancelWebSpeechRef.current = null;
    usingWebSpeechRef.current = false;
    stopAllScheduledAudio();
    isPlayingRef.current = false;
    setIsPlaying(false);
    webSpeechWordIdxRef.current = -1;
    setWebSpeechWordIdx(-1);
  }

  function handleTogglePlay() {
    if (isPlaying) {
      handlePause();
    } else {
      const activeTotal = getTotalScenesDuration(scenesRef.current);
      const startAt = currentTimeRef.current >= activeTotal - 0.1 ? 0 : currentTimeRef.current;
      void startPlaybackAt(startAt);
    }
  }

  async function handleRetryFullVideo() {
    handlePause();
    setIsRetrying(true);
    try {
      const result = await onRetryWholeVideoWithAudio();
      if (result) {
        scenesRef.current = result.scenes;
        decodedMapRef.current = result.decodedMap;
        await startPlaybackAt(0, result.scenes, result.decodedMap);
      } else {
        await startPlaybackAt(0);
      }
    } finally {
      setIsRetrying(false);
    }
  }

  useEffect(() => {
    if (!open) {
      handlePause();
      return;
    }

    // Automatically synthesize real audio if opening theater before audio buffers are loaded
    const missingTheaterAudio = scenesRef.current.some((s) => !decodedMapRef.current.has(s.id));
    if (missingTheaterAudio && ttsProvider !== 'webspeech') {
      void handleRetryFullVideo();
    } else {
      void startPlaybackAt(0);
    }

    return () => {
      cancelWebSpeechRef.current?.();
      cancelWebSpeechRef.current = null;
      stopAllScheduledAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Continuous 60fps canvas loop locked directly to AudioContext.currentTime (never restarts per frame)
  useEffect(() => {
    if (!open) return;
    let rafId = 0;

    const renderLoop = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const cCtx = canvas.getContext('2d');
        if (cCtx) {
          const activeScenes = scenesRef.current;
          const activeTotal = getTotalScenesDuration(activeScenes);
          let t = currentTimeRef.current;

          if (isPlayingRef.current && !usingWebSpeechRef.current) {
            const { ctx } = getAudioEngineContext();
            t = Math.max(0, ctx.currentTime - clockRef.current.startCtxTime);
            let ended = false;
            if (t >= activeTotal) {
              t = activeTotal;
              ended = true;
              isPlayingRef.current = false;
              setIsPlaying(false);
              stopAllScheduledAudio();
            }
            currentTimeRef.current = t;
            const nowMs = performance.now();
            if (ended || nowMs - lastTimeUiSyncRef.current >= 66) {
              lastTimeUiSyncRef.current = nowMs;
              setCurrentTime(t);
            }
          }

          renderProceduralVideoFrame({
            ctx: cCtx,
            width,
            height,
            scenes: activeScenes,
            particles,
            currentTime: Math.min(activeTotal, t),
            captionStyle: showCaptions
              ? captionStyle === 'off'
                ? 'kinetic'
                : captionStyle
              : 'off',
            captionFontScale,
            webSpeechActiveWordIndex: usingWebSpeechRef.current
              ? webSpeechWordIdxRef.current
              : -1,
            subscribeOutro,
          });
        }
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(rafId);
  }, [
    open,
    width,
    height,
    particles,
    showCaptions,
    captionStyle,
    captionFontScale,
    subscribeOutro,
  ]);

  if (!open) return null;

  const activeInfo = getSceneAtTimestamp(scenes, currentTime);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 h-screen w-screen bg-[#05080F] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Full-Screen Video & Audio Retry Theater"
    >
      {/* Top Theater Bar (always pinned) */}
      <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3 bg-[#080C16]">
        <div className="min-w-0 flex items-center gap-3 flex-1">
          <Maximize2 className="w-4 h-4 text-blue-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-display font-semibold text-white truncate">{title}</h2>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {aspectRatio} · Scene {activeInfo ? activeInfo.index + 1 : 1}/{scenes.length} ·{' '}
              {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRetryFullVideo}
            disabled={isRetrying}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
          >
            {isRetrying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>{isRetrying ? 'Syncing Audio...' : 'Retry Full Video & Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handlePause();
              onOpenYouTubeUpload();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
          >
            <UploadCloud className="w-3.5 h-3.5 text-emerald-400" />
            <span>Upload to YouTube</span>
          </button>

          <button
            type="button"
            onClick={handleExitFullScreen}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-md transition-colors whitespace-nowrap"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Exit Full Screen</span>
          </button>
        </div>
      </div>

      {/* Main Theater Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6 overflow-hidden relative">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="rounded-lg border border-slate-800 shadow-2xl max-h-full max-w-full w-auto h-auto bg-black"
        />
        {isRetrying && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white text-xs">
            <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
            <span className="font-semibold">Synthesizing English audio & locking reel captions...</span>
          </div>
        )}
      </div>

      {/* Bottom Interactive Scrubber & Transport (always pinned) */}
      <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-slate-800/90 bg-[#080C16] space-y-2.5">
        <input
          type="range"
          min={0}
          max={totalDuration}
          step={0.05}
          value={Math.min(totalDuration, currentTime)}
          onChange={(e) => {
            const next = Number(e.target.value);
            currentTimeRef.current = next;
            setCurrentTime(next);
            if (isPlayingRef.current) {
              void startPlaybackAt(next);
            }
          }}
          className="w-full cursor-pointer"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={isRetrying}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play With Audio'}</span>
            </button>

            <button
              type="button"
              onClick={() => void startPlaybackAt(0)}
              disabled={isRetrying}
              className="px-3 py-2 text-xs font-medium text-slate-300 bg-[#121826] border border-slate-700 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              Restart 0:00
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !isMuted;
                setIsMuted(next);
                setMasterMute(next);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-[#121826] border border-slate-700 hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{isMuted ? 'Muted' : 'Audio On'}</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              className={`px-3 py-1.5 rounded border transition-colors whitespace-nowrap ${
                showCaptions
                  ? 'border-blue-500/60 bg-blue-950/30 text-blue-300'
                  : 'border-slate-700 bg-[#121826] text-slate-400'
              }`}
            >
              Subtitles: {showCaptions ? 'Locked On' : 'Hidden'}
            </button>
            <span className="text-slate-400 font-mono hidden sm:inline">
              {decodedAudioMap.size} synced audio tracks loaded
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
