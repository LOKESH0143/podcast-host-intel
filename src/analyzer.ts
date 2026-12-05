import type {
  ApplePodcastSeed,
  NormalizedInput,
  OutreachSignal,
  ParsedRssFeed,
  PodcastRecord,
  PublishingCadence,
} from './types.js';

const HOSTING_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Buzzsprout', pattern: /feeds\.buzzsprout\.com/i },
  { name: 'Captivate', pattern: /feeds\.captivate\.fm/i },
  { name: 'Transistor', pattern: /feeds\.transistor\.fm/i },
  { name: 'Megaphone', pattern: /feeds\.megaphone\.fm/i },
  { name: 'Simplecast', pattern: /feeds\.simplecast\.com/i },
  { name: 'Libsyn', pattern: /libsyn\.com/i },
  { name: 'Spotify for Podcasters', pattern: /anchor\.fm/i },
  { name: 'Podbean', pattern: /feed\.podbean\.com/i },
  { name: 'Acast', pattern: /feeds\.acast\.com/i },
  { name: 'Omny Studio', pattern: /omnycontent\.com/i },
  { name: 'RedCircle', pattern: /feeds\.redcircle\.com/i },
  { name: 'RSS.com', pattern: /media\.rss\.com/i },
  { name: 'Substack', pattern: /substack\.com/i },
  { name: 'Spreaker', pattern: /spreaker\.com/i },
  { name: 'SoundCloud', pattern: /feeds\.soundcloud\.com/i },
  { name: 'Blubrry', pattern: /blubrry\.com/i },
  { name: 'ART19', pattern: /rss\.art19\.com/i },
  { name: 'Audioboom', pattern: /audioboom\.com/i },
];

export function inferHostingPlatform(feedUrl: string | null): string {
  if (!feedUrl) return 'Unknown';
  for (const h of HOSTING_PATTERNS) {
    if (h.pattern.test(feedUrl)) return h.name;
  }
  return 'Custom / Other';
}

const OUTREACH_SIGNAL_RULES: Array<{ tag: OutreachSignal; pattern: RegExp }> = [
  {
    tag: 'accepts_guests',
    pattern: /\b(?:apply to be a guest|pitch (?:yourself|a guest)|guest (?:application|submission|inquiries)|want to be a guest|nominate a guest)\b/i,
  },
  {
    tag: 'has_sponsors',
    pattern: /\b(?:brought to you by|sponsored by|today'?s sponsor|our sponsor|sponsor this show|advertising inquiries)\b/i,
  },
  {
    tag: 'interview_format',
    pattern: /\b(?:interview(?:s|ing)?|conversation(?:s)? with|joins (?:us|the show|me)|special guest|founder stories)\b/i,
  },
  {
    tag: 'newsletter_cta',
    pattern: /\b(?:subscribe to (?:our|my|the) newsletter|weekly newsletter|join \d+[k+]? subscribers|substack\.com)\b/i,
  },
];

export function detectOutreachSignals(text: string): OutreachSignal[] {
  const tags: OutreachSignal[] = [];
  for (const rule of OUTREACH_SIGNAL_RULES) {
    if (rule.pattern.test(text)) {
      tags.push(rule.tag);
    }
  }
  return tags;
}

export function computeCadenceMetrics(
  episodeDatesIso: string[],
  nowMs: number,
  activeWindowDays = 90,
): {
  lastEpisodeDate: string | null;
  daysSinceLastEpisode: number | null;
  isActive: boolean;
  avgDaysBetweenEpisodes: number | null;
  publishingCadence: PublishingCadence;
} {
  const timestamps = episodeDatesIso
    .map((d) => Date.parse(d))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => b - a);

  if (timestamps.length === 0) {
    return {
      lastEpisodeDate: null,
      daysSinceLastEpisode: null,
      isActive: false,
      avgDaysBetweenEpisodes: null,
      publishingCadence: 'unknown',
    };
  }

  const latest = timestamps[0];
  const lastEpisodeDate = new Date(latest).toISOString();
  const daysSinceLastEpisode = Math.max(0, Math.round((nowMs - latest) / (24 * 60 * 60 * 1000)));
  const isActive = daysSinceLastEpisode <= activeWindowDays;

  if (timestamps.length < 2) {
    return {
      lastEpisodeDate,
      daysSinceLastEpisode,
      isActive,
      avgDaysBetweenEpisodes: null,
      publishingCadence: isActive ? 'irregular' : 'inactive',
    };
  }

  const recent = timestamps.slice(0, 10);
  const gaps: number[] = [];
  for (let i = 0; i < recent.length - 1; i++) {
    const diffDays = (recent[i] - recent[i + 1]) / (24 * 60 * 60 * 1000);
    if (diffDays >= 0) gaps.push(diffDays);
  }

  const avgDaysBetweenEpisodes =
    gaps.length > 0
      ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10
      : null;

  let publishingCadence: PublishingCadence;
  if (!isActive) {
    publishingCadence = 'inactive';
  } else if (avgDaysBetweenEpisodes == null) {
    publishingCadence = 'irregular';
  } else if (avgDaysBetweenEpisodes <= 2.5) {
    publishingCadence = 'daily';
  } else if (avgDaysBetweenEpisodes <= 10) {
    publishingCadence = 'weekly';
  } else if (avgDaysBetweenEpisodes <= 18) {
    publishingCadence = 'biweekly';
  } else if (avgDaysBetweenEpisodes <= 40) {
    publishingCadence = 'monthly';
  } else {
    publishingCadence = 'irregular';
  }

  return {
    lastEpisodeDate,
    daysSinceLastEpisode,
    isActive,
    avgDaysBetweenEpisodes,
    publishingCadence,
  };
}

