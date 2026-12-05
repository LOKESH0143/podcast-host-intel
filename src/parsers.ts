import type {
  ActorInput,
  EpisodeSummary,
  NormalizedInput,
  ParsedPodcastTarget,
  ParsedRssFeed,
} from './types.js';

const NAMED_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&rsquo;': "'",
  '&lsquo;': "'",
  '&rdquo;': '"',
  '&ldquo;': '"',
  '&ndash;': '-',
  '&mdash;': '-',
};

const IGNORED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'test.com',
  'anchor.fm',
  'buzzsprout.com',
  'captivate.fm',
  'libsyn.com',
  'podbean.com',
  'simplecast.com',
  'transistor.fm',
  'acast.com',
  'megaphone.fm',
  'spreaker.com',
  'omnycontent.com',
  'rss.com',
  'redcircle.com',
  'wixpress.com',
  'sentry.io',
]);

const IGNORED_EMAIL_LOCAL_PREFIXES = ['noreply', 'no-reply', 'donotreply', 'do-not-reply', 'mailer-daemon'];

export function decodeEntities(text: string): string {
  return text
    .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi, (m) => {
      return NAMED_ENTITIES[m.toLowerCase()] ?? m;
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

export function stripCdataAndTags(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let text = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  text = decodeEntities(text);
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > 0 ? text : null;
}

export function parsePodcastTarget(raw: string): ParsedPodcastTarget {
  const rawInput = typeof raw === 'string' ? raw.trim() : '';
  if (!rawInput) {
    return { rawInput, kind: 'invalid', error: 'Empty podcast identifier' };
  }

  // Numeric Apple Podcast ID or id-prefixed token
  const idToken = rawInput.match(/^(?:id)?(\d{3,15})$/i);
  if (idToken) {
    return { rawInput, kind: 'apple_id', appleId: idToken[1] };
  }

  let parsed: URL;
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawInput);
    parsed = new URL(hasScheme ? rawInput : `https://${rawInput}`);
  } catch {
    return { rawInput, kind: 'invalid', error: `Invalid podcast URL or ID "${rawInput}"` };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { rawInput, kind: 'invalid', error: `Unsupported protocol "${parsed.protocol}"` };
  }
  if (parsed.username || parsed.password) {
    return { rawInput, kind: 'invalid', error: 'URL must not contain credentials' };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'podcasts.apple.com' || host === 'itunes.apple.com') {
    const idMatch = parsed.pathname.match(/\/id(\d{5,15})\b/i);
    if (!idMatch) {
      return { rawInput, kind: 'invalid', error: 'Could not extract Apple Podcast ID from URL' };
    }
    const countryMatch = parsed.pathname.match(/^\/([a-z]{2})\//i);
    return {
      rawInput,
      kind: 'apple_id',
      appleId: idMatch[1],
      countryHint: countryMatch ? countryMatch[1].toLowerCase() : undefined,
    };
  }

  return { rawInput, kind: 'rss_url', rssUrl: parsed.toString() };
}

export function extractValidEmails(text: string): string[] {
  const regex = /\b([a-z0-9._%+-]{1,64})@([a-z0-9.-]+\.[a-z]{2,15})\b/gi;
  const results: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const local = match[1].toLowerCase();
    const domain = match[2].toLowerCase().replace(/\.$/, '');
    const email = `${local}@${domain}`;
    if (seen.has(email)) continue;
    if (/\.(?:png|jpe?g|gif|webp|svg|mp3|m4a|css|js)$/i.test(domain)) continue;
    if (IGNORED_EMAIL_DOMAINS.has(domain)) continue;
    if (IGNORED_EMAIL_LOCAL_PREFIXES.some((p) => local.startsWith(p))) continue;
    seen.add(email);
    results.push(email);
  }

  return results;
}

