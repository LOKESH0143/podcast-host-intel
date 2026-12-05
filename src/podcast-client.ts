import { parseRssFeedXml } from './parsers.js';
import { assertSafePublicHost } from './ssrf.js';
import type {
  ApplePodcastSeed,
  DnsLookupFn,
  FetchFn,
  ParsedRssFeed,
} from './types.js';

const USER_AGENT = 'podcast-host-intel/1.0 (+https://apify.com)';
const MAX_RSS_BYTES = 8 * 1024 * 1024; // 8 MB safety bound for 256 MB RAM containers
const MAX_REDIRECTS = 3;

export interface PodcastClientOptions {
  fetchFn?: FetchFn;
  dnsLookupFn?: DnsLookupFn;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

interface ItunesPodcastItem {
  collectionId?: number;
  collectionName?: string;
  trackName?: string;
  artistName?: string;
  feedUrl?: string;
  collectionViewUrl?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
  genres?: string[];
  trackCount?: number;
  country?: string;
  collectionExplicitness?: string;
  releaseDate?: string;
}

interface ItunesResponse {
  resultCount?: number;
  results?: ItunesPodcastItem[];
}

function mapItunesItem(item: ItunesPodcastItem, fallbackCountry: string): ApplePodcastSeed | null {
  if (item.collectionId == null) return null;
  const title = (item.collectionName ?? item.trackName ?? '').trim();
  if (!title) return null;
  return {
    appleId: String(item.collectionId),
    title,
    artistName: item.artistName?.trim() || null,
    feedUrl: item.feedUrl?.trim() || null,
    applePodcastsUrl: item.collectionViewUrl?.trim() || null,
    artworkUrl: item.artworkUrl600?.trim() || item.artworkUrl100?.trim() || null,
    primaryGenre: item.primaryGenreName?.trim() || null,
    genres: Array.isArray(item.genres)
      ? item.genres.map((g) => String(g).trim()).filter((g) => g && g !== 'Podcasts')
      : [],
    trackCount: typeof item.trackCount === 'number' ? item.trackCount : null,
    country: (item.country ?? fallbackCountry).toLowerCase(),
    explicit: (item.collectionExplicitness ?? '').toLowerCase() === 'explicit',
    latestReleaseDate: item.releaseDate ?? null,
  };
}

async function fetchItunesJson(
  url: string,
  options: PodcastClientOptions,
): Promise<ItunesResponse | null> {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxRetries = options.maxRetries ?? 2;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 400;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status >= 500) {
        if (attempt < maxRetries) {
          await sleep(retryBaseDelayMs * Math.pow(2, attempt));
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      return (await res.json()) as ItunesResponse;
    } catch {
      clearTimeout(timer);
      if (attempt < maxRetries) {
        await sleep(retryBaseDelayMs * Math.pow(2, attempt));
        continue;
      }
      return null;
    }
  }
  return null;
}

export async function searchApplePodcasts(
  query: string,
  country: string,
  limit: number,
  options: PodcastClientOptions = {},
): Promise<ApplePodcastSeed[]> {
  const encodedTerm = encodeURIComponent(query);
  const clampedLimit = Math.max(1, Math.min(200, limit));
  const url = `https://itunes.apple.com/search?term=${encodedTerm}&media=podcast&entity=podcast&country=${encodeURIComponent(country)}&limit=${clampedLimit}`;
  const data = await fetchItunesJson(url, options);
  if (!data || !Array.isArray(data.results)) return [];
  return data.results
    .map((item) => mapItunesItem(item, country))
    .filter((x): x is ApplePodcastSeed => x !== null);
}

export async function lookupApplePodcast(
  appleId: string,
  country: string,
  options: PodcastClientOptions = {},
): Promise<ApplePodcastSeed | null> {
  const primaryUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(appleId)}&entity=podcast&country=${encodeURIComponent(country)}`;
  const data = await fetchItunesJson(primaryUrl, options);
  const first = data?.results?.find((r) => String(r.collectionId) === appleId) ?? data?.results?.[0];
  if (first) {
    return mapItunesItem(first, country);
  }
  if (country !== 'us') {
    const usUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(appleId)}&entity=podcast&country=us`;
    const usData = await fetchItunesJson(usUrl, options);
    const usFirst = usData?.results?.find((r) => String(r.collectionId) === appleId) ?? usData?.results?.[0];
    if (usFirst) return mapItunesItem(usFirst, 'us');
  }
  return null;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const full = await response.text();
    return full.length > maxBytes ? full.slice(0, maxBytes) : full;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let totalBytes = 0;
  let result = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        const overflow = totalBytes - maxBytes;
        const slice = value.subarray(0, Math.max(0, value.byteLength - overflow));
        result += decoder.decode(slice, { stream: false });
        await reader.cancel();
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
    if (totalBytes <= maxBytes) {
      result += decoder.decode();
    }
  } finally {
    reader.releaseLock();
  }
  return result;
}

export async function fetchAndParseRssFeed(
  feedUrl: string,
  options: PodcastClientOptions = {},
): Promise<{
  status: 'ok' | 'fetch_error' | 'ssrf_blocked';
  feed?: ParsedRssFeed;
  error?: string;
}> {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxRetries = options.maxRetries ?? 1;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 400;

  let currentUrl = feedUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return { status: 'fetch_error', error: `Invalid RSS feed URL "${currentUrl}"` };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { status: 'ssrf_blocked', error: `Disallowed protocol "${parsed.protocol}"` };
    }

    const safety = await assertSafePublicHost(parsed.hostname, options.dnsLookupFn);
    if (!safety.safe) {
      return { status: 'ssrf_blocked', error: safety.reason };
    }

    let response: Response | null = null;
    let lastErr = 'RSS fetch failed';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(currentUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            'User-Agent': USER_AGENT,
          },
          redirect: 'manual',
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.status === 429 || res.status >= 500) {
          lastErr = `HTTP ${res.status}`;
          if (attempt < maxRetries) {
            await sleep(retryBaseDelayMs * Math.pow(2, attempt));
            continue;
          }
          return { status: 'fetch_error', error: lastErr };
        }
        response = res;
        break;
      } catch (err) {
        clearTimeout(timer);
        const msg = err instanceof Error ? err.message : String(err);
        lastErr = msg.includes('abort') ? `Timeout after ${timeoutMs}ms` : msg;
        if (attempt < maxRetries) {
          await sleep(retryBaseDelayMs * Math.pow(2, attempt));
          continue;
        }
        return { status: 'fetch_error', error: lastErr };
      }
    }

    if (!response) {
      return { status: 'fetch_error', error: lastErr };
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) return { status: 'fetch_error', error: `Redirect HTTP ${response.status} without location` };
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      return { status: 'fetch_error', error: `HTTP ${response.status}` };
    }

    const xml = await readBoundedText(response, MAX_RSS_BYTES);
    if (!/<(?:rss|feed|channel)[\s>]/i.test(xml)) {
      return { status: 'fetch_error', error: 'Response is not a valid RSS/XML feed' };
    }

    return { status: 'ok', feed: parseRssFeedXml(xml, 20) };
  }

  return { status: 'fetch_error', error: 'Too many redirects' };
}