export function buildPodcastRecord(params: {
  seed: ApplePodcastSeed | null;
  feedUrl: string | null;
  rssStatus: PodcastRecord['rssStatus'];
  rss: ParsedRssFeed | null;
  country: string;
  includeRecentEpisodes: number;
  activeWindowDays: number;
  nowMs: number;
  scrapedAt: string;
}): PodcastRecord {
  const { seed, rss } = params;
  const title = seed?.title ?? rss?.title ?? 'Untitled Podcast';
  const hostOrAuthor = seed?.artistName ?? rss?.author ?? rss?.ownerName ?? null;
  const ownerName = rss?.ownerName ?? seed?.artistName ?? null;
  const allEmails = rss?.allEmails ?? [];
  const primaryEmail = rss?.ownerEmail ?? allEmails[0] ?? null;

  const epDates = [
    ...(rss?.episodes.map((e) => e.publishedAt).filter((d): d is string => Boolean(d)) ?? []),
    ...(seed?.latestReleaseDate ? [seed.latestReleaseDate] : []),
  ];
  const cadence = computeCadenceMetrics(epDates, params.nowMs, params.activeWindowDays);

  const durations = (rss?.episodes ?? [])
    .map((e) => e.durationMinutes)
    .filter((d): d is number => d != null && d > 0);
  const avgEpisodeDurationMinutes =
    durations.length > 0
      ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
      : null;

  const episodeCount = Math.max(seed?.trackCount ?? 0, rss?.totalItemsInFeed ?? 0);
  const genres = Array.from(new Set([...(seed?.genres ?? []), ...(rss?.categories ?? [])]));
  const primaryGenre = seed?.primaryGenre ?? genres[0] ?? null;

  return {
    recordType: 'podcast',
    status: 'ok',
    appleId: seed?.appleId ?? null,
    title,
    hostOrAuthor,
    ownerName,
    primaryEmail,
    allEmails,
    websiteUrl: rss?.websiteUrl ?? null,
    rssFeedUrl: params.feedUrl,
    applePodcastsUrl: seed?.applePodcastsUrl ?? null,
    artworkUrl: seed?.artworkUrl ?? null,
    hostingPlatform: inferHostingPlatform(params.feedUrl),
    country: seed?.country ?? params.country,
    language: rss?.language ?? null,
    primaryGenre,
    genres,
    explicit: seed?.explicit ?? false,
    episodeCount,
    lastEpisodeDate: cadence.lastEpisodeDate,
    daysSinceLastEpisode: cadence.daysSinceLastEpisode,
    isActive: cadence.isActive,
    avgDaysBetweenEpisodes: cadence.avgDaysBetweenEpisodes,
    publishingCadence: cadence.publishingCadence,
    avgEpisodeDurationMinutes,
    socialLinks: rss?.socialLinks ?? {
      linkedin: [],
      twitter: [],
      instagram: [],
      youtube: [],
    },
    outreachSignals: rss ? detectOutreachSignals(rss.rawTextForSignals) : [],
    description: rss?.description ?? null,
    recentEpisodes: (rss?.episodes ?? []).slice(0, params.includeRecentEpisodes),
    rssStatus: params.rssStatus,
    scrapedAt: params.scrapedAt,
  };
}

export function matchesLeadFilters(record: PodcastRecord, input: NormalizedInput): boolean {
  if (input.requireEmail && !record.primaryEmail) {
    return false;
  }
  if (input.minEpisodes != null && record.episodeCount < input.minEpisodes) {
    return false;
  }
  if (input.activeWithinDays != null) {
    if (record.daysSinceLastEpisode == null || record.daysSinceLastEpisode > input.activeWithinDays) {
      return false;
    }
  }
  return true;
}
