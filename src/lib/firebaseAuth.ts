import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { PrivacyStatus, YouTubeChannelInfo } from '../types';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Ensure Firebase Auth user persists across reloads, tab closes, and restarts
void setPersistence(auth, browserLocalPersistence).catch(() => {});

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
];

const YT_CHANNEL_STORAGE_KEY = 'autotube_yt_channel_v1';
const YT_OAUTH_STORAGE_KEY = 'autotube_yt_oauth_v1';
const YT_EMAIL_STORAGE_KEY = 'autotube_yt_email_v1';

// Default Google OAuth popup token lifetime (~60 min; refresh proactively after 55 min)
const TOKEN_TTL_MS = 55 * 60 * 1000;

interface StoredOAuthSession {
  accessToken: string;
  expiresAtMs: number;
  uid?: string;
  email?: string;
}

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAtMs = 0;

function hydrateOAuthTokenFromStorage() {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(YT_OAUTH_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredOAuthSession;
    if (
      parsed?.accessToken &&
      typeof parsed.expiresAtMs === 'number' &&
      Date.now() < parsed.expiresAtMs
    ) {
      cachedAccessToken = parsed.accessToken;
      cachedTokenExpiresAtMs = parsed.expiresAtMs;
    } else {
      cachedAccessToken = null;
      cachedTokenExpiresAtMs = 0;
    }
  } catch {
    cachedAccessToken = null;
    cachedTokenExpiresAtMs = 0;
  }
}

hydrateOAuthTokenFromStorage();

function persistOAuthToken(accessToken: string, user?: User | null) {
  const expiresAtMs = Date.now() + TOKEN_TTL_MS;
  cachedAccessToken = accessToken;
  cachedTokenExpiresAtMs = expiresAtMs;
  try {
    const payload: StoredOAuthSession = {
      accessToken,
      expiresAtMs,
      uid: user?.uid,
      email: user?.email || undefined,
    };
    localStorage.setItem(YT_OAUTH_STORAGE_KEY, JSON.stringify(payload));
    if (user?.email) {
      localStorage.setItem(YT_EMAIL_STORAGE_KEY, user.email);
    }
  } catch {
    // Ignore storage quota issues
  }
}