export function extractSocialLinks(text: string): ParsedRssFeed['socialLinks'] {
  const urlRegex = /https?:\/\/[^\s"'<>()]+/gi;
  const linkedin = new Set<string>();
  const twitter = new Set<string>();
  const instagram = new Set<string>();
  const youtube = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(text)) !== null) {
    const cleaned = match[0].replace(/[.,;:!?)\]]+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    if (!path || path === '/') continue;
    const normalized = `${parsed.protocol}//${host}${path}`;
    if (host === 'linkedin.com' && /^\/(?:in|company)\//i.test(path)) {
      linkedin.add(normalized);
    } else if ((host === 'twitter.com' || host === 'x.com') && !/^\/(?:intent|share|home|search)/i.test(path)) {
      twitter.add(normalized);
    } else if (host === 'instagram.com' && !/^\/(?:p|reel|explore)/i.test(path)) {
      instagram.add(normalized);
    } else if ((host === 'youtube.com' || host === 'youtu.be') && /^\/(?:@|c\/|channel\/|user\/)/i.test(path)) {
      youtube.add(normalized);
    }
  }

  return {
    linkedin: Array.from(linkedin).slice(0, 5),
    twitter: Array.from(twitter).slice(0, 5),
    instagram: Array.from(instagram).slice(0, 5),
    youtube: Array.from(youtube).slice(0, 5),
  };
}

export function parseDurationMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return Number.isFinite(secs) && secs > 0 ? Math.round((secs / 60) * 10) / 10 : null;
  }

  const parts = trimmed.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) {
    const totalSecs = parts[0] * 3600 + parts[1] * 60 + parts[2];
    return totalSecs > 0 ? Math.round((totalSecs / 60) * 10) / 10 : null;
  }
  if (parts.length === 2) {
    const totalSecs = parts[0] * 60 + parts[1];
    return totalSecs > 0 ? Math.round((totalSecs / 60) * 10) / 10 : null;
  }
  return null;
}

function extractFirstTag(xml: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i');
  const m = xml.match(regex);
  return m ? m[1] : null;
}

