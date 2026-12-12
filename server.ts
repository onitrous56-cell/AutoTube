import fs from 'node:fs';
import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  createServerJobManager,
  type CompileJobRequestPayload,
  type WorkflowJobRequestPayload,
} from './serverVideoEngine';
import {
  BACKGROUND_CATALOG,
  VALID_MOTIF_SET,
  matchBestMotifForText,
} from './src/lib/backgroundCatalog';

dotenv.config();

// Shared Gemini client for text & Search Grounding
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta Gemini client for speechMetadata / speechConfig TTS calls
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface GoogleTrendItem {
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

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match?.[1] ? decodeXmlEntities(match[1]) : '';
}

function formatCompactCount(raw: string | number | undefined): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 'Trending';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${Math.round(n)} views`;
}

function parseIsoDurationSeconds(iso?: string): number {
  if (!iso) return 999;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 999;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

function extractYouTubeBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 16 ? token : null;
}

async function fetchYouTubeApiShortsTrends(params: {
  token: string;
  geo: string;
  niche?: string;
}): Promise<GoogleTrendItem[]> {
  try {
    if (params.niche) {
      const publishedAfter = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toISOString();
      const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoDuration=short&order=viewCount&q=${encodeURIComponent(
        params.niche,
      )}&regionCode=${encodeURIComponent(params.geo)}&publishedAfter=${encodeURIComponent(
        publishedAfter,
      )}&maxResults=12`;
      const sRes = await fetch(searchUrl, {
        headers: { Authorization: `Bearer ${params.token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (!sRes.ok) return [];
      const sJson = (await sRes.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: {
            title?: string;
            description?: string;
            channelTitle?: string;
            publishedAt?: string;
          };
        }>;
      };
      const ids = (sJson.items || []).map((it) => it.id?.videoId).filter((v): v is string => Boolean(v));
      if (ids.length === 0) return [];

      const statsMap = new Map<string, { views?: string; dur?: number }>();
      try {
        const vRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics,contentDetails&id=${ids.join(',')}`,
          {
            headers: { Authorization: `Bearer ${params.token}` },
            signal: AbortSignal.timeout(4500),
          },
        );
        if (vRes.ok) {
          const vJson = (await vRes.json()) as {
            items?: Array<{
              id: string;
              statistics?: { viewCount?: string };
              contentDetails?: { duration?: string };
            }>;
          };
          for (const v of vJson.items || []) {
            statsMap.set(v.id, {
              views: v.statistics?.viewCount,
              dur: parseIsoDurationSeconds(v.contentDetails?.duration),
            });
          }
        }
      } catch {
        // Proceed with search snippet data
      }

      return (sJson.items || [])
        .map((it, idx): GoogleTrendItem | null => {
          const vid = it.id?.videoId;
          const title = (it.snippet?.title || '').trim();
          if (!vid || !title) return null;
          const st = statsMap.get(vid);
          return {
            id: `yt_api_${vid}_${idx}`,
            title: title.replace(/#shorts|#reels|#viral/gi, '').trim().slice(0, 80) || title,
            headline:
              (it.snippet?.description || '').trim().slice(0, 140) ||
              `High-view YouTube Short by ${it.snippet?.channelTitle || 'Creator'}`,
            traffic: st?.views ? `${formatCompactCount(st.views)} · YouTube Shorts` : 'YouTube Shorts',
            publishedAt: it.snippet?.publishedAt || new Date().toUTCString(),
            sourceName: it.snippet?.channelTitle || 'YouTube Shorts',
            sourceUrl: `https://www.youtube.com/shorts/${vid}`,
            platform: 'youtube-shorts',
            origin: 'youtube-shorts',
          };
        })
        .filter((x): x is GoogleTrendItem => Boolean(x));
    }

    const popUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&chart=mostPopular&regionCode=${encodeURIComponent(
      params.geo,
    )}&maxResults=25`;
    const r = await fetch(popUrl, {
      headers: { Authorization: `Bearer ${params.token}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return [];
    const json = (await r.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          description?: string;
          channelTitle?: string;
          publishedAt?: string;
        };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string };
      }>;
    };

    const sorted = (json.items || [])
      .map((item) => ({
        item,
        sec: parseIsoDurationSeconds(item.contentDetails?.duration),
      }))
      .sort((a, b) => (a.sec <= 95 ? 0 : 1) - (b.sec <= 95 ? 0 : 1));

    return sorted.slice(0, 10).map(({ item, sec }, idx) => ({
      id: `yt_pop_${item.id}_${idx}`,
      title: (item.snippet?.title || 'Trending YouTube Video').slice(0, 80),
      headline:
        (item.snippet?.description || '').trim().slice(0, 140) ||
        `Popular watched video on YouTube (${item.snippet?.channelTitle || 'Creator'})`,
      traffic: `${formatCompactCount(item.statistics?.viewCount)} · ${sec <= 95 ? 'YouTube Shorts' : 'YouTube Trending'}`,
      publishedAt: item.snippet?.publishedAt || new Date().toUTCString(),
      sourceName: item.snippet?.channelTitle || 'YouTube',
      sourceUrl:
        sec <= 95
          ? `https://www.youtube.com/shorts/${item.id}`
          : `https://www.youtube.com/watch?v=${item.id}`,
      platform: 'youtube-shorts',
      origin: 'youtube-shorts',
    }));
  } catch {
    return [];
  }
}

async function fetchPublicYouTubeShorts(query: string, limit = 8): Promise<GoogleTrendItem[]> {
  try {
    const cleanQ = `${query.trim()} #shorts`.trim();
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      cleanQ,
    )}&sp=EgIYAQ%253D%253D`;
    const r = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return [];
    const html = await r.text();
    const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
    if (!match?.[1]) return [];
    const data = JSON.parse(match[1]) as unknown;

    const results: GoogleTrendItem[] = [];
    const seenIds = new Set<string>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || results.length >= limit * 3) return;
      const obj = node as Record<string, unknown>;
      if (obj.shortsLockupViewModel && typeof obj.shortsLockupViewModel === 'object') {
        const s = obj.shortsLockupViewModel as {
          onTap?: { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } };
          overlayMetadata?: { primaryText?: { content?: string }; secondaryText?: { content?: string } };
        };
        const vid = s.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
        const rawTitle = (s.overlayMetadata?.primaryText?.content || '').trim();
        const views = (s.overlayMetadata?.secondaryText?.content || '').trim();
        if (vid && rawTitle && !seenIds.has(vid) && !/no views/i.test(views)) {
          seenIds.add(vid);
          const cleanTitle = rawTitle.replace(/#[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
          if (cleanTitle.length >= 6) {
            results.push({
              id: `yt_short_${vid}`,
              title: cleanTitle.slice(0, 80),
              headline: `Popular YouTube Short viewers are watching: "${cleanTitle}"`,
              traffic: views ? `${views} · YouTube Shorts` : 'YouTube Shorts',
              publishedAt: new Date().toUTCString(),
              sourceName: 'YouTube Shorts',
              sourceUrl: `https://www.youtube.com/shorts/${vid}`,
              platform: 'youtube-shorts',
              origin: 'youtube-shorts',
            });
          }
        }
      } else if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
        const v = obj.videoRenderer as {
          videoId?: string;
          title?: { runs?: Array<{ text?: string }> };
          shortViewCountText?: { simpleText?: string };
          ownerText?: { runs?: Array<{ text?: string }> };
          publishedTimeText?: { simpleText?: string };
          lengthText?: { simpleText?: string };
        };
        const vid = v.videoId;
        const len = (v.lengthText?.simpleText || '').trim();
        const views = (v.shortViewCountText?.simpleText || '').trim();
        const isShortLen = /^0:\d\d$|^1:[0-2]\d$/.test(len);
        const isStream = /streamed/i.test(v.publishedTimeText?.simpleText || '');
        const rawTitle = (v.title?.runs || []).map((x) => x.text || '').join('').trim();
        if (vid && rawTitle && !seenIds.has(vid) && isShortLen && !isStream && /[KM]/.test(views)) {
          seenIds.add(vid);
          const cleanTitle = rawTitle.replace(/#[a-zA-Z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
          if (cleanTitle.length >= 6) {
            results.push({
              id: `yt_vid_${vid}`,
              title: cleanTitle.slice(0, 80),
              headline: `Watched ${views} times on YouTube (${v.ownerText?.runs?.[0]?.text || 'Creator'})`,
              traffic: `${views} views · YouTube Shorts`,
              publishedAt: v.publishedTimeText?.simpleText || new Date().toUTCString(),
              sourceName: v.ownerText?.runs?.[0]?.text || 'YouTube Shorts',
              sourceUrl: `https://www.youtube.com/shorts/${vid}`,
              platform: 'youtube-shorts',
              origin: 'youtube-shorts',
            });
          }
        }
      }

      if (Array.isArray(node)) {
        for (const item of node) walk(item);
      } else {
        for (const val of Object.values(obj)) walk(val);
      }
    };

    walk(data);
    return results.slice(0, limit);
  } catch {
    return [];
  }
}

