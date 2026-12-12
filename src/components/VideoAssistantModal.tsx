import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Loader2,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { fetchJsonWithRetry } from '../lib/fetchWithRetry';
import type {
  AspectRatio,
  ChatAssistantPatch,
  VideoChatMessage,
  VideoScene,
} from '../types';

interface VideoAssistantModalProps {
  open: boolean;
  onClose: () => void;
  videoTitle: string;
  videoDescription: string;
  niche: string;
  aspectRatio: AspectRatio;
  totalDuration: number;
  scenes: VideoScene[];
  onApplyPatch: (patch: ChatAssistantPatch) => void;
}

const STARTER_PROMPTS = [
  'Rewrite Scene 1 with a sharper 3-second hook',
  'Add a new concluding scene with a strong takeaway',
  'Suggest a higher-CTR title and YouTube description',
  'Critique the pacing and background visuals of my scenes',
];

export function VideoAssistantModal({
  open,
  onClose,
  videoTitle,
  videoDescription,
  niche,
  aspectRatio,
  totalDuration,
  scenes,
  onApplyPatch,
}: VideoAssistantModalProps) {
  const [messages, setMessages] = useState<VideoChatMessage[]>([
    {
      id: 'msg_welcome',
      role: 'assistant',
      text: 'I can help you tighten your script hooks, add or rewrite scenes, tune pacing for your target video duration, pick matching backgrounds, and craft your YouTube description. What would you like to improve?',
    },
  ]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages]);

  if (!open) return null;

  async function sendMessage(textOverride?: string) {
    const content = (textOverride ?? input).trim();
    if (!content || isSending) return;

    const userMsg: VideoChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: content,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!textOverride) setInput('');
    setIsSending(true);
    setErrorMsg(null);

    try {
      const { res, data } = await fetchJsonWithRetry<{
        reply?: string;
        patch?: ChatAssistantPatch;
        error?: string;
      }>('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          projectContext: {
            title: videoTitle,
            description: videoDescription,
            niche,
            aspectRatio,
            totalDurationSeconds: totalDuration,
            scenes: scenes.map((s, idx) => ({
              sceneNumber: idx + 1,
              motif: s.motif,
              durationSeconds: s.durationSeconds,
              narration: s.narration,
              captionText: s.captionText,
              visualPrompt: s.visualPrompt,
            })),
          },
        }),
      });
      if (!res.ok) {
        throw new Error(data.error || 'AI Assistant could not respond.');
      }

      const assistantMsg: VideoChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.reply || 'Here is my suggestion.',
        patch: data.patch,
        applied: false,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Chat error');
    } finally {
      setIsSending(false);
    }
  }

  function hasPatchContent(patch?: ChatAssistantPatch): boolean {
    if (!patch) return false;
    return Boolean(
      patch.title ||
        patch.description ||
        (patch.tags && patch.tags.length > 0) ||
        patch.addScene ||
        patch.updateScene,
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="AI Video Producer Assistant"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#121826] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                AI Video Producer Chat
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Helping with: {videoTitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white shrink-0"
            aria-label="Close AI Chat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Starter Prompt Suggestions */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isSending}
              onClick={() => void sendMessage(prompt)}
              className="text-[11px] text-left px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] text-slate-700 dark:text-slate-300 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Chat Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {msg.text}

                {msg.role === 'assistant' && hasPatchContent(msg.patch) && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-blue-500" />
                      Suggested edit ready
                    </span>
                    <button
                      type="button"
                      disabled={msg.applied}
                      onClick={() => {
                        if (!msg.patch) return;
                        onApplyPatch(msg.patch);
                        setMessages((prev) =>
                          prev.map((m) => (m.id === msg.id ? { ...m, applied: true } : m)),
                        );
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                        msg.applied
                          ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {msg.applied ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Applied</span>
                        </>
                      ) : (
                        <>
                          <Wand2 className="w-3 h-3" />
                          <span>Apply to Video</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
              <span>Thinking about your video...</span>
            </div>
          )}

          {errorMsg && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md p-2.5">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask for script hooks, pacing, visuals, or edits..."
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={isSending || !input.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
