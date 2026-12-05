export type PublishingCadence =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'irregular'
  | 'inactive'
  | 'unknown';

export type OutreachSignal =
  | 'accepts_guests'
  | 'has_sponsors'
  | 'interview_format'
  | 'newsletter_cta';

export interface ActorInput {
  searchQueries?: string[];
  podcastUrlsOrIds?: string[];
  country?: string;
  maxResultsPerQuery?: number;
  requireEmail?: boolean;
  activeWithinDays?: number;
  minEpisodes?: number;
  includeRecentEpisodes?: number;
  maxConcurrency?: number;
  requestTimeoutMs?: number;
}

export interface NormalizedInput {
  searchQueries: string[];
  podcastUrlsOrIds: string[];
  country: string;
  maxResultsPerQuery: number;
  requireEmail: boolean;
  activeWithinDays: number | null;
  minEpisodes: number | null;
  includeRecentEpisodes: number;
  maxConcurrency: number;
  requestTimeoutMs: number;
}

export interface ParsedPodcastTarget {
  rawInput: string;
  kind: 'apple_id' | 'rss_url' | 'invalid';
  appleId?: string;
  countryHint?: string;
  rssUrl?: string;
  error?: string;
}

export interface ApplePodcastSeed {
  appleId: string;
  title: string;
  artistName: string | null;
  feedUrl: string | null;
  applePodcastsUrl: string | null;
  artworkUrl: string | null;
  primaryGenre: string | null;
  genres: string[];
  trackCount: number | null;
  country: string;
  explicit: boolean;
  latestReleaseDate: string | null;
}

export interface EpisodeSummary {
  title: string;
  publishedAt: string | null;
  durationMinutes: number | null;
  audioUrl: string | null;
  episodeUrl: string | null;
}

export interface ParsedRssFeed {
  title: string | null;
  description: string | null;
  websiteUrl: string | null;
  language: string | null;
  author: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  allEmails: string[];
  socialLinks: {
    linkedin: string[];
    twitter: string[];
    instagram: string[];
    youtube: string[];
  };
  categories: string[];
  totalItemsInFeed: number;
  episodes: EpisodeSummary[];
  rawTextForSignals: string;
}

export interface PodcastRecord {
  recordType: 'podcast';
  status: 'ok';
  appleId: string | null;
  title: string;
  hostOrAuthor: string | null;
  ownerName: string | null;
  primaryEmail: string | null;
  allEmails: string[];
  websiteUrl: string | null;
  rssFeedUrl: string | null;
  applePodcastsUrl: string | null;
  artworkUrl: string | null;
  hostingPlatform: string;
  country: string;
  language: string | null;
  primaryGenre: string | null;
  genres: string[];
  explicit: boolean;
  episodeCount: number;
  lastEpisodeDate: string | null;
  daysSinceLastEpisode: number | null;
  isActive: boolean;
  avgDaysBetweenEpisodes: number | null;
  publishingCadence: PublishingCadence;
  avgEpisodeDurationMinutes: number | null;
  socialLinks: {
    linkedin: string[];
    twitter: string[];
    instagram: string[];
    youtube: string[];
  };
  outreachSignals: OutreachSignal[];
  description: string | null;
  recentEpisodes: EpisodeSummary[];
  rssStatus: 'ok' | 'missing_feed' | 'fetch_error' | 'ssrf_blocked';
  scrapedAt: string;
}

export interface PodcastErrorRecord {
  recordType: 'error';
  status: 'error';
  rawInput: string;
  appleId: string | null;
  rssFeedUrl: string | null;
  error: string;
  scrapedAt: string;
}

export type DatasetRecord = PodcastRecord | PodcastErrorRecord;

export interface ChargeResult {
  eventChargeLimitReached: boolean;
  chargedCount: number;
}

export type ChargeFn = (params: {
  eventName: 'podcast-extracted';
  count: number;
}) => Promise<ChargeResult>;

export type PushDataFn = (data: DatasetRecord | DatasetRecord[]) => Promise<void>;

export type FetchFn = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export type DnsLookupFn = (hostname: string) => Promise<string[]>;

export interface RunStats {
  candidatesDiscovered: number;
  podcastsEmitted: number;
  podcastsFilteredOut: number;
  errorsCount: number;
  eventsCharged: number;
  chargeLimitReached: boolean;
}
