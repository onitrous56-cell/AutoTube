export interface FetchRetryOptions {
  maxRetries?: number;
  timeoutMs?: number;
}

function isDailyQuotaMessage(text: string): boolean {
  return /PerDay|FreeTier|retry in \d+h|generativelanguage\.googleapis\.com\/generate_content_free_tier/i.test(
    text,
  );
}

export async function fetchJsonWithRetry<T = Record<string, unknown>>(
  input: string,
  init?: RequestInit,
  maxRetriesOrOpts: number | FetchRetryOptions = 4,
): Promise<{ res: Response; data: T }> {
  const maxRetries =
    typeof maxRetriesOrOpts === 'number' ? maxRetriesOrOpts : (maxRetriesOrOpts.maxRetries ?? 4);
  const timeoutMs =
    typeof maxRetriesOrOpts === 'number' ? 65000 : (maxRetriesOrOpts.timeoutMs ?? 65000);

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const mergedSignal = init?.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal;

      const res = await fetch(input, {
        ...init,
        signal: mergedSignal,
      });
      clearTimeout(timer);

      const isTransientStatus =
        res.status === 408 ||
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;

      const rawText = await res.text();

      if (isTransientStatus && attempt < maxRetries && !(res.status === 429 && isDailyQuotaMessage(rawText))) {
        const jitter = Math.floor(Math.random() * 350);
        const delay = Math.min(5000, 800 * Math.pow(1.75, attempt)) + jitter;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      let parsed: T;
      try {
        if (!rawText || !rawText.trim()) {
          throw new SyntaxError('Empty response body');
        }
        parsed = JSON.parse(rawText) as T;
      } catch {
        if (attempt < maxRetries) {
          const jitter = Math.floor(Math.random() * 400);
          const delay = Math.min(5000, 800 * Math.pow(1.75, attempt)) + jitter;
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        const trimmed = rawText.trim();
        const looksHtml = trimmed.startsWith('<');
        throw new Error(
          looksHtml
            ? `Temporary proxy response (HTTP ${res.status}). Please retry or resume.`
            : res.ok
              ? 'Server response was cut off mid-transfer. Please retry or resume.'
              : `Server returned HTTP ${res.status}`,
        );
      }

      return { res, data: parsed };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;

      // If caller aborted explicitly, do not retry
      if (init?.signal?.aborted) {
        throw err;
      }

      const isAbortOrNetworkDrop =
        err instanceof TypeError ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error &&
          (err.name === 'AbortError' ||
            /failed to fetch|networkerror|load failed|network request failed|timed out|aborted/i.test(
              err.message,
            )));

      if (isAbortOrNetworkDrop && attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 350);
        const delay = Math.min(5000, 800 * Math.pow(1.75, attempt)) + jitter;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Network connection interrupted. Please retry.');
}

export async function fetchAudioBinaryWithRetry(
  input: string,
  init: RequestInit,
  options: FetchRetryOptions = {},
): Promise<ArrayBuffer> {
  const maxRetries = options.maxRetries ?? 4;
  const timeoutMs = options.timeoutMs ?? 45000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const mergedSignal = init.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal;

      const res = await fetch(input, { ...init, signal: mergedSignal });
      clearTimeout(timer);

      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let parsedMsg = errText;
        try {
          const parsed = JSON.parse(errText) as { error?: string };
          if (parsed?.error) parsedMsg = parsed.error;
        } catch {
          // Use raw text
        }

        const canRetryStatus =
          (res.status === 408 ||
            res.status === 429 ||
            res.status === 500 ||
            res.status === 502 ||
            res.status === 503 ||
            res.status === 504 ||
            errText.trim().startsWith('<')) &&
          !(res.status === 429 && isDailyQuotaMessage(parsedMsg));

        if (canRetryStatus && attempt < maxRetries) {
          const jitter = Math.floor(Math.random() * 350);
          const delay = Math.min(5000, 800 * Math.pow(1.75, attempt)) + jitter;
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }

        if (errText.trim().startsWith('<')) {
          throw new Error(`Temporary proxy error (${res.status}). Please retry or resume.`);
        }
        throw new Error(parsedMsg || `TTS server returned HTTP ${res.status}`);
      }

      if (contentType.includes('text/html')) {
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 900 + attempt * 400));
          continue;
        }
        throw new Error('Temporary proxy HTML response on audio stream. Please retry or resume.');
      }

      if (contentType.includes('application/json')) {
        const json = (await res.json()) as { audioBase64?: string; error?: string };
        if (json.audioBase64) {
          const bin = atob(json.audioBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return bytes.buffer;
        }
        throw new Error(json.error || 'TTS returned JSON without audio.');
      }

      const buf = await res.arrayBuffer();
      if (buf.byteLength < 256) {
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 800 + attempt * 400));
          continue;
        }
        throw new Error('Audio stream arrived empty. Please retry or resume.');
      }

      return buf;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (init.signal?.aborted) throw err;

      const isNetworkDrop =
        err instanceof TypeError ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error &&
          (err.name === 'AbortError' ||
            /failed to fetch|networkerror|load failed|network request failed|timed out|aborted/i.test(
              err.message,
            )));

      if (isNetworkDrop && attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 350);
        const delay = Math.min(5000, 800 * Math.pow(1.75, attempt)) + jitter;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Audio synthesis request failed.');
}
