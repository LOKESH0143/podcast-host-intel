# Podcast Directory & Host Email Lead Extractor (`podcast-host-intel`)

Discover podcasts by keyword, Apple Podcasts URL/ID, or direct RSS feed and extract **verified host emails, websites, social profiles, publishing cadence, episode stats, hosting platform, and PR/sponsor outreach signals** in one fast, **browserless, proxy-free API call** — built for PR/booking agencies, SaaS marketers, **n8n** automations, and AI agents via **Apify MCP (`mcp.apify.com`)**.

Runs in **`256 MB` RAM** (`minMemoryMbytes: 256`) using Apple’s official unauthenticated iTunes Podcasts API + public XML RSS feeds (bounded `8 MB` streaming reads with DNS-validated SSRF protection) — **no headless Chromium, no residential proxies, and no external LLM keys required**.

---

## Transparent Pay-Per-Event (PPE) Pricing

| PPE Event | Free / Base | Bronze (10% off) | Silver (20% off) | Gold (30% off) | Description |
|---|---|---|---|---|---|
| `podcast-extracted` *(Primary)* | **`$0.005`** (`$5.00 / 1k`) | `$0.0045` (`$4.50 / 1k`) | `$0.0040` (`$4.00 / 1k`) | `$0.0035` (`$3.50 / 1k`) | Charged once per qualified podcast lead emitted |
| `apify-actor-start` | `$0.0001` / run | `$0.0001` / run | `$0.0001` / run | `$0.0001` / run | Standard Actor run startup fee |

- **Pay Only for Qualified Leads:** When you enable `requireEmail: true`, `activeWithinDays: 90`, or `minEpisodes: 10`, filtered-out shows are **never charged**.
- **Zero Charge for Bad Inputs or SSRF Targets:** Invalid IDs, 404 lookups, and private/SSRF feed URLs emit structured `recordType: "error"` records and are **never charged**.
- **Automatic Deduplication & Hard Budget Cap:** Duplicate podcasts across multiple keywords/IDs are deduplicated before billing; halts immediately when `maxTotalChargeUsd` (`eventChargeLimitReached: true`) is reached.

---

## Key Capabilities

1. **Multi-Source Discovery & Lookup**
   - Search Apple Podcasts across any ISO-2 country storefront (`searchQueries`, up to `200` results per query) and/or pass direct Apple Podcasts URLs, numeric IDs, or raw RSS feed URLs (`podcastUrlsOrIds`).

2. **Host Contact & Social Profile Extraction**
   - Extracts `<itunes:owner><itunes:name>`, `<itunes:email>`, `<managingEditor>`, plus emails and social profiles (`LinkedIn`, `X/Twitter`, `Instagram`, `YouTube`) from channel descriptions and recent episode show notes — automatically filtering out hosting-platform noise (`buzzsprout.com`, `anchor.fm`, `libsyn.com`, `noreply@`, etc.).

3. **Show Activity, Cadence & Hosting Intelligence**
   - Calculates `lastEpisodeDate`, `daysSinceLastEpisode`, `isActive`, `avgDaysBetweenEpisodes`, `publishingCadence` (`daily` / `weekly` / `biweekly` / `monthly` / `irregular` / `inactive`), `avgEpisodeDurationMinutes`, and infers the `hostingPlatform` (Buzzsprout, Captivate, Transistor, Megaphone, Libsyn, Simplecast, Spotify for Podcasters, Substack, etc.).
   - Flags PR & sponsor signals: `accepts_guests`, `has_sponsors`, `interview_format`, `newsletter_cta`.

---

## Input Example

```json
{
  "searchQueries": ["saas", "b2b marketing"],
  "podcastUrlsOrIds": ["https://podcasts.apple.com/us/podcast/saas-mastery/id1554436153"],
  "country": "us",
  "maxResultsPerQuery": 25,
  "requireEmail": true,
  "activeWithinDays": 90,
  "minEpisodes": 10,
  "includeRecentEpisodes": 5,
  "maxConcurrency": 5,
  "requestTimeoutMs": 15000
}
```

### Input Parameters

