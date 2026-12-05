import { buildPodcastRecord, matchesLeadFilters } from './analyzer.js';
import { normalizeActorInput, parsePodcastTarget } from './parsers.js';
import {
  fetchAndParseRssFeed,
  lookupApplePodcast,
  searchApplePodcasts,
  type PodcastClientOptions,
} from './podcast-client.js';
import type {
  ActorInput,
  ApplePodcastSeed,
  ChargeFn,
  DnsLookupFn,
  FetchFn,
  PodcastErrorRecord,
  PodcastRecord,
  PushDataFn,
  RunStats,
} from './types.js';

export interface RunnerDeps {
  fetchFn?: FetchFn;
  dnsLookupFn?: DnsLookupFn;
  chargeFn: ChargeFn;
  pushDataFn: PushDataFn;
  nowFn?: () => number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  log?: {
    info: (msg: string) => void;
    warning: (msg: string) => void;
  };
}

interface CandidateTask {
  dedupeKey: string;
  rawInput: string;
  seed: ApplePodcastSeed | null;
  directRssUrl: string | null;
}

function resolveAllowedCount(
  requested: number,
  result: { eventChargeLimitReached: boolean; chargedCount: number },
): number {
  if (!result.eventChargeLimitReached && result.chargedCount === 0) {
    return requested;
  }
  return Math.max(0, Math.min(requested, result.chargedCount));
}

export async function runPodcastHostIntel(
  rawInput: Partial<ActorInput> | null | undefined,
  deps: RunnerDeps,
): Promise<RunStats> {
  const input = normalizeActorInput(rawInput);
  const nowFn = deps.nowFn ?? Date.now;
  const stats: RunStats = {
    candidatesDiscovered: 0,
    podcastsEmitted: 0,
    podcastsFilteredOut: 0,
    errorsCount: 0,
    eventsCharged: 0,
    chargeLimitReached: false,
  };

  if (input.searchQueries.length === 0 && input.podcastUrlsOrIds.length === 0) {
    deps.log?.warning('No searchQueries or podcastUrlsOrIds provided in input');
    return stats;
  }

  const clientOptions: PodcastClientOptions = {
    fetchFn: deps.fetchFn,
    dnsLookupFn: deps.dnsLookupFn,
    timeoutMs: input.requestTimeoutMs,
    maxRetries: deps.maxRetries,
    retryBaseDelayMs: deps.retryBaseDelayMs,
  };

  const candidates: CandidateTask[] = [];
  const seenKeys = new Set<string>();

  const addCandidate = (task: CandidateTask) => {
    if (seenKeys.has(task.dedupeKey)) return;
    seenKeys.add(task.dedupeKey);
    candidates.push(task);
  };

  const pushError = async (
    rawTarget: string,
    appleId: string | null,
    rssFeedUrl: string | null,
    error: string,
  ) => {
    stats.errorsCount++;
    const errRecord: PodcastErrorRecord = {
      recordType: 'error',
      status: 'error',
      rawInput: rawTarget,
      appleId,
      rssFeedUrl,
      error,
      scrapedAt: new Date(nowFn()).toISOString(),
    };
    await deps.pushDataFn(errRecord);
  };

  // 1. Resolve explicit podcastUrlsOrIds
  for (const rawTarget of input.podcastUrlsOrIds) {
    const parsed = parsePodcastTarget(rawTarget);
    if (parsed.kind === 'invalid') {
      await pushError(rawTarget, null, null, parsed.error ?? 'Invalid podcast identifier');
      continue;
    }
    if (parsed.kind === 'rss_url' && parsed.rssUrl) {
      addCandidate({
        dedupeKey: `rss:${parsed.rssUrl.toLowerCase()}`,
        rawInput: rawTarget,
        seed: null,
        directRssUrl: parsed.rssUrl,
      });
      continue;
    }
    if (parsed.kind === 'apple_id' && parsed.appleId) {
      const seed = await lookupApplePodcast(
        parsed.appleId,
        parsed.countryHint ?? input.country,
        clientOptions,
      );
      if (!seed) {
        await pushError(
          rawTarget,
          parsed.appleId,
          null,
          `Apple Podcast ID "${parsed.appleId}" not found`,
        );
        continue;
      }
      addCandidate({
        dedupeKey: `apple:${seed.appleId}`,
        rawInput: rawTarget,
        seed,
        directRssUrl: null,
      });
    }
  }

  // 2. Discover podcasts via Apple iTunes Search API
  for (const query of input.searchQueries) {
    const seeds = await searchApplePodcasts(
      query,
      input.country,
      input.maxResultsPerQuery,
      clientOptions,
    );
    for (const seed of seeds) {
      addCandidate({
        dedupeKey: `apple:${seed.appleId}`,
        rawInput: query,
        seed,
        directRssUrl: null,
      });
    }
  }

  stats.candidatesDiscovered = candidates.length;
  if (candidates.length === 0) return stats;

  let chargeLimitReached = false;
  let chargeChain: Promise<void> = Promise.resolve();

  const runSerializedCharge = async <T>(fn: () => Promise<T>): Promise<T> => {
    let result!: T;
    const next = chargeChain.then(async () => {
      result = await fn();
    });
    chargeChain = next.catch(() => {});
    await next;
    return result;
  };

  const activeWindowDays = input.activeWithinDays ?? 90;
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      if (chargeLimitReached) return;
      const idx = cursor++;
      if (idx >= candidates.length) return;

      const task = candidates[idx];
      const feedUrl = task.seed?.feedUrl ?? task.directRssUrl;
      const nowMs = nowFn();
      const scrapedAt = new Date(nowMs).toISOString();

      let rssStatus: PodcastRecord['rssStatus'] = 'missing_feed';
      let parsedFeed = null;

      if (feedUrl) {
        const rssRes = await fetchAndParseRssFeed(feedUrl, clientOptions);
        if (rssRes.status === 'ok' && rssRes.feed) {
          rssStatus = 'ok';
          parsedFeed = rssRes.feed;
        } else if (rssRes.status === 'ssrf_blocked') {
          if (!task.seed) {
            await pushError(task.rawInput, null, feedUrl, rssRes.error ?? 'SSRF blocked');
            continue;
          }
          rssStatus = 'ssrf_blocked';
        } else {
          if (!task.seed) {
            await pushError(task.rawInput, null, feedUrl, rssRes.error ?? 'RSS fetch failed');
            continue;
          }
          rssStatus = 'fetch_error';
        }
      }

      const record = buildPodcastRecord({
        seed: task.seed,
        feedUrl,
        rssStatus,
        rss: parsedFeed,
        country: input.country,
        includeRecentEpisodes: input.includeRecentEpisodes,
        activeWindowDays,
        nowMs,
        scrapedAt,
      });

      if (!matchesLeadFilters(record, input)) {
        stats.podcastsFilteredOut++;
        continue;
      }

      const allowed = await runSerializedCharge(async () => {
        if (chargeLimitReached) return false;
        const chargeRes = await deps.chargeFn({
          eventName: 'podcast-extracted',
          count: 1,
        });
        stats.eventsCharged += chargeRes.chargedCount;
        if (chargeRes.eventChargeLimitReached) {
          chargeLimitReached = true;
          stats.chargeLimitReached = true;
        }
        return resolveAllowedCount(1, chargeRes) > 0;
      });

      if (!allowed) return;

      await deps.pushDataFn(record);
      stats.podcastsEmitted++;
    }
  };

  const workerCount = Math.min(input.maxConcurrency, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return stats;
}
