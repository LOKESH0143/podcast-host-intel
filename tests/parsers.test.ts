import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeCadenceMetrics,
  detectOutreachSignals,
  inferHostingPlatform,
} from '../src/analyzer.js';
import {
  extractSocialLinks,
  extractValidEmails,
  normalizeActorInput,
  parseDurationMinutes,
  parsePodcastTarget,
  parseRssFeedXml,
} from '../src/parsers.js';
import { assertSafePublicHost, isPrivateOrReservedIp } from '../src/ssrf.js';

describe('parsePodcastTarget & SSRF', () => {
  it('parses Apple Podcast URLs, numeric IDs, RSS URLs, and rejects bad protocols', () => {
    assert.deepEqual(
      parsePodcastTarget('https://podcasts.apple.com/gb/podcast/saas-mastery/id1554436153'),
      {
        rawInput: 'https://podcasts.apple.com/gb/podcast/saas-mastery/id1554436153',
        kind: 'apple_id',
        appleId: '1554436153',
        countryHint: 'gb',
      },
    );
    assert.equal(parsePodcastTarget('916927819').kind, 'apple_id');
    assert.equal(parsePodcastTarget('id916927819').appleId, '916927819');
    assert.equal(parsePodcastTarget('https://feeds.buzzsprout.com/12345.rss').kind, 'rss_url');
    assert.equal(parsePodcastTarget('ftp://evil.example.com/feed.xml').kind, 'invalid');
  });

  it('blocks private IPs and DNS rebinding', async () => {
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('104.18.10.5'), false);

    const bad = await assertSafePublicHost('rebind.example.com', async () => ['127.0.0.1']);
    assert.equal(bad.safe, false);
    const ok = await assertSafePublicHost('feeds.buzzsprout.com', async () => ['104.18.10.5']);
    assert.equal(ok.safe, true);
  });
});

describe('RSS XML parsing, emails, socials, duration, and cadence', () => {
  it('parses CDATA RSS XML, filters hosting emails, extracts socials and durations', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
        <channel>
          <title><![CDATA[Founder &amp; Scale]]></title>
          <link>https://founderscale.io</link>
          <language>en-us</language>
          <description><![CDATA[Weekly interviews with SaaS founders. Apply to be a guest at guests@founderscale.io or follow https://www.linkedin.com/in/janedoe and https://x.com/founderscale. Hosted via support@buzzsprout.com.]]></description>
          <itunes:author>Jane Doe</itunes:author>
          <itunes:owner>
            <itunes:name>Jane Doe</itunes:name>
            <itunes:email>jane@founderscale.io</itunes:email>
          </itunes:owner>
          <itunes:category text="Business" />
          <item>
            <title>Ep 2: Scaling Enterprise Sales</title>
            <pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>
            <itunes:duration>00:42:30</itunes:duration>
            <enclosure url="https://cdn.founderscale.io/ep2.mp3" type="audio/mpeg" />
            <description>Today's sponsor is Acme. Subscribe to our newsletter!</description>
          </item>
          <item>
            <title>Ep 1: First 100 Customers</title>
            <pubDate>Tue, 24 Nov 2026 10:00:00 GMT</pubDate>
            <itunes:duration>1800</itunes:duration>
          </item>
        </channel>
      </rss>`;

    const feed = parseRssFeedXml(xml, 10);
    assert.equal(feed.title, 'Founder & Scale');
    assert.equal(feed.ownerName, 'Jane Doe');
    assert.equal(feed.ownerEmail, 'jane@founderscale.io');
    assert.deepEqual(feed.allEmails, ['jane@founderscale.io', 'guests@founderscale.io']);
    assert.equal(feed.totalItemsInFeed, 2);
    assert.equal(feed.episodes[0].durationMinutes, 42.5);
    assert.equal(feed.episodes[1].durationMinutes, 30);
    assert.deepEqual(feed.socialLinks.linkedin, ['https://linkedin.com/in/janedoe']);
    assert.deepEqual(feed.socialLinks.twitter, ['https://x.com/founderscale']);

    const signals = detectOutreachSignals(feed.rawTextForSignals);
    assert.ok(signals.includes('accepts_guests'));
    assert.ok(signals.includes('has_sponsors'));
    assert.ok(signals.includes('interview_format'));
    assert.ok(signals.includes('newsletter_cta'));

    const cadence = computeCadenceMetrics(
      feed.episodes.map((e) => e.publishedAt!),
      Date.parse('2026-12-05T10:00:00Z'),
      90,
    );
    assert.equal(cadence.isActive, true);
    assert.equal(cadence.publishingCadence, 'weekly');
    assert.equal(cadence.avgDaysBetweenEpisodes, 7);
    assert.equal(inferHostingPlatform('https://feeds.buzzsprout.com/999.rss'), 'Buzzsprout');
  });

  it('parses edge-case emails, socials, durations, and input normalization', () => {
    assert.deepEqual(
      extractValidEmails('icon@2x.png noreply@foo.com real@studio.co support@anchor.fm'),
      ['real@studio.co'],
    );
    assert.equal(parseDurationMinutes('35:00'), 35);
    assert.equal(parseDurationMinutes('invalid'), null);
    assert.deepEqual(extractSocialLinks('https://youtube.com/@mychannel').youtube, [
      'https://youtube.com/@mychannel',
    ]);
    const norm = normalizeActorInput({ searchQueries: ['SaaS', 'saas'], country: 'GB', maxResultsPerQuery: 999 });
    assert.deepEqual(norm.searchQueries, ['SaaS']);
    assert.equal(norm.country, 'gb');
    assert.equal(norm.maxResultsPerQuery, 200);
  });
});