| Field | Type | Default | Range | Description |
|---|---|---|---|---|
| `searchQueries` | `string[]` | `["saas"]` | — | Keywords searched via Apple Podcasts iTunes Search API. |
| `podcastUrlsOrIds` | `string[]` | `[]` | — | Direct Apple Podcasts URLs, numeric IDs, or RSS XML feed URLs. |
| `country` | `string` | `"us"` | ISO-2 | Apple Podcasts storefront country code (`"us"`, `"gb"`, `"ca"`, `"au"`, `"in"`). |
| `maxResultsPerQuery` | `integer` | `25` | `1..200` | Max podcasts discovered per search query. |
| `requireEmail` | `boolean` | `false` | — | Emit & charge **only** podcasts with an extracted host/contact email. |
| `activeWithinDays` | `integer` | `null` | `1..3650` | Emit & charge **only** podcasts that published within the last `N` days. |
| `minEpisodes` | `integer` | `null` | `1..10000` | Emit & charge **only** podcasts with at least `N` episodes. |
| `includeRecentEpisodes` | `integer` | `5` | `0..20` | Number of latest episode summaries attached inside each podcast record. |
| `maxConcurrency` | `integer` | `5` | `1..15` | Max RSS feeds fetched in parallel. |
| `requestTimeoutMs` | `integer` | `15000` | `2000..60000` | Per-request timeout in milliseconds. |

---

## Output Example (`recordType: "podcast"`)

```json
{
  "recordType": "podcast",
  "status": "ok",
  "appleId": "1554436153",
  "title": "SaaS Mastery",
  "hostOrAuthor": "SaaS Mastery",
  "ownerName": "SaaS Mastery",
  "primaryEmail": "hello@saasmastery.com",
  "allEmails": ["hello@saasmastery.com"],
  "websiteUrl": "https://saasmastery.com/podcast",
  "rssFeedUrl": "https://feeds.buzzsprout.com/example.rss",
  "applePodcastsUrl": "https://podcasts.apple.com/us/podcast/saas-mastery/id1554436153",
  "artworkUrl": "https://is1-ssl.mzstatic.com/image/thumb/600x600.jpg",
  "hostingPlatform": "Buzzsprout",
  "country": "us",
  "language": "en-us",
  "primaryGenre": "Technology",
  "genres": ["Technology", "Business"],
  "explicit": false,
  "episodeCount": 100,
  "lastEpisodeDate": "2026-11-28T10:00:00.000Z",
  "daysSinceLastEpisode": 7,
  "isActive": true,
  "avgDaysBetweenEpisodes": 7.1,
  "publishingCadence": "weekly",
  "avgEpisodeDurationMinutes": 38.4,
  "socialLinks": {
    "linkedin": ["https://linkedin.com/company/saasmastery"],
    "twitter": ["https://x.com/saasmastery"],
    "instagram": [],
    "youtube": []
  },
  "outreachSignals": ["interview_format", "has_sponsors"],
  "description": "Weekly interviews with B2B SaaS founders...",
  "recentEpisodes": [
    {
      "title": "How to Scale PLG Onboarding",
      "publishedAt": "2026-11-28T10:00:00.000Z",
      "durationMinutes": 41.5,
      "audioUrl": "https://cdn.example.com/ep100.mp3",
      "episodeUrl": "https://saasmastery.com/podcast/ep100"
    }
  ],
  "rssStatus": "ok",
  "scrapedAt": "2026-12-05T15:50:00.000Z"
}
```

---

## Use with AI Agents via Apify MCP (`mcp.apify.com`)

```json
{
  "mcpServers": {
    "apify": {
      "url": "https://mcp.apify.com?actors=lokesh_chikkula/podcast-host-intel",
      "headers": {
        "Authorization": "Bearer YOUR_APIFY_API_TOKEN"
      }
    }
  }
}
```

Example agent prompt:
> *"Run `podcast-host-intel` for `searchQueries: ["b2b saas", "developer tools"]` with `requireEmail: true` and `activeWithinDays: 60`, then rank shows that have `interview_format` or `accepts_guests` signals."*

---

## Use with n8n (`Podcast Guest & Sponsor Outreach List → Google Sheets`)

Import [`n8n-podcast-host-outreach.json`](https://github.com/LOKESH0143/podcast-host-intel/blob/main/templates/n8n-podcast-host-outreach.json):
1. Runs `lokesh_chikkula/podcast-host-intel` with `requireEmail: true`, `activeWithinDays: 90`, and `minEpisodes: 10`.
2. Filters active shows with a verified `primaryEmail`.
3. Appends host names, emails, cadence, socials, and latest episode titles directly into Google Sheets for personalized PR outreach.

---

## FAQ

- **Why do some podcasts have `primaryEmail: null`?** Some hosting providers hide `<itunes:email>` by default for privacy. Set `requireEmail: true` so those shows are automatically skipped and **never charged**.
- **Does it require proxies or API keys?** No — Apple’s iTunes Podcasts API and public podcast RSS feeds are completely unauthenticated.
- **How big of an RSS feed can it handle safely?** Feeds are streamed with an `8 MB` cap and parsed deterministically in `256 MB` RAM without loading full DOM trees.