const ScriptRequestSchema = z.object({
  topic: z.string().min(2).max(200),
  niche: z.string().min(2).max(120).default('General'),
  headlineContext: z.string().max(400).optional(),
  sourceUrl: z.string().max(500).optional(),
  aspectRatio: z.enum(['9:16', '16:9']).default('9:16'),
  sceneCount: z.number().int().min(2).max(10).default(4),
  targetDurationSeconds: z.number().int().min(10).max(180).optional(),
});

const CustomTopicRequestSchema = z.object({
  topic: z.string().min(2).max(240),
  customNotes: z.string().max(500).optional(),
  aspectRatio: z.enum(['9:16', '16:9']).default('9:16'),
  sceneCount: z.number().int().min(2).max(10).default(4),
  targetDurationSeconds: z.number().int().min(10).max(180).default(30),
  preferredMotif: z.string().max(40).optional(),
  useSearchResearch: z.boolean().default(true),
  precomputedResearch: z
    .object({
      contextLines: z.array(z.string()).default([]),
      sources: z
        .array(
          z.object({
            title: z.string(),
            uri: z.string(),
          }),
        )
        .default([]),
    })
    .optional(),
});

const DescriptionRequestSchema = z.object({
  title: z.string().min(1).max(240),
  niche: z.string().max(120).default('General'),
  scenes: z
    .array(
      z.object({
        narration: z.string().max(600),
        captionText: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(12),
});

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().min(1).max(2000),
      }),
    )
    .min(1)
    .max(24),
  projectContext: z.object({
    title: z.string(),
    description: z.string().optional(),
    niche: z.string().optional(),
    aspectRatio: z.string(),
    totalDurationSeconds: z.number(),
    scenes: z.array(
      z.object({
        sceneNumber: z.number(),
        motif: z.string(),
        durationSeconds: z.number(),
        narration: z.string(),
        captionText: z.string(),
        visualPrompt: z.string(),
      }),
    ),
  }),
});

const TtsRequestSchema = z.object({
  text: z.string().min(1).max(3000),
  provider: z
    .enum(['gemini', 'google-cloud-tts', 'openai', 'elevenlabs', 'n8n'])
    .default('gemini'),
  voiceName: z.string().min(1).max(80).default('Kore'),
  stylePrompt: z.string().max(200).optional(),
  speakingRate: z.number().min(0.6).max(1.8).default(1.0),
  binary: z.boolean().optional(),
});

const CompileJobSceneSchema = z
  .object({
    id: z.string(),
    sceneNumber: z.number(),
    narration: z.string(),
    captionText: z.string(),
    visualPrompt: z.string(),
    motif: z.string(),
    accentColor: z.string().optional(),
    customBackgroundUrl: z.string().optional(),
    durationSeconds: z.number(),
  })
  .passthrough();

const CompileJobRequestSchema = z
  .object({
    title: z.string().min(1).max(240),
    description: z.string().max(5000).default(''),
    tags: z.array(z.string()).default([]),
    scenes: z.array(CompileJobSceneSchema).min(1).max(16),
    aspectRatio: z.enum(['9:16', '16:9']).default('9:16'),
    captionStyle: z.enum(['kinetic', 'lower-third', 'minimal', 'off']).default('kinetic'),
    captionFontScale: z.number().min(0.6).max(1.6).default(1),
    ambientBedEnabled: z.boolean().default(false),
    speakingRate: z.number().min(0.6).max(1.8).default(1),
    exportQuality: z.enum(['standard', 'high']).default('high'),
    ttsProvider: z
      .enum(['gemini', 'webspeech', 'google-cloud-tts', 'openai', 'elevenlabs', 'n8n'])
      .default('gemini'),
    voiceName: z.string().max(120).default('Kore'),
    stylePrompt: z.string().max(240).default(''),
    needsTts: z.boolean().optional(),
    subscribeOutro: z
      .object({
        enabled: z.boolean(),
        channelName: z.string().max(120),
        subscriberCountLabel: z.string().max(80).optional(),
      })
      .optional(),
  })
  .passthrough();

const WorkflowJobRequestSchema = z
  .object({
    rule: z.object({ id: z.string(), name: z.string() }).passthrough(),
    settings: z.object({ ttsProvider: z.string(), voiceName: z.string() }).passthrough(),
    ytAccessToken: z.string().optional(),
    resume: z.boolean().optional(),
    checkpoint: z.any().optional(),
  })
  .passthrough();

class ServerHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // 1. Report available server-side TTS & Trend providers (no secrets returned)
  app.get('/api/providers', (_req, res) => {
    res.json({
      geminiReady: Boolean(process.env.GEMINI_API_KEY),
      googleTrendsReady: true,
      ttsProviders: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        webspeech: true,
        'google-cloud-tts': Boolean(process.env.GOOGLE_CLOUD_TTS_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
        elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
        n8n: Boolean(process.env.N8N_WEBHOOK_URL),
      },
    });
  });

  // 2. Fetch Live YouTube Shorts & Instagram Reels Viewing Trends (What People Watch Now)
  app.get('/api/trends', async (req, res) => {
    const geoRaw = typeof req.query.geo === 'string' ? req.query.geo.toUpperCase() : 'US';
    const geo = /^[A-Z]{2}$/.test(geoRaw) ? geoRaw : 'US';
    const platformRaw = typeof req.query.platform === 'string' ? req.query.platform : 'all';
    const platform: 'all' | 'youtube-shorts' | 'instagram-reels' =
      platformRaw === 'youtube-shorts' || platformRaw === 'instagram-reels' ? platformRaw : 'all';
    const ytToken = extractYouTubeBearerToken(req);

    try {
      const collected: GoogleTrendItem[] = [];

      // If user is signed in with YouTube & wants YouTube Shorts (or All), pull real trending YouTube videos/Shorts
      if (ytToken && platform !== 'instagram-reels') {
        const ytItems = await fetchYouTubeApiShortsTrends({ token: ytToken, geo });
        collected.push(...ytItems);
      }

      // Grounded discovery specifically for viral YouTube Shorts & Instagram Reels viewing topics (NOT Google Search queries)
      if (process.env.GEMINI_API_KEY) {
        const grounded = await fetchShortsAndReelsTrendsViaGrounding({
          geo,
          platform,
          count: 10,
        });
        for (const item of grounded) {
          if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
            collected.push(item);
          }
        }
      }

      // Public YouTube Shorts fallback if needed
      if (collected.length < 4 && platform !== 'instagram-reels') {
        const pubShorts = await fetchPublicYouTubeShorts('viral facts explained', 8);
        for (const item of pubShorts) {
          if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
            collected.push(item);
          }
        }
      }

      // Shorts & Reels creator-culture news RSS fallback
      if (collected.length < 4) {
        const socialQuery =
          platform === 'instagram-reels'
            ? '"Instagram Reels" viral trend'
            : '"YouTube Shorts" OR "Instagram Reels" viral trend';
        const rssItems = await fetchLiveNewsRss(socialQuery, 8);
        rssItems.forEach((it) => {
          collected.push({
            ...it,
            platform: platform === 'instagram-reels' ? 'instagram-reels' : 'both',
            origin: platform === 'instagram-reels' ? 'instagram-reels' : 'shorts-reels',
            traffic:
              platform === 'instagram-reels'
                ? 'Instagram Reels · Trending'
                : 'Shorts & Reels · Trending',
          });
        });
      }

      if (collected.length === 0) {
        throw new Error('Unable to retrieve YouTube Shorts or Instagram Reels trends right now.');
      }

      res.json({
        geo,
        platform,
        source: 'YouTube Shorts & Instagram Reels Viewer Trends',
        trends: collected.slice(0, 14),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Shorts & Reels trends',
      });
    }
  });

const ttsAudioCache = new Map<string, { mimeType: string; audioBase64: string; modelUsed: string }>();

const ALL_MOTIF_IDS_PROMPT = BACKGROUND_CATALOG.map((b) => b.id).join(', ');

function normalizeMotif(motif: string | undefined, text: string, preferred?: string): string {
  if (preferred && preferred !== 'auto' && VALID_MOTIF_SET.has(preferred)) {
    return preferred;
  }
  const clean = (motif || '').trim().toLowerCase();
  if (VALID_MOTIF_SET.has(clean)) return clean;
  return matchBestMotifForText(text);
}

function safeParseGeminiJson<T>(rawText: string, expectedType: 'object' | 'array'): T {
  const trimmed = (rawText || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let candidate = fenced?.[1] ? fenced[1].trim() : trimmed;

  const openChar = expectedType === 'array' ? '[' : '{';
  const closeChar = expectedType === 'array' ? ']' : '}';
  const startIdx = candidate.indexOf(openChar);
  const endIdx = candidate.lastIndexOf(closeChar);
  if (startIdx >= 0 && endIdx > startIdx) {
    candidate = candidate.slice(startIdx, endIdx + 1);
  }

  return JSON.parse(candidate) as T;
}

function formatUpstreamError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Not raw JSON
  }
  return raw;
}

async function fetchLiveNewsRss(query: string, limit = 5): Promise<GoogleTrendItem[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'AutoTube-Studio/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return [];
    const xml = await r.text();
    const matches = xml.match(/<item>([\s\S]*?)<\/item>/gi) ?? [];
    return matches
      .slice(0, limit)
      .map((rawItem, idx) => {
        const title = extractTag(rawItem, 'title');
        const link = extractTag(rawItem, 'link');
        const pubDate = extractTag(rawItem, 'pubDate');
        const source = extractTag(rawItem, 'source') || 'Google News';
        const cleanTitle = title.replace(/\s+-\s+[^-]+$/, '').trim() || title;
        return {
          id: `gn_${Date.now()}_${idx}`,
          title: cleanTitle.slice(0, 80),
          headline: title,
          traffic: 'Google News Live',
          publishedAt: pubDate || new Date().toUTCString(),
          sourceName: source,
          sourceUrl: link || 'https://news.google.com',
          origin: 'google-search' as const,
        };
      })
      .filter((item) => Boolean(item.title));
  } catch {
    return [];
  }
}

