import { Bell, Moon, Play, Sun } from 'lucide-react';
import { getChannelInitials, resolveSubscribeOutroConfig } from '../lib/subscribeOutro';
import type {
  AspectRatio,
  CaptionStyle,
  PrivacyStatus,
  ProviderAvailability,
  StudioSettings,
  TtsProviderId,
  YouTubeChannelInfo,
} from '../types';

interface SettingsViewProps {
  settings: StudioSettings;
  availability: ProviderAvailability | null;
  localEnglishVoices: SpeechSynthesisVoice[];
  ytChannel: YouTubeChannelInfo | null;
  onChange: (next: StudioSettings) => void;
  onResyncAudio: () => Promise<void>;
}

const PROVIDER_VOICES: Record<TtsProviderId, Array<{ id: string; label: string }>> = {
  gemini: [
    { id: 'Kore', label: 'Kore — Clear Studio Female (English)' },
    { id: 'Puck', label: 'Puck — Energetic Narrator (English)' },
    { id: 'Charon', label: 'Charon — Deep Documentary Male (English)' },
    { id: 'Fenrir', label: 'Fenrir — Crisp Bold Male (English)' },
    { id: 'Zephyr', label: 'Zephyr — Warm Conversational (English)' },
  ],
  webspeech: [],
  'google-cloud-tts': [
    { id: 'en-US-Neural2-F', label: 'en-US-Neural2-F (US Female)' },
    { id: 'en-US-Neural2-D', label: 'en-US-Neural2-D (US Male)' },
    { id: 'en-US-Journey-F', label: 'en-US-Journey-F (Expressive)' },
    { id: 'en-GB-Neural2-B', label: 'en-GB-Neural2-B (UK Male)' },
  ],
  openai: [
    { id: 'alloy', label: 'Alloy' },
    { id: 'echo', label: 'Echo' },
    { id: 'nova', label: 'Nova' },
    { id: 'onyx', label: 'Onyx' },
  ],
  elevenlabs: [
    { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel (Default Narration)' },
    { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam (Deep Narration)' },
  ],
  n8n: [{ id: 'en-US-Neural2-F', label: 'n8n Configured Voice (en-US-Neural2-F)' }],
};

function SettingsSwitch({
  label,
  hint,
  checked,
  onToggle,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onToggle: () => void;
}) {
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
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{hint}</div>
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

export function SettingsView({
  settings,
  availability,
  localEnglishVoices,
  ytChannel,
  onChange,
  onResyncAudio,
}: SettingsViewProps) {
  const providerList: Array<{ id: TtsProviderId; name: string; note: string }> = [
    {
      id: 'gemini',
      name: 'Gemini Neural TTS (English HD)',
      note: 'Server-side WAV generation with exact millisecond subtitle alignment',
    },
    {
      id: 'webspeech',
      name: 'Browser Web Speech (Local OS English)',
      note: 'Zero-latency local OS voice engine (requires OS English voices installed)',
    },
    {
      id: 'google-cloud-tts',
      name: 'Google Cloud Text-to-Speech',
      note: 'Uses server GOOGLE_CLOUD_TTS_API_KEY env var',
    },
    {
      id: 'openai',
      name: 'OpenAI Audio Speech',
      note: 'Uses server OPENAI_API_KEY env var',
    },
    {
      id: 'elevenlabs',
      name: 'ElevenLabs Neural Voice',
      note: 'Uses server ELEVENLABS_API_KEY env var',
    },
    {
      id: 'n8n',
      name: 'n8n Webhook TTS Bridge',
      note: 'Uses server N8N_WEBHOOK_URL env var',
    },
  ];

  const voiceChoices =
    settings.ttsProvider === 'webspeech'
      ? localEnglishVoices.map((v) => ({ id: v.name, label: `${v.name} (${v.lang})` }))
      : PROVIDER_VOICES[settings.ttsProvider] || [];

  const resolvedOutro = resolveSubscribeOutroConfig({
    enabled: settings.subscribeOutroEnabled,
    ytChannel,
    fallbackChannelName: settings.subscribeChannelNameOverride,
  });
  const outroInitials = getChannelInitials(resolvedOutro.channelName);

  function handleProviderChange(provider: TtsProviderId) {
    const defaultVoice =
      provider === 'webspeech'
        ? localEnglishVoices[0]?.name || ''
        : PROVIDER_VOICES[provider]?.[0]?.id || 'Kore';
    onChange({
      ...settings,
      ttsProvider: provider,
      voiceName: defaultVoice,
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-display font-semibold text-slate-900 dark:text-white tracking-tight">
            Studio Settings &amp; Preferences
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Configure Light or Dark appearance, Google / Gmail workflow notifications, voice providers, subtitles, and export quality.
          </p>
        </div>

        <button
          type="button"
          onClick={onResyncAudio}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg whitespace-nowrap shrink-0 transition-colors shadow-xs"
        >
          Apply &amp; Re-sync Video Audio
        </button>
      </div>

      {/* Top Row: Appearance (Light/Dark) + Account / Export Automation Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 studio-card rounded-xl p-5 sm:p-6 space-y-5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            01. Appearance &amp; Theme Mode
          </h2>

          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onChange({ ...settings, theme: 'light' })}
              className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                settings.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>Light Mode</span>
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, theme: 'dark' })}
              className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                settings.theme === 'dark'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-blue-400" />
              <span>Dark Mode</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <SettingsSwitch
              label="Auto-Synthesize Audio"
              hint={
                settings.autoSynthesizeOnTopicSelect
                  ? 'Synthesizes on topic click'
                  : 'Script only until synced'
              }
              checked={settings.autoSynthesizeOnTopicSelect}
              onToggle={() =>
                onChange({
                  ...settings,
                  autoSynthesizeOnTopicSelect: !settings.autoSynthesizeOnTopicSelect,
                })
              }
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Video Render Bitrate
              </label>
              <select
                value={settings.exportQuality}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    exportQuality: e.target.value as 'standard' | 'high',
                  })
                }
                className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="high">High Quality (3.2 Mbps · 30 fps)</option>
                <option value="standard">Standard Fast (1.8 Mbps · 30 fps)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Account & Gmail Notification Preferences */}
        <div className="lg:col-span-6 studio-card rounded-xl p-5 sm:p-6 space-y-5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            02. Connected Google / Gmail &amp; Defaults
          </h2>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B0F17] flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                YouTube &amp; Google Account
              </div>
              <div className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                {ytChannel ? ytChannel.title : 'Not connected (Sign in via top bar)'}
              </div>
            </div>
            <span
              className={`font-mono font-semibold shrink-0 ${
                ytChannel ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
              }`}
            >
              {ytChannel ? 'Authorized' : 'Disconnected'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <SettingsSwitch
              label="Gmail Workflow Summaries"
              hint={settings.gmailSummaryEnabled ? 'Logs upload summaries' : 'Summaries off'}
              checked={settings.gmailSummaryEnabled}
              onToggle={() =>
                onChange({ ...settings, gmailSummaryEnabled: !settings.gmailSummaryEnabled })
              }
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Notification Email
              </label>
              <input
                type="email"
                value={settings.gmailNotifyEmail}
                onChange={(e) => onChange({ ...settings, gmailNotifyEmail: e.target.value })}
                placeholder="you@gmail.com"
                className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: TTS Providers + Narrator & Caption Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 studio-card rounded-xl p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            03. Text-to-Speech Provider
          </h2>

          <div className="space-y-2">
            {providerList.map((item) => {
              const selected = settings.ttsProvider === item.id;
              const available = availability?.ttsProviders?.[item.id] ?? item.id === 'webspeech';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleProviderChange(item.id)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                    selected
                      ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {item.note}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono font-semibold shrink-0 ${
                      available ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {available ? 'Ready' : 'Env Required'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 studio-card rounded-xl p-5 sm:p-6 space-y-5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            04. Narrator, Subtitles &amp; Video Format
          </h2>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              English Voice Persona
            </label>
            <select
              value={settings.voiceName}
              onChange={(e) => onChange({ ...settings, voiceName: e.target.value })}
              className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {voiceChoices.length === 0 ? (
                <option value="">No local browser OS English voices detected</option>
              ) : (
                voiceChoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Narrator Style Direction
            </label>
            <input
              type="text"
              value={settings.stylePrompt}
              onChange={(e) => onChange({ ...settings, stylePrompt: e.target.value })}
              placeholder="e.g. Clear, crisp English YouTube documentary narrator"
              className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Speaking Rate</span>
                <span className="font-mono tabular-nums">{settings.speakingRate.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={settings.speakingRate}
                onChange={(e) => onChange({ ...settings, speakingRate: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Subtitle Size</span>
                <span className="font-mono tabular-nums">
                  {Math.round(settings.captionFontScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.35}
                step={0.05}
                value={settings.captionFontScale}
                onChange={(e) =>
                  onChange({ ...settings, captionFontScale: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Subtitle Style
              </label>
              <select
                value={settings.captionStyle}
                onChange={(e) =>
                  onChange({ ...settings, captionStyle: e.target.value as CaptionStyle })
                }
                className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="kinetic">Kinetic Word Highlight</option>
                <option value="lower-third">Lower-Third Box</option>
                <option value="minimal">Minimal Clean Text</option>
                <option value="off">Subtitles Off</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Aspect Ratio
              </label>
              <select
                value={settings.aspectRatio}
                onChange={(e) =>
                  onChange({ ...settings, aspectRatio: e.target.value as AspectRatio })
                }
                className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="9:16">9:16 Vertical Shorts (720×1280)</option>
                <option value="16:9">16:9 Landscape (1280×720)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 items-end">
            <SettingsSwitch
              label="Subtle Ambient Pad"
              hint={settings.ambientBedEnabled ? 'Soft low-pass bed active' : 'Voice only (clean)'}
              checked={settings.ambientBedEnabled}
              onToggle={() =>
                onChange({ ...settings, ambientBedEnabled: !settings.ambientBedEnabled })
              }
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Default YouTube Privacy
              </label>
              <select
                value={settings.defaultPrivacy}
                onChange={(e) =>
                  onChange({ ...settings, defaultPrivacy: e.target.value as PrivacyStatus })
                }
                className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* End-of-Video Subscribe Outro Prompt & Live Preview */}
      <div className="studio-card rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              05. End-of-Video Subscribe Outro
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Automatically displays an animated &ldquo;Subscribe to [Channel Name]&rdquo; card at the
              end of every Short and automated batch video.
            </p>
          </div>
          <span
            className={`text-xs font-mono font-semibold shrink-0 ${
              settings.subscribeOutroEnabled
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            {settings.subscribeOutroEnabled ? 'Active on all exports' : 'Disabled'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 space-y-4">
            <SettingsSwitch
              label="Auto Subscribe Outro Prompt"
              hint={
                settings.subscribeOutroEnabled
                  ? `Showing "Subscribe to ${resolvedOutro.channelName}" at video end`
                  : 'Videos end cleanly after final scene'
              }
              checked={settings.subscribeOutroEnabled}
              onToggle={() =>
                onChange({
                  ...settings,
                  subscribeOutroEnabled: !settings.subscribeOutroEnabled,
                })
              }
            />

            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B0F17] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Active Outro Channel</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {resolvedOutro.channelName}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {ytChannel
                  ? `Automatically synced to your connected account (${ytChannel.title}). Switching Google accounts updates this channel name automatically.`
                  : 'No YouTube channel connected right now — connect an account in the top bar to auto-sync its channel name, or set a fallback name below.'}
              </div>
            </div>

            {settings.subscribeOutroEnabled && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Fallback Channel Name (When Signed Out)
                </label>
                <input
                  type="text"
                  value={settings.subscribeChannelNameOverride}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      subscribeChannelNameOverride: e.target.value,
                    })
                  }
                  placeholder={
                    ytChannel
                      ? `Using connected channel: ${ytChannel.title}`
                      : 'Enter fallback channel name (defaults to Our Channel)'
                  }
                  className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>

          {/* Live Outro Card Visual Preview */}
          <div className="lg:col-span-6">
            <div
              className={`relative rounded-xl overflow-hidden border transition-opacity ${
                settings.subscribeOutroEnabled
                  ? 'border-slate-800 bg-[#050811] opacity-100'
                  : 'border-slate-200 dark:border-slate-800/70 bg-slate-100 dark:bg-[#090D16] opacity-55'
              } p-5 sm:p-6 flex items-center justify-center`}
            >
              <div
                className="w-full max-w-sm rounded-2xl p-5 text-center space-y-3.5 relative overflow-hidden"
                style={{
                  background: 'rgba(10, 15, 29, 0.94)',
                  border: '1.5px solid rgba(239, 68, 68, 0.65)',
                  boxShadow:
                    '0 18px 45px -15px rgba(239, 68, 68, 0.25), 0 0 0 1px rgba(56, 189, 248, 0.2)',
                }}
              >
                <div className="font-mono text-[10px] font-semibold tracking-[0.18em] text-rose-400">
                  THANKS FOR WATCHING
                </div>

                <div className="mx-auto w-14 h-14 rounded-full p-[2.5px] bg-gradient-to-tr from-rose-500 via-orange-400 to-sky-400">
                  <div className="w-full h-full rounded-full bg-slate-900 flex items-center justify-center text-base font-display font-bold text-white">
                    {outroInitials}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-base font-display font-bold text-white leading-snug break-words">
                    Subscribe to {resolvedOutro.channelName}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {resolvedOutro.subscriberCountLabel
                      ? `${resolvedOutro.subscriberCountLabel} · Tap to join`
                      : 'Hit Subscribe for new Shorts'}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2.5 pt-1">
                  <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-red-600 to-rose-500 text-white text-xs font-display font-bold tracking-wider shadow-md">
                    <span className="w-5 h-3.5 rounded bg-white flex items-center justify-center">
                      <Play className="w-2.5 h-2.5 fill-red-600 text-red-600 ml-0.5" />
                    </span>
                    <span>SUBSCRIBE</span>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-amber-400">
                    <Bell className="w-4 h-4 fill-amber-400" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