function clearAccessTokenOnly() {
  cachedAccessToken = null;
  cachedTokenExpiresAtMs = 0;
  try {
    localStorage.removeItem(YT_OAUTH_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getSavedYouTubeChannel(): YouTubeChannelInfo | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(YT_CHANNEL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as YouTubeChannelInfo;
    if (!parsed?.id && !parsed?.title) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveYouTubeChannel(channel: YouTubeChannelInfo | null, email?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (channel) {
      localStorage.setItem(YT_CHANNEL_STORAGE_KEY, JSON.stringify(channel));
    }
    if (email) {
      localStorage.setItem(YT_EMAIL_STORAGE_KEY, email);
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getSavedYouTubeEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(YT_EMAIL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearSavedYouTubeAuth() {
  clearAccessTokenOnly();
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(YT_CHANNEL_STORAGE_KEY);
    localStorage.removeItem(YT_EMAIL_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function buildYouTubeProvider(loginHint?: string | null, forceConsent = true) {
  const prov = new GoogleAuthProvider();
  YOUTUBE_SCOPES.forEach((scope) => prov.addScope(scope));
  const customParams: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (loginHint) {
    customParams.login_hint = loginHint;
  }
  if (forceConsent) {
    customParams.prompt = 'consent';
  }
  prov.setCustomParameters(customParams);
  return prov;
}

export function initYouTubeAuth(
  onUserChange: (user: User | null, hasToken: boolean) => void,
) {
  // Re-hydrate token on init in case another view updated storage
  hydrateOAuthTokenFromStorage();
  return onAuthStateChanged(auth, (user) => {
    // Do NOT clear cachedAccessToken or saved channel just because Firebase emitted null
    // or a reload happened — only explicit signOutYouTube() disconnects the user's account.
    if (user?.email) {
      try {
        localStorage.setItem(YT_EMAIL_STORAGE_KEY, user.email);
      } catch {
        // Ignore
      }
    }
    onUserChange(user, Boolean(getCachedYouTubeToken()));
  });
}

export async function signInWithYouTubePermission(loginHint?: string | null): Promise<{
  user: User;
  accessToken: string;
}> {
  const hint = loginHint || getSavedYouTubeEmail();
  const provider = buildYouTubeProvider(hint, !hint);
  let result = await signInWithPopup(auth, provider);
  let credential = GoogleAuthProvider.credentialFromResult(result);

  if (!credential?.accessToken && hint) {
    // Retry once with explicit consent if silent scope grant didn't return an access token
    result = await signInWithPopup(auth, buildYouTubeProvider(hint, true));
    credential = GoogleAuthProvider.credentialFromResult(result);
  }

  if (!credential?.accessToken) {
    throw new Error('Google sign-in completed, but no YouTube access token was returned.');
  }
  persistOAuthToken(credential.accessToken, result.user);
  return { user: result.user, accessToken: credential.accessToken };
}

export async function ensureFreshYouTubeToken(): Promise<string> {
  const existing = getCachedYouTubeToken();
  if (existing) return existing;
  const { accessToken } = await signInWithYouTubePermission(getSavedYouTubeEmail());
  return accessToken;
}

export async function signOutYouTube(): Promise<void> {
  clearSavedYouTubeAuth();
  try {
    await auth.signOut();
  } catch {
    // Ensure local disconnection succeeds even if Firebase network sign-out fails
  }
}

export function getCachedYouTubeToken(): string | null {
  if (!cachedAccessToken) {
    hydrateOAuthTokenFromStorage();
  }
  if (cachedAccessToken && cachedTokenExpiresAtMs > 0 && Date.now() >= cachedTokenExpiresAtMs) {
    clearAccessTokenOnly();
    return null;
  }
  return cachedAccessToken;
}

export function formatYouTubeApiError(status: number, rawBody: string, fallbackPrefix = 'YouTube error'): string {
  const trimmed = rawBody.trim();
  if (/uploadLimitExceeded/i.test(trimmed)) {
    return 'YouTube daily upload limit reached for this channel. Your account stays connected and your compiled MP4 is saved in Exports so you can upload after YouTube resets your daily quota or click Resume later.';
  }
  if (/quotaExceeded|dailyLimitExceeded/i.test(trimmed)) {
    return 'YouTube API daily quota exceeded for today. Your account stays connected and your compiled MP4 remains saved in Exports.';
  }
  if (status === 401 || /UNAUTHENTICATED|Invalid Credentials|authError/i.test(trimmed)) {
    return 'Google YouTube upload token expired (1-hour limit). Your account stays connected—click Resume or Upload to refresh authorization.';
  }
  if (/youtubeSignupRequired/i.test(trimmed)) {
    return 'This Google account does not have a YouTube channel created yet.';
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      return `${fallbackPrefix} (${status}): ${parsed.error.message}`;
    }
  } catch {
    // Non-JSON body
  }
  return `${fallbackPrefix} (${status}): ${trimmed.slice(0, 220) || 'Unknown YouTube API error'}`;
}

export async function fetchAuthorizedYouTubeChannel(): Promise<YouTubeChannelInfo | null> {
  const token = getCachedYouTubeToken();
  if (!token) return null;

  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!res.ok) {
    if (res.status === 401) {
      // Clear only the stale OAuth token; keep the saved channel card intact
      clearAccessTokenOnly();
    }
    const errText = await res.text().catch(() => '');
    throw new Error(formatYouTubeApiError(res.status, errText, 'YouTube channel lookup failed'));
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        thumbnails?: { default?: { url?: string } };
      };
      statistics?: { subscriberCount?: string };
    }>;
  };

  const ch = data.items?.[0];
  if (!ch) return null;

  const channelInfo: YouTubeChannelInfo = {
    id: ch.id,
    title: ch.snippet?.title || 'Connected YouTube Channel',
    thumbnailUrl: ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount,
  };
  saveYouTubeChannel(channelInfo);
  return channelInfo;
}

export async function uploadBlobDirectlyToYouTube(params: {
  blob: Blob;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: PrivacyStatus;
  onProgress?: (percent: number) => void;
}): Promise<{
  videoId: string;
  studioUrl: string;
  watchUrl: string;
  privacyStatus: PrivacyStatus;
}> {
  const token = getCachedYouTubeToken();
  if (!token) {
    throw new Error('Google YouTube upload permission is needed or expired. Click Upload again to refresh authorization—your channel stays connected.');
  }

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

  // Step 1: Initiate YouTube Data API v3 resumable upload session (with transient retries)
  let uploadUrl: string | null = null;
  let lastInitErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const initRes = await fetch(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': String(params.blob.size),
            'X-Upload-Content-Type': params.blob.type || 'video/webm',
          },
          body: JSON.stringify(metadata),
        },
      );

      if (!initRes.ok) {
        if ((initRes.status >= 500 || initRes.status === 429) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        if (initRes.status === 401) {
          clearAccessTokenOnly();
        }
        const errText = await initRes.text().catch(() => '');
        throw new Error(formatYouTubeApiError(initRes.status, errText, 'YouTube upload initiation failed'));
      }

      uploadUrl = initRes.headers.get('Location');
      if (!uploadUrl) {
        throw new Error('YouTube API did not return a resumable upload Location URL.');
      }
      break;
    } catch (err) {
      lastInitErr = err;
      const msg = err instanceof Error ? err.message : '';
      const nonRetryable = /upload limit|quota|expired|401|403|400/i.test(msg);
      if (nonRetryable || attempt >= 2) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
    }
  }

  if (!uploadUrl) {
    throw lastInitErr instanceof Error
      ? lastInitErr
      : new Error('Unable to start YouTube upload session.');
  }

  // Step 2: Upload the binary video Blob via XMLHttpRequest with retry on transient network drops
  const putBlobOnce = () =>
    new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl!, true);
      xhr.setRequestHeader('Content-Type', params.blob.type || 'video/webm');

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && params.onProgress) {
          params.onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const json = JSON.parse(xhr.responseText) as { id?: string };
            if (!json.id) {
              reject(new Error('YouTube upload succeeded without returning a video ID.'));
              return;
            }
            resolve(json.id);
          } catch {
            reject(new Error('Failed to parse YouTube upload response JSON.'));
          }
        } else {
          if (xhr.status === 401) {
            clearAccessTokenOnly();
          }
          reject(new Error(formatYouTubeApiError(xhr.status, xhr.responseText || '', 'YouTube upload failed')));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading video to YouTube.'));
      xhr.send(params.blob);
    });

  let videoId = '';
  let lastPutErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      videoId = await putBlobOnce();
      break;
    } catch (err) {
      lastPutErr = err;
      const msg = err instanceof Error ? err.message : '';
      const retryable = /Network error|HTTP 5\d\d|HTTP 429|\(5\d\d\)|\(429\)/i.test(msg);
      if (retryable && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  if (!videoId) {
    throw lastPutErr instanceof Error ? lastPutErr : new Error('YouTube upload failed.');
  }

  return {
    videoId,
    studioUrl: `https://studio.youtube.com/video/${videoId}/edit`,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    privacyStatus: params.privacyStatus,
  };
}