async function fetchWebFactsForTopic(topic: string): Promise<{
  contextLines: string[];
  sources: Array<{ title: string; uri: string }>;
}> {
  const contextLines: string[] = [];
  const sources: Array<{ title: string; uri: string }> = [];

  const [wikiRes, newsItems] = await Promise.all([
    fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        topic,
      )}&format=json&srlimit=3`,
      {
        headers: { 'User-Agent': 'AutoTube-Studio/1.0' },
        signal: AbortSignal.timeout(5000),
      },
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null) as Promise<{
      query?: { search?: Array<{ title: string; snippet: string }> };
    } | null>,
    fetchLiveNewsRss(topic, 4),
  ]);

  const wikiHits = wikiRes?.query?.search ?? [];
  if (wikiHits.length > 0) {
    // Fetch concise summary of top Wikipedia hit
    const topTitle = wikiHits[0].title;
    try {
      const sumRes = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          topTitle.replace(/\s+/g, '_'),
        )}`,
        {
          headers: { 'User-Agent': 'AutoTube-Studio/1.0' },
          signal: AbortSignal.timeout(4500),
        },
      );
      if (sumRes.ok) {
        const sumData = (await sumRes.json()) as {
          title?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        if (sumData.extract) {
          contextLines.push(`Wikipedia (${sumData.title || topTitle}): ${sumData.extract}`);
        }
        if (sumData.content_urls?.desktop?.page) {
          sources.push({
            title: `Wikipedia: ${sumData.title || topTitle}`,
            uri: sumData.content_urls.desktop.page,
          });
        }
      }
    } catch {
      // Fall through to snippet
    }

    wikiHits.slice(0, 3).forEach((hit) => {
      const cleanSnippet = hit.snippet.replace(/<[^>]+>/g, '').trim();
      if (cleanSnippet) {
        contextLines.push(`Encyclopedia Note (${hit.title}): ${cleanSnippet}`);
      }
      const wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}`;
      if (!sources.some((s) => s.uri === wikiUrl)) {
        sources.push({ title: `Wikipedia: ${hit.title}`, uri: wikiUrl });
      }
    });
  }

  for (const item of newsItems) {
    contextLines.push(`Recent Report (${item.sourceName}): ${item.headline}`);
    if (item.sourceUrl && !sources.some((s) => s.uri === item.sourceUrl)) {
      sources.push({ title: `${item.sourceName}: ${item.title}`, uri: item.sourceUrl });
    }
  }

  return { contextLines: contextLines.slice(0, 7), sources: sources.slice(0, 5) };
}

function isRetryableStatus(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('408') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    /timeout|fetch|socket|reset|ECONN/i.test(msg)
  );
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateTextWithRetryAndFallback(params: {
  contents: string;
  systemInstruction: string;
  tools?: Array<{ googleSearch: Record<string, never> }>;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  preferFastModel?: boolean;
}) {
  const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel; delayMs: number }> =
    params.preferFastModel
      ? [
          { model: 'gemini-3.1-flash-lite', delayMs: 0 },
          { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 200 },
          { model: 'gemini-3.1-flash-lite', delayMs: 500 },
          { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 900 },
        ]
      : [
          { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
          { model: 'gemini-3.1-flash-lite', delayMs: 200 },
          { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 600 },
          { model: 'gemini-3.1-flash-lite', delayMs: 1000 },
        ];

  let lastError: unknown;
  for (const step of attempts) {
    if (step.delayMs > 0) await sleep(step.delayMs);
    try {
      return await Promise.race([
        ai.models.generateContent({
          model: step.model,
          contents: params.contents,
          config: {
            ...(step.thinkingLevel ? { thinkingConfig: { thinkingLevel: step.thinkingLevel } } : {}),
            systemInstruction: params.systemInstruction,
            ...(params.tools ? { tools: params.tools } : {}),
            ...(params.responseMimeType ? { responseMimeType: params.responseMimeType } : {}),
            ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${step.model} timeout (504)`)), 11000),
        ),
      ]);
    } catch (err) {
      lastError = err;
      if (!isRetryableStatus(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

  async function fetchShortsAndReelsTrendsViaGrounding(params: {
    geo: string;
    niche?: string;
    platform: 'all' | 'youtube-shorts' | 'instagram-reels';
    count?: number;
  }): Promise<GoogleTrendItem[]> {
    if (!process.env.GEMINI_API_KEY) return [];
    const targetCount = params.count ?? 8;
    const platformFocus =
      params.platform === 'youtube-shorts'
        ? 'YouTube Shorts'
        : params.platform === 'instagram-reels'
          ? 'Instagram Reels'
          : 'YouTube Shorts and Instagram Reels';
    const nicheClause = params.niche ? ` in the "${params.niche}" niche` : ' across popular categories';

    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Find ${targetCount} viral video concepts, formats, and engaging stories that audiences are actively WATCHING and REPLAYING right now on ${platformFocus}${nicheClause} (Region: ${params.geo}).
CRITICAL:
- Do NOT return Google Search keyword trends or dry search-query news headlines.
- Return topics built for 15–60 second vertical Shorts/Reels viewers (what people love watching on Shorts/Reels feeds: mind-blowing facts, visual tech/AI demos, psychology hooks, surprising money/history stories, viral product/engineering breakdowns, trending Reels edits).
Return ONLY a valid JSON array of ${targetCount} objects with exact keys:
- "title": catchy Short/Reel video topic title (max 70 chars)
- "headline": 1-sentence hook explaining why viewers watch & replay this on Shorts/Reels
- "platform": "youtube-shorts" | "instagram-reels" | "both"
- "traffic": short label like "YouTube Shorts · Viral Views" or "Instagram Reels · High Retention"`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are a viral short-form video strategist specializing in YouTube Shorts and Instagram Reels audience retention. Return strict JSON array grounded in real current Shorts/Reels viewer trends.',
            tools: [{ googleSearch: {} }],
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Shorts trend grounding timeout')), 8500),
        ),
      ]);

      const parsed = safeParseGeminiJson<
        Array<{
          title: string;
          headline: string;
          platform?: string;
          traffic?: string;
        }>
      >(response.text ?? '[]', 'array');

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const webSources = chunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri));

      return parsed
        .slice(0, targetCount)
        .filter((item) => Boolean(item?.title))
        .map((item, idx) => {
          const pNorm: 'youtube-shorts' | 'instagram-reels' | 'both' =
            item.platform === 'youtube-shorts' || params.platform === 'youtube-shorts'
              ? 'youtube-shorts'
              : item.platform === 'instagram-reels' || params.platform === 'instagram-reels'
                ? 'instagram-reels'
                : 'both';
          const origin: 'youtube-shorts' | 'instagram-reels' | 'shorts-reels' =
            pNorm === 'youtube-shorts'
              ? 'youtube-shorts'
              : pNorm === 'instagram-reels'
                ? 'instagram-reels'
                : 'shorts-reels';
          const defaultSourceLabel =
            pNorm === 'youtube-shorts'
              ? 'YouTube Shorts'
              : pNorm === 'instagram-reels'
                ? 'Instagram Reels'
                : 'Shorts & Reels';
          return {
            id: `sr_${Date.now()}_${idx}`,
            title: item.title.trim().slice(0, 80),
            headline: (item.headline || '').trim(),
            traffic:
              item.traffic ||
              (pNorm === 'instagram-reels'
                ? 'Instagram Reels · Trending'
                : pNorm === 'youtube-shorts'
                  ? 'YouTube Shorts · High Views'
                  : 'Shorts & Reels · Viral'),
            publishedAt: new Date().toUTCString(),
            sourceName: webSources[idx]?.title || defaultSourceLabel,
            sourceUrl:
              webSources[idx]?.uri ||
              (pNorm === 'instagram-reels'
                ? 'https://www.instagram.com/reels/'
                : 'https://www.youtube.com/shorts'),
            platform: pNorm,
            origin,
          };
        });
    } catch {
      return [];
    }
  }

  // 3. Niche-Filtered YouTube Shorts & Instagram Reels Trend Search
  app.post('/api/trends/niche', async (req, res) => {
    const niche = typeof req.body?.niche === 'string' ? req.body.niche.trim() : '';
    const geoRaw = typeof req.body?.geo === 'string' ? req.body.geo.toUpperCase() : 'US';
    const geo = /^[A-Z]{2}$/.test(geoRaw) ? geoRaw : 'US';
    const platformRaw = typeof req.body?.platform === 'string' ? req.body.platform : 'all';
    const platform: 'all' | 'youtube-shorts' | 'instagram-reels' =
      platformRaw === 'youtube-shorts' || platformRaw === 'instagram-reels' ? platformRaw : 'all';
    const ytToken = extractYouTubeBearerToken(req);

    if (!niche || niche.length < 2) {
      return res.status(400).json({ error: 'Provide a valid niche keyword.' });
    }

    try {
      const collected: GoogleTrendItem[] = [];

      if (ytToken && platform !== 'instagram-reels') {
        const ytItems = await fetchYouTubeApiShortsTrends({ token: ytToken, geo, niche });
        collected.push(...ytItems);
      }

      if (process.env.GEMINI_API_KEY) {
        const grounded = await fetchShortsAndReelsTrendsViaGrounding({
          geo,
          niche,
          platform,
          count: 8,
        });
        for (const item of grounded) {
          if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
            collected.push(item);
          }
        }
      }

      if (collected.length < 4 && platform !== 'instagram-reels') {
        const pubShorts = await fetchPublicYouTubeShorts(niche, 8);
        for (const item of pubShorts) {
          if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
            collected.push(item);
          }
        }
      }

      if (collected.length < 3) {
        const newsTrends = await fetchLiveNewsRss(
          `"${niche}" ("YouTube Shorts" OR "Instagram Reels" OR "viral video")`,
          6,
        );
        for (const item of newsTrends) {
          collected.push({
            ...item,
            platform: platform === 'instagram-reels' ? 'instagram-reels' : 'both',
            origin: platform === 'instagram-reels' ? 'instagram-reels' : 'shorts-reels',
            traffic:
              platform === 'instagram-reels'
                ? 'Instagram Reels · Niche Trend'
                : 'Shorts & Reels · Niche Trend',
          });
        }
      }

      if (collected.length === 0) {
        throw new Error('No YouTube Shorts or Instagram Reels trends could be retrieved right now.');
      }

      return res.json({
        niche,
        platform,
        source: 'YouTube Shorts & Instagram Reels Trends',
        trends: collected.slice(0, 12),
      });
    } catch (err) {
      res.status(502).json({
        error: formatUpstreamError(err, 'Failed to search Shorts & Reels trends'),
      });
    }
  });

  // Shared server functions used by both REST routes and Background Job Engine
  async function generateScriptForTopicOnServer(params: {
    kind: 'trend' | 'custom';
    topic: string;
    niche: string;
    headline?: string;
    sourceUrl?: string;
    customNotes?: string;
    aspectRatio: '9:16' | '16:9';
    sceneCount: number;
    targetDurationSeconds: number;
    preferredMotif?: string;
    useSearchResearch: boolean;
    precomputedResearch?: {
      contextLines: string[];
      sources: Array<{ title: string; uri: string }>;
    };
  }) {
    if (!process.env.GEMINI_API_KEY) {
      throw new ServerHttpError(400, 'GEMINI_API_KEY is missing in Settings > Secrets.');
    }

    const wordsPerScene = Math.max(
      10,
      Math.min(
        36,
        Math.round((params.targetDurationSeconds / Math.max(2, params.sceneCount)) * 2.4),
      ),
    );

    if (params.kind === 'trend' && !params.useSearchResearch) {
      const response = await generateTextWithRetryAndFallback({
        contents: `Write an engaging, informative ${params.sceneCount}-scene spoken English YouTube ${
          params.aspectRatio === '9:16' ? 'Short' : 'video'
        } script diving straight into "${params.topic}" (Category: ${params.niche}).
${params.headline ? `Reference facts: ${params.headline}` : ''}
Target total duration: ~${params.targetDurationSeconds} seconds across ${params.sceneCount} scenes (~${wordsPerScene} words per scene).

Strict Content Rules:
- Dive directly into explaining "${params.topic}" in concrete detail across all ${params.sceneCount} scenes: what happened or how it works, key facts or mechanics, real-world impact, and a strong concluding insight about "${params.topic}" itself.
- NEVER mention "trending", "going viral", "breaking news", "search volume", "Google Trends", "people are searching", "sparking discussion", "stay tuned", or "until more details are confirmed".
- Each scene's "narration" must be natural, vivid spoken English (~${wordsPerScene} words, zero brackets or sound effects).
- "captionText" should be a punchy 4 to 7 word summary of that scene.
- "visualPrompt" must describe specific animated visual imagery matching "${params.topic}".
- "motif" MUST be the exact best-fitting ID for each scene from this 180-theme catalog: ${ALL_MOTIF_IDS_PROMPT}.`,
        systemInstruction:
          'You are an expert documentary YouTube scriptwriter. Focus 100% on explaining the subject matter deeply and engagingly from the first word to the final word, with zero meta-commentary about trends or searches.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sceneNumber: { type: Type.INTEGER },
                  narration: { type: Type.STRING },
                  captionText: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  motif: { type: Type.STRING },
                },
                required: ['sceneNumber', 'narration', 'captionText', 'visualPrompt', 'motif'],
              },
            },
          },
          required: ['title', 'description', 'tags', 'scenes'],
        },
        preferFastModel: true,
      });

      const data = safeParseGeminiJson<{
        title?: string;
        description?: string;
        tags?: string[];
        scenes?: Array<{
          sceneNumber?: number;
          narration?: string;
          captionText?: string;
          visualPrompt?: string;
          motif?: string;
        }>;
      }>(response.text ?? '{}', 'object');

      const cleanScenes = (Array.isArray(data.scenes) ? data.scenes : [])
        .filter((s) => Boolean(s && typeof s.narration === 'string' && s.narration.trim().length > 0))
        .map((s, idx) => {
          const narration = (s.narration || '').trim();
          const visualPrompt = (
            s.visualPrompt || `Animated background illustrating ${params.topic}`
          ).trim();
          return {
            sceneNumber: Number(s.sceneNumber) || idx + 1,
            narration,
            captionText: (s.captionText || narration.split(/\s+/).slice(0, 6).join(' ')).trim(),
            visualPrompt,
            motif: normalizeMotif(
              s.motif,
              `${params.topic} ${visualPrompt} ${narration}`,
              params.preferredMotif,
            ),
          };
        });

      if (cleanScenes.length === 0) {
        throw new Error('Script model returned zero valid scenes.');
      }

      return {
        title: (data.title || params.topic).trim(),
        description: (data.description || `Explainer exploring ${params.topic}.`).trim(),
        tags:
          Array.isArray(data.tags) && data.tags.length > 0
            ? data.tags
            : [params.niche || 'facts', 'shorts'],
        researchedFacts: [] as string[],
        scenes: cleanScenes,
        sources: [] as Array<{ title: string; uri: string }>,
      };
    }

    const webResearch = params.precomputedResearch
      ? params.precomputedResearch
      : params.useSearchResearch
        ? await fetchWebFactsForTopic(params.topic)
        : { contextLines: [], sources: [] };

    const researchContextBlock =
      webResearch.contextLines.length > 0
        ? `\nVerified Web Research Findings for "${params.topic}":\n${webResearch.contextLines
            .map((line) => `- ${line}`)
            .join('\n')}`
        : '';

    const promptContent = `Research real, accurate facts about "${params.topic}" and write a detailed ${params.sceneCount}-scene YouTube ${
      params.aspectRatio === '9:16' ? 'Short' : 'video'
    } script explaining it clearly.
${params.customNotes ? `Additional creator instructions: ${params.customNotes}` : ''}
${researchContextBlock}
Target duration: ~${params.targetDurationSeconds} seconds across ${params.sceneCount} scenes (~${wordsPerScene} spoken words per scene).
${
  params.preferredMotif && params.preferredMotif !== 'auto'
    ? `Preferred background motif: "${params.preferredMotif}".`
    : `Choose the best matching motif ID per scene from this 180-theme catalog: ${ALL_MOTIF_IDS_PROMPT}.`
}

Strict Rules:
- Explain "${params.topic}" in depth using concrete facts, numbers, mechanisms, history, or real-world examples.
- NEVER mention "trending", "going viral", "breaking news", "search volume", "people are searching", or "stay tuned for updates".
- Return ONLY a valid JSON object (no markdown commentary) with exact keys:
{
  "title": "Compelling YouTube title",
  "description": "2-paragraph SEO YouTube description summarizing key facts + hashtags",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],
  "researchedFacts": ["concise verified fact 1", "concise verified fact 2", "concise verified fact 3"],
  "scenes": [
    {
      "sceneNumber": 1,
      "narration": "Natural spoken English narration (~${wordsPerScene} words, zero brackets)",
      "captionText": "Punchy 4-7 word on-screen summary",
      "visualPrompt": "Specific animated scene imagery matching this fact",
      "motif": "exact matching theme ID from the catalog"
    }
  ]
}`;

    const systemInstruction =
      'You are an investigative documentary YouTube scriptwriter. Research verified facts and explain the user’s topic thoroughly in valid JSON.';

    const customTopicSchema = {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        researchedFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
        scenes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              narration: { type: Type.STRING },
              captionText: { type: Type.STRING },
              visualPrompt: { type: Type.STRING },
              motif: { type: Type.STRING },
            },
            required: ['sceneNumber', 'narration', 'captionText', 'visualPrompt', 'motif'],
          },
        },
      },
      required: ['title', 'description', 'tags', 'researchedFacts', 'scenes'],
    };

    const shouldUseGoogleSearchTool =
      params.useSearchResearch && webResearch.contextLines.length < 2;

    let response;
    if (shouldUseGoogleSearchTool) {
      try {
        response = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: promptContent,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction,
              tools: [{ googleSearch: {} }],
            },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Google Search Grounding timeout')), 8000),
          ),
        ]);
      } catch {
        response = await generateTextWithRetryAndFallback({
          contents: promptContent,
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: customTopicSchema,
          preferFastModel: true,
        });
      }
    } else {
      response = await generateTextWithRetryAndFallback({
        contents: promptContent,
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: customTopicSchema,
        preferFastModel: true,
      });
    }

    const rawScript = safeParseGeminiJson<{
      title?: string;
      description?: string;
      tags?: string[];
      researchedFacts?: string[];
      scenes?: Array<{
        sceneNumber?: number;
        narration?: string;
        captionText?: string;
        visualPrompt?: string;
        motif?: string;
      }>;
    }>(response.text ?? '{}', 'object');

    const sanitizedScenes = (Array.isArray(rawScript.scenes) ? rawScript.scenes : [])
      .filter((s) => Boolean(s && typeof s.narration === 'string' && s.narration.trim().length > 0))
      .map((s, idx) => {
        const narration = (s.narration || '').trim();
        const visualPrompt = (
          s.visualPrompt || `Animated scene illustrating ${params.topic}`
        ).trim();
        return {
          sceneNumber: Number(s.sceneNumber) || idx + 1,
          narration,
          captionText: (s.captionText || narration.split(/\s+/).slice(0, 6).join(' ')).trim(),
          visualPrompt,
          motif: normalizeMotif(
            s.motif,
            `${params.topic} ${visualPrompt} ${narration}`,
            params.preferredMotif,
          ),
        };
      });

    if (sanitizedScenes.length === 0) {
      throw new Error('Custom topic script returned no valid scenes.');
    }

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const groundedSources = chunks
      .map((c) => c.web)
      .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
      .slice(0, 5)
      .map((w) => ({ title: w.title || w.uri, uri: w.uri }));

    const mergedSources = [...groundedSources];
    for (const s of webResearch.sources) {
      if (mergedSources.length >= 5) break;
      if (!mergedSources.some((m) => m.uri === s.uri)) {
        mergedSources.push(s);
      }
    }

    return {
      title: (rawScript.title || params.topic).trim(),
      description: (
        rawScript.description || `Fact-checked explainer exploring ${params.topic}.`
      ).trim(),
      tags:
        Array.isArray(rawScript.tags) && rawScript.tags.length > 0
          ? rawScript.tags
          : ['facts', 'shorts'],
      researchedFacts: Array.isArray(rawScript.researchedFacts)
        ? rawScript.researchedFacts
        : [],
      scenes: sanitizedScenes,
      sources: mergedSources,
    };
  }

  async function generateDescriptionOnServer(params: {
    title: string;
    niche: string;
    scenes: Array<{ narration: string }>;
  }) {
    if (!process.env.GEMINI_API_KEY) {
      throw new ServerHttpError(400, 'GEMINI_API_KEY is missing in Settings > Secrets.');
    }
    const narrationSummary = params.scenes
      .map((s, idx) => `Scene ${idx + 1}: ${s.narration}`)
      .join('\n');

    const response = await generateTextWithRetryAndFallback({
      contents: `Write an engaging, SEO-friendly YouTube video description and relevant tags for this video:
Title: "${params.title}"
Topic/Category: ${params.niche}
Script scenes:
${narrationSummary}

Rules:
- Summarize what the viewer learns clearly in 2 short paragraphs + 3 concise bullet takeaways + 4-6 relevant hashtags at the bottom.
- Focus strictly on the subject matter itself. Do NOT mention "trending", "Google Trends", "search volume", or "stay tuned for updates".
- Return JSON with "description" (string) and "tags" (array of 5-8 strings without #).`,
      systemInstruction:
        'You are a YouTube channel producer writing clear, high-CTR, accurate video descriptions.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['description', 'tags'],
      },
      preferFastModel: true,
    });

    const data = safeParseGeminiJson<{
      description?: string;
      tags?: string[];
    }>(response.text ?? '{}', 'object');

    return {
      description: (data.description || `${params.title} — ${params.niche}`).trim(),
      tags: Array.isArray(data.tags) ? data.tags : [],
    };
  }

  async function discoverWorkflowTrendsOnServer(params: {
    niche: string;
    geo: string;
    ytToken?: string;
    minCount: number;
  }) {
    const collected: GoogleTrendItem[] = [];
    if (params.ytToken) {
      const ytItems = await fetchYouTubeApiShortsTrends({
        token: params.ytToken,
        geo: params.geo,
        niche: params.niche,
      });
      collected.push(...ytItems);
    }
    if (process.env.GEMINI_API_KEY) {
      const grounded = await fetchShortsAndReelsTrendsViaGrounding({
        geo: params.geo,
        niche: params.niche,
        platform: 'all',
        count: Math.max(8, params.minCount),
      });
      for (const item of grounded) {
        if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
          collected.push(item);
        }
      }
    }
    if (collected.length < params.minCount) {
      const pubShorts = await fetchPublicYouTubeShorts(params.niche, Math.max(8, params.minCount));
      for (const item of pubShorts) {
        if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
          collected.push(item);
        }
      }
    }
    if (collected.length < params.minCount) {
      const newsTrends = await fetchLiveNewsRss(
        `"${params.niche}" ("YouTube Shorts" OR "Instagram Reels" OR "viral video")`,
        8,
      );
      for (const item of newsTrends) {
        if (!collected.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
          collected.push(item);
        }
      }
    }
    return collected.map((c) => ({
      title: c.title,
      headline: c.headline,
      sourceUrl: c.sourceUrl,
    }));
  }

  async function synthesizeTtsOnServer(params: {
    text: string;
    provider: 'gemini' | 'google-cloud-tts' | 'openai' | 'elevenlabs' | 'n8n';
    voiceName: string;
    stylePrompt?: string;
    speakingRate: number;
  }): Promise<{
    provider: string;
    voiceName: string;
    mimeType: string;
    audioBase64: string;
  }> {
    const { text, provider, voiceName, stylePrompt, speakingRate } = params;

    if (provider === 'gemini') {
      if (!process.env.GEMINI_API_KEY) {
        throw new ServerHttpError(400, 'GEMINI_API_KEY is not configured on the server.');
      }

      const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(voiceName)
        ? voiceName
        : 'Kore';
      const resolvedStyle = stylePrompt?.trim() || 'Clear, natural English YouTube narrator';
      const cacheKey = `gemini:${safeVoice}:${resolvedStyle}:${text}`;
      const cached = ttsAudioCache.get(cacheKey);
      if (cached) {
        return {
          provider: 'gemini',
          voiceName: safeVoice,
          mimeType: cached.mimeType,
          audioBase64: cached.audioBase64,
        };
      }

      const ttsAttempts: Array<{ model: string; delayMs: number }> = [
        { model: 'gemini-3.8-flash-lite-tts', delayMs: 0 },
        { model: 'gemini-3.8-flash-tts', delayMs: 250 },
        { model: 'gemini-3.8-flash-lite-tts', delayMs: 700 },
        { model: 'gemini-3.8-flash-tts', delayMs: 1100 },
      ];
      const dailyExhaustedModels = new Set<string>();
      let base64Audio: string | undefined;
      let mimeType = 'audio/wav';
      let modelUsed = ttsAttempts[0].model;
      let lastTtsErr: unknown;

      for (const step of ttsAttempts) {
        if (dailyExhaustedModels.has(step.model)) continue;
        if (step.delayMs > 0) await sleep(step.delayMs);
        try {
          const response = await Promise.race([
            ttsAi.models.generateContent({
              model: step.model,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text,
                      speechMetadata: {
                        style: resolvedStyle,
                      },
                    },
                  ],
                },
              ],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: safeVoice },
                  },
                },
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('TTS upstream timeout (503)')), 24000),
            ),
          ]);

          const part = response.candidates?.[0]?.content?.parts?.[0];
          base64Audio = part?.inlineData?.data;
          mimeType = part?.inlineData?.mimeType || 'audio/wav';
          modelUsed = step.model;
          if (base64Audio) break;
        } catch (err) {
          lastTtsErr = err;
          const msg = err instanceof Error ? err.message : '';
          if (/PerDay|FreeTier|RESOURCE_EXHAUSTED|429/i.test(msg)) {
            dailyExhaustedModels.add(step.model);
            continue;
          }
          if (!isRetryableStatus(err) && !/timeout|fetch|socket|reset|ECONN/i.test(msg)) {
            throw err;
          }
        }
      }

      if (!base64Audio) {
        throw lastTtsErr instanceof Error
          ? lastTtsErr
          : new Error('Gemini TTS returned no audio payload.');
      }

      if (ttsAudioCache.size > 40) {
        const oldestKey = ttsAudioCache.keys().next().value;
        if (oldestKey) ttsAudioCache.delete(oldestKey);
      }
      ttsAudioCache.set(cacheKey, { mimeType, audioBase64: base64Audio, modelUsed });

      return {
        provider: 'gemini',
        voiceName: safeVoice,
        mimeType,
        audioBase64: base64Audio,
      };
    }

    if (provider === 'google-cloud-tts') {
      const apiKey = process.env.GOOGLE_CLOUD_TTS_API_KEY;
      if (!apiKey) {
        throw new ServerHttpError(
          400,
          'GOOGLE_CLOUD_TTS_API_KEY is not set in server environment variables.',
        );
      }

      const gRes = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text },
            voice: { languageCode: 'en-US', name: voiceName || 'en-US-Neural2-F' },
            audioConfig: { audioEncoding: 'MP3', speakingRate },
          }),
          signal: AbortSignal.timeout(25000),
        },
      );
      if (!gRes.ok) {
        throw new Error(`Google Cloud TTS error ${gRes.status}: ${await gRes.text()}`);
      }
      const gJson = (await gRes.json()) as { audioContent?: string };
      if (!gJson.audioContent) throw new Error('Google Cloud TTS returned empty audioContent');
      return {
        provider: 'google-cloud-tts',
        voiceName,
        mimeType: 'audio/mpeg',
        audioBase64: gJson.audioContent,
      };
    }

    if (provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new ServerHttpError(400, 'OPENAI_API_KEY is not set in server environment variables.');
      }
      const oRes = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          input: text,
          voice: voiceName || 'alloy',
          speed: speakingRate,
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!oRes.ok) {
        throw new Error(`OpenAI TTS error ${oRes.status}: ${await oRes.text()}`);
      }
      const buf = Buffer.from(await oRes.arrayBuffer());
      return {
        provider: 'openai',
        voiceName,
        mimeType: 'audio/mpeg',
        audioBase64: buf.toString('base64'),
      };
    }

    if (provider === 'elevenlabs') {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) {
        throw new ServerHttpError(
          400,
          'ELEVENLABS_API_KEY is not set in server environment variables.',
        );
      }
      const voiceId = voiceName || '21m00Tcm4TlvDq8ikWAM';
      const eRes = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text,
            model_id: 'eleven_turbo_v2_5',
          }),
          signal: AbortSignal.timeout(25000),
        },
      );
      if (!eRes.ok) {
        throw new Error(`ElevenLabs error ${eRes.status}: ${await eRes.text()}`);
      }
      const buf = Buffer.from(await eRes.arrayBuffer());
      return {
        provider: 'elevenlabs',
        voiceName: voiceId,
        mimeType: 'audio/mpeg',
        audioBase64: buf.toString('base64'),
      };
    }

    if (provider === 'n8n') {
      const webhookUrl = process.env.N8N_WEBHOOK_URL;
      if (!webhookUrl) {
        throw new ServerHttpError(
          400,
          'N8N_WEBHOOK_URL is not set in server environment variables.',
        );
      }
      const nRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.N8N_WEBHOOK_SECRET
            ? { Authorization: `Bearer ${process.env.N8N_WEBHOOK_SECRET}` }
            : {}),
        },
        body: JSON.stringify({ text, voiceName, speakingRate }),
        signal: AbortSignal.timeout(30000),
      });
      if (!nRes.ok) {
        throw new Error(`n8n webhook returned HTTP ${nRes.status}`);
      }
      const ct = nRes.headers.get('content-type') || '';
      if (ct.includes('audio/')) {
        const buf = Buffer.from(await nRes.arrayBuffer());
        return {
          provider: 'n8n',
          voiceName,
          mimeType: ct.split(';')[0],
          audioBase64: buf.toString('base64'),
        };
      }
      const json = (await nRes.json()) as { audioContent?: string; audioBase64?: string };
      const b64 = json.audioContent || json.audioBase64;
      if (!b64) throw new Error('n8n response did not contain audioContent.');
      return {
        provider: 'n8n',
        voiceName,
        mimeType: 'audio/mpeg',
        audioBase64: b64,
      };
    }

    throw new ServerHttpError(400, `Unsupported TTS provider: ${provider}`);
  }

  // 4. Generate Synchronized English Script & Visual Prompts
  app.post('/api/script', async (req, res) => {
    const parsed = ScriptRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid script request payload' });
    }
    const { topic, niche, headlineContext, sourceUrl, aspectRatio, sceneCount, targetDurationSeconds } =
      parsed.data;

    try {
      const script = await generateScriptForTopicOnServer({
        kind: 'trend',
        topic,
        niche,
        headline: headlineContext,
        sourceUrl,
        aspectRatio,
        sceneCount,
        targetDurationSeconds: targetDurationSeconds || 30,
        useSearchResearch: false,
      });

      res.json({
        script: {
          title: script.title,
          description: script.description,
          tags: script.tags,
          scenes: script.scenes,
        },
      });
    } catch (err) {
      const status = err instanceof ServerHttpError ? err.status : 502;
      res.status(status).json({
        error: formatUpstreamError(err, 'Script generation failed'),
      });
    }
  });

  // 4.0 Standalone Verified Fact Research Endpoint (Wikipedia + Google News RSS)
  app.post('/api/research-facts', async (req, res) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    if (topic.length < 2) {
      return res.status(400).json({ error: 'Provide a valid topic to research.' });
    }
    try {
      const research = await fetchWebFactsForTopic(topic);
      res.json({
        topic,
        contextLines: research.contextLines,
        sources: research.sources,
      });
    } catch (err) {
      res.status(502).json({
        error: formatUpstreamError(err, 'Fact research failed'),
      });
    }
  });

  // 4a. Custom Topic Research & Fact-Grounded Video Script (Google Search + Wikipedia/News Grounding)
  app.post('/api/custom-topic', async (req, res) => {
    const parsed = CustomTopicRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid topic (at least 2 characters).' });
    }

    const {
      topic,
      customNotes,
      aspectRatio,
      sceneCount,
      targetDurationSeconds,
      preferredMotif,
      useSearchResearch,
      precomputedResearch,
    } = parsed.data;

    try {
      const out = await generateScriptForTopicOnServer({
        kind: 'custom',
        topic,
        niche: 'General',
        customNotes,
        aspectRatio,
        sceneCount,
        targetDurationSeconds,
        preferredMotif,
        useSearchResearch,
        precomputedResearch,
      });

      res.json({
        script: {
          title: out.title,
          description: out.description,
          tags: out.tags,
          researchedFacts: out.researchedFacts,
          scenes: out.scenes,
        },
        sources: out.sources,
      });
    } catch (err) {
      const status = err instanceof ServerHttpError ? err.status : 502;
      res.status(status).json({
        error: formatUpstreamError(err, 'Custom topic research failed'),
      });
    }
  });

  // 4b. AI-Generated YouTube Description & Tags
  app.post('/api/description', async (req, res) => {
    const parsed = DescriptionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid description request payload' });
    }

    try {
      const out = await generateDescriptionOnServer(parsed.data);
      res.json(out);
    } catch (err) {
      const status = err instanceof ServerHttpError ? err.status : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'AI description generation failed',
      });
    }
  });

  // 4c. AI Video Producer Assistant Chat Bot
  app.post('/api/chat', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid chat request payload' });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(400).json({ error: 'GEMINI_API_KEY is missing in Settings > Secrets.' });
    }

    const { messages, projectContext } = parsed.data;
    const sceneOverview = projectContext.scenes
      .map(
        (s) =>
          `Scene ${s.sceneNumber} (${s.durationSeconds.toFixed(1)}s, motif=${s.motif}): "${s.narration}" | Caption: "${s.captionText}" | Visual: "${s.visualPrompt}"`,
      )
      .join('\n');

    const transcript = messages
      .map((m) => `${m.role === 'user' ? 'Creator' : 'Assistant'}: ${m.text}`)
      .join('\n');

    try {
      const response = await generateTextWithRetryAndFallback({
        contents: `Current Video Project State:
Title: "${projectContext.title}"
Description: "${projectContext.description || '(empty)'}"
Format: ${projectContext.aspectRatio} | Total Duration: ${projectContext.totalDurationSeconds.toFixed(1)}s
Scenes:
${sceneOverview}

Conversation:
${transcript}

Respond helpfully as an expert YouTube script, pacing, and visual coach.
If the creator asks you to rewrite the title, write/improve the description, add a new scene, or edit a specific scene, include a "patch" object in the JSON so the creator can apply it in one click. Otherwise omit "patch" or keep only "reply".
Valid motifs (choose the exact ID most relevant to the scene subject): ${ALL_MOTIF_IDS_PROMPT}.`,
        systemInstruction:
          'You are an expert YouTube Video Producer Assistant built inside AutoTube Studio. Give practical, specific advice grounded in the creator’s current scenes, pacing, hooks, visuals, and descriptions.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            patch: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                addScene: {
                  type: Type.OBJECT,
                  properties: {
                    narration: { type: Type.STRING },
                    captionText: { type: Type.STRING },
                    visualPrompt: { type: Type.STRING },
                    motif: { type: Type.STRING },
                    durationSeconds: { type: Type.NUMBER },
                  },
                },
                updateSceneIndex: { type: Type.INTEGER },
                updateScene: {
                  type: Type.OBJECT,
                  properties: {
                    narration: { type: Type.STRING },
                    captionText: { type: Type.STRING },
                    visualPrompt: { type: Type.STRING },
                    motif: { type: Type.STRING },
                  },
                },
              },
            },
          },
          required: ['reply'],
        },
        preferFastModel: true,
      });

      const data = safeParseGeminiJson<{
        reply?: string;
        patch?: {
          addScene?: { motif?: string; narration?: string; visualPrompt?: string };
          updateScene?: { motif?: string; narration?: string; visualPrompt?: string };
          [key: string]: unknown;
        };
      }>(response.text ?? '{}', 'object');

      if (data.patch?.addScene) {
        data.patch.addScene.motif = normalizeMotif(
          data.patch.addScene.motif,
          `${projectContext.title} ${data.patch.addScene.visualPrompt || ''} ${data.patch.addScene.narration || ''}`,
        );
      }
      if (data.patch?.updateScene?.motif) {
        data.patch.updateScene.motif = normalizeMotif(
          data.patch.updateScene.motif,
          `${projectContext.title} ${data.patch.updateScene.visualPrompt || ''} ${data.patch.updateScene.narration || ''}`,
        );
      }

      res.json({
        reply: data.reply || 'Here is an idea for your video.',
        patch: data.patch,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI assistant chat failed',
      });
    }
  });

  // 5. Real English Text-to-Speech Endpoint (Multi-Provider, Binary WAV/MP3 + JSON compatible)
  app.post('/api/tts', async (req, res) => {
    const parsed = TtsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid TTS request payload' });
    }

    const { text, provider, voiceName, stylePrompt, speakingRate, binary } = parsed.data;
    const wantsBinary = Boolean(binary || req.query.format === 'binary');

    try {
      const payload = await synthesizeTtsOnServer({
        text,
        provider,
        voiceName,
        stylePrompt,
        speakingRate,
      });
      if (wantsBinary) {
        const buf = Buffer.from(payload.audioBase64, 'base64');
        res.setHeader('Content-Type', payload.mimeType || 'audio/wav');
        res.setHeader('Content-Length', String(buf.length));
        return res.send(buf);
      }
      return res.json(payload);
    } catch (err) {
      if (err instanceof ServerHttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      const cleanMessage = formatUpstreamError(err, 'TTS synthesis failed');
      const isQuota = /429|RESOURCE_EXHAUSTED|quota|PerDay|FreeTier/i.test(
        `${err instanceof Error ? err.message : ''} ${cleanMessage}`,
      );
      res.status(isQuota ? 429 : 502).json({
        error: isQuota
          ? 'Gemini Free Tier TTS daily quota exceeded. Add a billing-enabled key in Settings > Secrets, or switch TTS Provider in Settings, then click Resume.'
          : cleanMessage,
      });
    }
  });

  // 6. Background-Proof Server Video Export & Workflow Automation Queue
  const serverJobManager = createServerJobManager({
    synthesizeTts: synthesizeTtsOnServer,
    fetchWebFactsForTopic,
    generateScriptForTopic: generateScriptForTopicOnServer,
    generateDescriptionForProject: generateDescriptionOnServer,
    discoverWorkflowTrends: discoverWorkflowTrendsOnServer,
  });

  app.post('/api/jobs/compile', (req, res) => {
    const parsed = CompileJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid server compile request payload.' });
    }
    const { jobId } = serverJobManager.startCompileJob(
      parsed.data as unknown as CompileJobRequestPayload,
    );
    return res.json({ jobId });
  });

  app.post('/api/jobs/workflow', (req, res) => {
    const parsed = WorkflowJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid background workflow request payload.' });
    }
    const { jobId } = serverJobManager.startWorkflowJob(
      parsed.data as unknown as WorkflowJobRequestPayload,
    );
    return res.json({ jobId });
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const job = serverJobManager.getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Background job not found or expired.' });
    }
    return res.json({ job });
  });

  app.get('/api/jobs/:jobId/video/:index', (req, res) => {
    const index = Number.parseInt(req.params.index, 10);
    if (!Number.isFinite(index) || index < 0) {
      return res.status(400).json({ error: 'Invalid video index.' });
    }
    const fileMeta = serverJobManager.getArtifactFile(req.params.jobId, index);
    if (!fileMeta) {
      return res.status(404).json({ error: 'Compiled video file not found or expired.' });
    }
    res.setHeader('Content-Type', fileMeta.mimeType || 'video/mp4');
    res.setHeader('Content-Length', String(fileMeta.sizeBytes));
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${fileMeta.filename.replace(/"/g, '')}"`,
    );
    return fs.createReadStream(fileMeta.filePath).pipe(res);
  });

  // Guarantee /api/* never falls through to Vite HTML or Express default HTML error pages
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (res.headersSent) return;
      const message = err instanceof Error ? err.message : 'Unexpected server API error';
      res.status(500).json({ error: message });
    },
  );

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoTube Studio running on http://localhost:${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 120000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
