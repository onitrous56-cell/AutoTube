import type { SubscribeOutroRenderConfig, YouTubeChannelInfo } from '../types';

export function formatSubscriberCountLabel(rawCount?: string): string {
  if (!rawCount) return '';
  const num = Number(rawCount);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1)}M subscribers`;
  }
  if (num >= 1_000) {
    return `${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1)}K subscribers`;
  }
  return `${num.toLocaleString()} subscribers`;
}

export function getChannelInitials(channelName: string): string {
  const words = (channelName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'YT';
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

export function resolveSubscribeOutroConfig(params: {
  enabled: boolean;
  ytChannel?: Pick<YouTubeChannelInfo, 'title' | 'subscriberCount'> | null;
  fallbackChannelName?: string;
}): SubscribeOutroRenderConfig {
  const connectedTitle = params.ytChannel?.title?.trim();
  const fallbackTitle = params.fallbackChannelName?.trim();
  const channelName = connectedTitle || fallbackTitle || 'Our Channel';
  const subscriberCountLabel = connectedTitle
    ? formatSubscriberCountLabel(params.ytChannel?.subscriberCount)
    : '';

  return {
    enabled: Boolean(params.enabled),
    channelName,
    subscriberCountLabel: subscriberCountLabel || undefined,
  };
}

export function getOutroTimingWindow(totalDuration: number): {
  outroStart: number;
  outroDuration: number;
} {
  const safeTotal = Math.max(1.5, totalDuration || 5);
  const outroDuration = Math.min(2.8, Math.max(1.8, safeTotal * 0.17));
  const outroStart = Math.max(0, safeTotal - outroDuration);
  return { outroStart, outroDuration };
}
