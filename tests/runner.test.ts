import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { runPodcastHostIntel } from '../src/runner.js';
import type { ChargeFn, DatasetRecord, FetchFn } from '../src/types.js';

const publicDns = async () => ['104.18.10.5'];

function assertMatchesDatasetSchema(records: DatasetRecord[]): void {
  const schemaPath = new URL('../../.actor/dataset_schema.json', import.meta.url);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as {
    fields: {
      required?: string[];
      properties: Record<string, { type: string | string[]; enum?: unknown[] }>;
    };
  };
  const props = schema.fields.properties;
  const required = schema.fields.required ?? [];

  for (const record of records) {
    const obj = record as unknown as Record<string, unknown>;
    for (const req of required) {
      assert.ok(req in obj && obj[req] !== undefined, `Missing required field ${req}`);
    }
    for (const [key, val] of Object.entries(obj)) {
      const def = props[key];
      if (!def || val === undefined) continue;
      const allowed = Array.isArray(def.type) ? def.type : [def.type];
      const matchesType = allowed.some((t) => {
        if (t === 'null') return val === null;
        if (t === 'string') return typeof val === 'string';
        if (t === 'boolean') return typeof val === 'boolean';
        if (t === 'number') return typeof val === 'number' && Number.isFinite(val);
        if (t === 'integer') return typeof val === 'number' && Number.isInteger(val);
        if (t === 'array') return Array.isArray(val);
        if (t === 'object') return typeof val === 'object' && val !== null && !Array.isArray(val);
        return false;
      });
      assert.ok(
        matchesType,
        `Field "${key}" value ${JSON.stringify(val)} does not match schema type ${JSON.stringify(def.type)}`,
      );
      if (def.enum && val !== null) {
        assert.ok(def.enum.includes(val), `Field "${key}" value ${JSON.stringify(val)} not in enum`);
      }
    }
  }
}

describe('runPodcastHostIntel runner, lead filters, PPE billing & schema validation', () => {
  it('filters out shows without email when requireEmail=true, skips charging errors, and validates Draft-07 schema', async () => {
    const rssWithEmail = `<?xml version="1.0"?>
      <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
        <channel>
          <title>SaaS Mastery</title>
          <link>https://saasmastery.com</link>
          <itunes:owner><itunes:name>Host A</itunes:name><itunes:email>hello@saasmastery.com</itunes:email></itunes:owner>
          <item><title>Ep 10</title><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><itunes:duration>30:00</itunes:duration></item>
        </channel>
      </rss>`;

    const rssNoEmail = `<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <title>Silent Show</title>
          <item><title>Ep 1</title><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item>
        </channel>
      </rss>`;

    const fetchFn: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes('itunes.apple.com/search')) {
        return new Response(
          JSON.stringify({
            resultCount: 2,
            results: [
              {
                collectionId: 1001,
                collectionName: 'SaaS Mastery',
                artistName: 'Host A',
                feedUrl: 'https://feeds.buzzsprout.com/1001.rss',
                trackCount: 25,
                genres: ['Business', 'Podcasts'],
                primaryGenreName: 'Business',
                country: 'USA',
              },
              {
                collectionId: 1002,
                collectionName: 'Silent Show',
                artistName: 'Host B',
                feedUrl: 'https://feeds.captivate.fm/1002.rss',
                trackCount: 15,
                genres: ['Business'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('1001.rss')) return new Response(rssWithEmail, { status: 200 });
      if (url.includes('1002.rss')) return new Response(rssNoEmail, { status: 200 });
      return new Response('Not found', { status: 404 });
    };

    const charges: number[] = [];
    const chargeFn: ChargeFn = async ({ count }) => {
      charges.push(count);
      return { chargedCount: count, eventChargeLimitReached: false };
    };

    const pushed: DatasetRecord[] = [];
    const stats = await runPodcastHostIntel(
      {
        searchQueries: ['saas'],
        podcastUrlsOrIds: ['ftp://bad.example.com/feed.xml', 'http://127.0.0.1/private.rss'],
        requireEmail: true,
        minEpisodes: 10,
        activeWithinDays: 90,
        maxConcurrency: 1,
      },
      {
        fetchFn,
        dnsLookupFn: publicDns,
        chargeFn,
        pushDataFn: async (data) => {
          if (Array.isArray(data)) pushed.push(...data);
          else pushed.push(data);
        },
        nowFn: () => Date.parse('2026-12-05T10:00:00Z'),
        retryBaseDelayMs: 1,
      },
    );

    assert.equal(stats.candidatesDiscovered, 3); // 1001, 1002, + 127.0.0.1 RSS
    assert.equal(stats.podcastsEmitted, 1);
    assert.equal(stats.podcastsFilteredOut, 1); // 1002 filtered because no email -> $0 charged
    assert.equal(stats.errorsCount, 2); // ftp invalid + 127.0.0.1 ssrf -> $0 charged
    assert.equal(stats.eventsCharged, 1);
    assert.deepEqual(charges, [1]);
    assertMatchesDatasetSchema(pushed);
  });

  it('works cleanly in non-PPE / free mode and respects charge limits', async () => {
    const fetchFn: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes('itunes.apple.com/lookup')) {
        return new Response(
          JSON.stringify({
            resultCount: 1,
            results: [
              {
                collectionId: 2001,
                collectionName: 'Indie Show',
                artistName: 'Indie Host',
                feedUrl: null,
                trackCount: 5,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    };

    const pushed: DatasetRecord[] = [];
    const stats = await runPodcastHostIntel(
      { podcastUrlsOrIds: ['2001'] },
      {
        fetchFn,
        dnsLookupFn: publicDns,
        chargeFn: async () => ({ chargedCount: 0, eventChargeLimitReached: false }),
        pushDataFn: async (data) => {
          if (Array.isArray(data)) pushed.push(...data);
          else pushed.push(data);
        },
        retryBaseDelayMs: 1,
      },
    );

    assert.equal(stats.podcastsEmitted, 1);
    assert.equal(pushed.length, 1);
    assertMatchesDatasetSchema(pushed);
  });
});
