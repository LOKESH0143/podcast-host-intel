# Deploy & Monetize `podcast-host-intel` on Apify Store

## 1. Create GitHub Repo & Push

Create an empty repository named `podcast-host-intel` at:
`https://github.com/new?name=podcast-host-intel&visibility=public`

Then push from `/Users/lokeshchikkula/MoneyCreate/podcast-host-intel`:
```bash
git remote add origin https://github.com/LOKESH0143/podcast-host-intel.git
git push -u origin main
```

## 2. Link & Build in Apify Console

1. Open Apify Console → **Actors → Create new → Link Git repository**.
2. Paste `https://github.com/LOKESH0143/podcast-host-intel` (branch `main`).
3. Click **Build** and run 1 test with the default prefilled input (`searchQueries: ["saas"]`, `maxResultsPerQuery: 10`).

## 3. Configure Pay-Per-Event Monetization

In **Publishing → Monetization → Pay per event**:

1. **Delete** `apify-default-dataset-item`.
2. Keep `apify-actor-start` at **`$0.0001`**.
3. Add **`podcast-extracted`** (**Set as Primary Event**):
   - **Event title:** `Podcast lead extracted`
   - **Event description:** `Charged once per qualified podcast lead emitted (including host/owner contact emails, website, social links, publishing cadence, episode stats, hosting platform, recent episodes, and PR/sponsor signals). Filtered or invalid entries are not charged.`
   - **Pricing (per 1,000):** No tier `$5.00` / Bronze `$4.50` / Silver `$4.00` / Gold `$3.50`

## 4. Store Listing Metadata

- **Title:** `Podcast Directory & Host Email Lead Extractor`
- **Categories:** `Lead generation`, `Marketing`, `Business`
- **SEO Keywords:** `podcast scraper`, `apple podcasts api`, `podcast host emails`, `podcast rss scraper`, `podcast guest booking leads`, `pr outreach leads`, `podcast directory`