function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = stripCdataAndTags(raw);
  if (!cleaned) return null;
  const d = new Date(cleaned);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseRssFeedXml(xml: string, maxEpisodesToParse = 20): ParsedRssFeed {
  const firstItemIdx = xml.search(/<item[\s>]/i);
  const channelHeader = firstItemIdx >= 0 ? xml.slice(0, firstItemIdx) : xml;

  const title = stripCdataAndTags(extractFirstTag(channelHeader, 'title'));
  const description =
    stripCdataAndTags(extractFirstTag(channelHeader, 'description')) ??
    stripCdataAndTags(extractFirstTag(channelHeader, 'itunes:summary'));
  const websiteRaw = stripCdataAndTags(extractFirstTag(channelHeader, 'link'));
  const websiteUrl = websiteRaw && /^https?:\/\//i.test(websiteRaw) ? websiteRaw : null;
  const language = stripCdataAndTags(extractFirstTag(channelHeader, 'language'));
  const author = stripCdataAndTags(extractFirstTag(channelHeader, 'itunes:author'));

  const ownerBlock = extractFirstTag(channelHeader, 'itunes:owner') ?? channelHeader;
  const ownerName = stripCdataAndTags(extractFirstTag(ownerBlock, 'itunes:name'));
  const ownerEmailRaw = stripCdataAndTags(extractFirstTag(ownerBlock, 'itunes:email'));
  const managingEditorRaw = stripCdataAndTags(extractFirstTag(channelHeader, 'managingEditor'));

  const ownerEmails = [
    ...(ownerEmailRaw ? extractValidEmails(ownerEmailRaw) : []),
    ...(managingEditorRaw ? extractValidEmails(managingEditorRaw) : []),
  ];
  const ownerEmail = ownerEmails[0] ?? null;

  // Categories from <itunes:category text="...">
  const categories = new Set<string>();
  const catRegex = /<itunes:category[^>]*\btext=["']([^"']+)["']/gi;
  let catMatch: RegExpExecArray | null;
  while ((catMatch = catRegex.exec(channelHeader)) !== null) {
    const val = decodeEntities(catMatch[1]).trim();
    if (val) categories.add(val);
  }

  // Count all <item> elements and parse up to maxEpisodesToParse latest items
  const allItems = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const totalItemsInFeed = allItems.length;
  const episodes: EpisodeSummary[] = [];
  const episodeTextSnippets: string[] = [];

  for (const itemXml of allItems.slice(0, maxEpisodesToParse)) {
    const epTitle = stripCdataAndTags(extractFirstTag(itemXml, 'title')) ?? 'Untitled Episode';
    const pubDate = normalizeIsoDate(extractFirstTag(itemXml, 'pubDate'));
    const duration = parseDurationMinutes(
      stripCdataAndTags(extractFirstTag(itemXml, 'itunes:duration')),
    );
    const encMatch = itemXml.match(/<enclosure[^>]*\burl=["']([^"']+)["']/i);
    const audioUrl = encMatch ? decodeEntities(encMatch[1]).trim() : null;
    const epLinkRaw = stripCdataAndTags(extractFirstTag(itemXml, 'link'));
    const episodeUrl = epLinkRaw && /^https?:\/\//i.test(epLinkRaw) ? epLinkRaw : null;

    if (episodeTextSnippets.length < 5) {
      const epDesc =
        stripCdataAndTags(extractFirstTag(itemXml, 'description')) ??
        stripCdataAndTags(extractFirstTag(itemXml, 'content:encoded'));
      if (epDesc) episodeTextSnippets.push(epDesc.slice(0, 1500));
    }

    episodes.push({
      title: epTitle,
      publishedAt: pubDate,
      durationMinutes: duration,
      audioUrl,
      episodeUrl,
    });
  }

  const combinedText = [description ?? '', ...episodeTextSnippets].join('\n');
  const bodyEmails = extractValidEmails(combinedText);
  const allEmails = Array.from(new Set([...ownerEmails, ...bodyEmails]));
  const socialLinks = extractSocialLinks(combinedText);

  return {
    title,
    description: description ? description.slice(0, 1200) : null,
    websiteUrl,
    language,
    author,
    ownerName,
    ownerEmail,
    allEmails,
    socialLinks,
    categories: Array.from(categories),
    totalItemsInFeed,
    episodes,
    rawTextForSignals: [title ?? '', description ?? '', ...episodeTextSnippets].join('\n'),
  };
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function dedupeStrings(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function normalizeActorInput(input: Partial<ActorInput> | null | undefined): NormalizedInput {
  const countryRaw = typeof input?.country === 'string' ? input.country.trim().toLowerCase() : 'us';
  const country = /^[a-z]{2}$/.test(countryRaw) ? countryRaw : 'us';

  const activeRaw = input?.activeWithinDays;
  const activeWithinDays =
    typeof activeRaw === 'number' && Number.isFinite(activeRaw) && activeRaw > 0
      ? Math.min(3650, Math.floor(activeRaw))
      : null;

  const minEpRaw = input?.minEpisodes;
  const minEpisodes =
    typeof minEpRaw === 'number' && Number.isFinite(minEpRaw) && minEpRaw > 0
      ? Math.min(10000, Math.floor(minEpRaw))
      : null;

  return {
    searchQueries: dedupeStrings(input?.searchQueries),
    podcastUrlsOrIds: dedupeStrings(input?.podcastUrlsOrIds),
    country,
    maxResultsPerQuery: clampInt(input?.maxResultsPerQuery, 25, 1, 200),
    requireEmail: Boolean(input?.requireEmail),
    activeWithinDays,
    minEpisodes,
    includeRecentEpisodes: clampInt(input?.includeRecentEpisodes, 5, 0, 20),
    maxConcurrency: clampInt(input?.maxConcurrency, 5, 1, 15),
    requestTimeoutMs: clampInt(input?.requestTimeoutMs, 15000, 2000, 60000),
  };
}
