# Automated Stream imports

Search -> filter -> preview/select multiple -> assign bot -> publish queue -> yt-dlp download -> signed Cloudinary upload -> Peebee video asset -> assigned bot's channel post -> Stream. Save the search, filters, bot, result count and interval as a scheduled rule for automatic selection and publication.

## Search app

Admin -> Settings -> Stream Studio opens the discovery workspace. Search YouTube/Shorts, TikTok, X videos, Instagram Reels or Facebook Reels by keywords. Results appear as a thumbnail grid with separate play and selection controls. Click a thumbnail to play the video inside the preview dialog, select it while watching, or move to the next/previous video. Closing the dialog removes the iframe and stops playback. YouTube previews use the privacy-enhanced player; TikTok, X, Instagram and Facebook previews use platform iframe players derived only from validated video IDs. These are previews only: published video playback remains Cloudinary. A source that disables embedded playback may require opening the original.

Filter results by maximum duration, minimum views, posting age, vertical orientation and excluded words; order by relevance, views or newest. Metadata required by an active filter must be present. Check several cards, Shift-click a range, or select all results. Selection survives filter changes and the toolbar explicitly counts selected videos outside the current filters. The sticky bulk-action bar assigns the entire selection to an active bot and queues publication. Duplicate videos are reported and skipped. Automations, bot accounts, the publishing queue and setup/settings have separate workspace tabs.

"Automate search" opens the scheduling controls. "Add scheduled search rule" copies the current search terms, platform, filters, selected bot, maximum number of new matches and interval into the Automations settings draft. Save settings and enable scheduled searches to activate it. Each rule skips known platform video IDs before taking its next results. Rules follow existing moderation unless Admin turns off both the import review requirement and applicable Channels moderation. Manual searches and selected publications still work with scheduled imports disabled.

Interactive YouTube search uses the direct provider described below; saved rules and legacy runner-mode YouTube searches use yt-dlp. TikTok keyword search uses the `clockworks/tiktok-scraper` Apify adapter because yt-dlp does not provide TikTok keyword search. X uses `apidojo/twitter-scraper-lite` with a videos-only query, Instagram uses `apify/instagram-search-scraper` in popular-reels mode, and Facebook uses `apify/facebook-search-scraper` in reels mode. Configure `STREAM_IMPORT_APIFY_TOKEN` in GitHub Actions secrets for these social searches; individual TikTok URLs/profiles can still use the URL-source downloader without that search token. Social searches are metered Apify provider dependencies. Instagram popular-reels searches can return no items for a keyword without a popular feed. Facebook may omit views, upload date and dimensions; filters requiring missing values exclude those candidates. Image-only X posts are discarded. Direct X status links, Instagram reel/post links and Facebook reel/watch/video links are accepted as URL sources; shortened/share redirect links are rejected. These sources use the existing yt-dlp transfer path and require a successful hosted download before any post is created. Vertical/duration filters find short-form candidates rather than asserting an exact YouTube Shorts classification.

## Hosted runner: GitHub Actions

The included `.github/workflows/stream-importer.yml` is the default hosted runner. It supports on-demand wakeups and a five-minute polling schedule, with one workflow run at a time. It only operates after repository variable `STREAM_IMPORT_RUNNER_ENABLED=true` is set. GitHub's own scheduler is best effort and has not been the reliable pickup for this queue, so the API Worker's existing two-minute cron also dispatches the same workflow when a download is due. That dispatch needs API Worker secret `STREAM_IMPORT_GITHUB_TOKEN` (the deploy copies the GitHub Actions secret of the same name). Configure:

The hosted runner caches Python packages and installs FFmpeg only when an explicitly selected video needs downloading; keyword searches do not wait for system package installation. The hosted workflow opts into this lazy installation through `STREAM_IMPORT_INSTALL_MEDIA_TOOLS=true`; other hosts must provide their own tools. Allow a longer task lease (for example 30 minutes) for the first hosted video while media tools are installed. A runner machine credential ignores surrounding whitespace and HTTP failures report the status code without exposing credentials.

- Repository secret `STREAM_IMPORT_RUNNER_TOKEN`: the same random machine credential as the API Worker.
- API Worker secret `STREAM_IMPORT_GITHUB_TOKEN`: a repository-scoped fine-grained GitHub token with Actions write permission, to wake the workflow when a user searches or publishes. Optional `STREAM_IMPORT_GITHUB_REPOSITORY` defaults to `Peebee-Application/Peebee`.
- Repository secret `STREAM_IMPORT_APIFY_TOKEN`: Apify token, required for TikTok keyword search only.

Without the dispatch token, queued searches wait for the scheduled run. This is asynchronous hosted execution: the app polls status and shows waiting/running/results. GitHub scheduling is best effort and may be delayed; it is not an exact-minute guarantee. Hosted minutes and provider extraction availability need monitoring. The feature's import switch, per-rule intervals, result limits and batch budget control work after the runner starts; the repository variable is the infrastructure kill switch. No secrets are committed.

Cloudinary is the canonical playback source. The original social URL is provenance, never the player URL. The downloader runs on a separate Linux/Windows machine with Python, yt-dlp, a JavaScript runtime (Node 22 in the container), FFmpeg, ffprobe and curl. No video bytes, subprocesses or long downloads run inside the Cloudflare API Worker. There is no embedded YouTube/TikTok player in this feature.

## Database and rollout

**Apply `apps/api/src/db/migrations/0180_stream_imports.sql` by hand to D1.** Existing migrations 0135 (video) and 0136 (Channels) must also be present. Until all import tables exist, Admin reports setup incomplete and the import endpoints fail closed; existing Stream and video endpoints continue unchanged. Import settings default off.

Follow `COLLABORATION.md`: checks, feature commit/push, PR merge, then deploy API and Admin from clean main matching origin/main using the existing preflight deploy scripts. Do not deploy the feature branch.

1. Configure platform Cloudinary credentials and enable video in Admin -> Settings -> Video & ads. Enable Channels and channel video publishing in Channels settings.
2. Generate a random machine credential (for example `openssl rand -hex 32`). Set it as API Worker secret `STREAM_IMPORT_RUNNER_TOKEN`, and on the downloader host. Never store the value in Git or a browser setting. Cloudinary secrets remain in the API's existing encrypted credential storage/environment; the downloader receives expiring upload signatures only.
3. In Admin -> Settings -> Stream imports, create the eight bot accounts. This action is repeatable. Four women and four men have Ugandan names, category-specific channels and an explicit automated-curator disclosure. They have no phone/email login identifiers or usable passwords. Account creation does not enable imports.
4. Add source URLs and select the bot for each. Supported URLs: individual YouTube videos/Shorts, YouTube channels (discovered from their Shorts tab), YouTube playlists, TikTok videos and TikTok profiles. Shortened TikTok redirect URLs are deliberately not accepted. Expand them before adding.
5. Save the limits, enable imports, and start the downloader. Review imported posts through the existing Channels review queue. Turning off the import-specific review requirement still respects existing Channels moderation.

## Downloader host

Build from the repository root:

```sh
docker build -t peebee-stream-importer tools/stream-importer
```

Create `/etc/peebee-stream-importer.env` with owner-only access:

```dotenv
PEEBEE_API_URL=https://api.peebee.online
STREAM_IMPORT_RUNNER_TOKEN=<same random secret as the API Worker>
```

Run one bounded batch:

```sh
docker run --rm --init --env-file /etc/peebee-stream-importer.env --memory=1g --cpus=1 peebee-stream-importer
```

For Linux scheduling, install the included `.service` and `.timer` files in `/etc/systemd/system/`, reload systemd and enable `peebee-stream-importer.timer`. The timer polls two minutes after the previous run finishes; per-source intervals and work limits come from Admin. Multiple hosts are coordinated by database leases. On Windows, install the requirements and runtime tools, and use Task Scheduler to run `python tools/stream-importer/run.py` with these two environment variables. Configure it to avoid overlapping instances.

The downloader dependency is pinned to yt-dlp 2026.11.23. Update the pin and rebuild periodically to pick up extractor fixes, and run the tests after upgrades. Social sites can change extraction requirements, rate-limit requests, remove videos, or reject downloads; such failures are retried and eventually shown in Admin. The runner has no cookie/session bypass configuration. Exact live availability must be tested on the selected host and selected source links.

## Behaviour and recovery

- All product switches, timeouts, resolution/duration/file-size limits, per-bot daily limit, discovery batch size, per-run budget, source assignments, retry policy and review requirements are saved under `settings.stream_imports_config`, validated in `settings/routes.ts`, exposed on the Admin page and activity logged.
- A source has an exclusive, expiring discovery lease. Jobs are unique by platform video ID and environment, across all sources and bots: the first discovery owns the assignment. Reassigning a source affects new discoveries; old pending jobs stop until their original assignment is restored. Already-published posts are unaffected.
- A job has an exclusive transfer lease. A deterministic Cloudinary public ID plus signed `overwrite=false` prevents duplicate uploaded assets. Retries check Cloudinary for a completed previous upload before downloading again. A stable post ID prevents duplicate publication after a lost callback.
- Cloudinary itself is queried to verify completion and media duration; a runner's claimed success or submitted playback URL is never sufficient. The runner also probes actual file duration/resolution and checks final size before upload. When a source offers only an original above the configured maximum height, it downloads within the file-size limit and resizes with FFmpeg, then probes and checks the output again. Download, probing and normalization share the configured download timeout.
- Jobs retain their bot-owned `video_assets` and `posts` associations. Creator/source credit is included by default. New posts are free and follow the existing Channels permissions and moderation pipeline. Automated accounts cannot earn view rewards, even when imports are switched off.
- Pause scheduled imports globally, pause an individual bot or disable/remove a source in Admin. Manual selections are independent of the scheduled-import switch. A scheduled transfer already in progress may finish uploading, but its completion cannot publish while its rule or bot is paused. Completed hosted media can be recovered after re-enabling.
- Failed transfers use the Admin retry policy. The downloader reports a short reason code (sign-in wall, format, timeout, Cloudinary rejection) and Admin stores the matching sentence. A job stays queued until it reaches the configured attempt limit, then becomes `failed`. A job the runner never claims becomes `failed` after the same retry window, instead of staying `queued` with 0 attempts. Exhausted jobs have a manual Retry action, which also wakes the hosted runner. A bot that is paused, over its daily limit, or missing its source assignment stays queued with that reason. Temporary downloader files are removed on success or exception; container removal clears leftovers after a crash. Provider uploads without a completed post remain reserved for retry; they are not automatically deleted. Uploads go to Cloudinary, not R2.
- Review, removing a Stream post and deleting Cloudinary media remain distinct actions. This release does not add automatic Cloudinary retention/deletion or a storage/bandwidth budget enforcement service. Use existing Cloudinary usage monitoring and explicit asset cleanup.
- Live and sandbox bot accounts/jobs are separate. Settings are shared, so select bots for the currently active environment. A sandbox import still transfers real media to Cloudinary when enabled; keep imports disabled for tests unless intending that transfer.

## Validation

```sh
pnpm --filter api lint
pnpm --filter api exec tsx --test src/stream-imports/imports.integration.test.ts src/channels/channels.integration.test.ts src/video/video.test.ts
pnpm --filter admin exec tsc --noEmit
pnpm --filter admin exec eslint app/settings/stream-imports/page.tsx lib/stream-imports.ts lib/admin-nav.ts
python -m unittest discover -s tools/stream-importer -p 'test_*.py'
# With local Admin running on port 3122 (all API calls intercepted):
node tools/stream-importer/ui-smoke.cjs
```

Tests exercise URL boundaries, settings permissions/defaults, schema fallback, idempotent bot creation, discovery leases, search recovery, filter enforcement, multi-selection, scheduled selection of unseen results, retry recovery, Cloudinary verification, bot ownership, review, deduplication, reward exclusion, transfer commands and temporary-file cleanup. They mock social downloads and Cloudinary; they do not prove that a particular social video is currently downloadable. A live local YouTube keyword-search smoke check also returned actual results with duration metadata. Before enabling unattended publishing, import one selected video on the actual runner host and verify playback, attribution and bot ownership in Stream.


## Social platforms migration and provider checks

Apply `apps/api/src/db/migrations/0181_stream_social_platforms.sql` manually, once, after merge. It rebuilds the jobs table to widen its platform CHECK while retaining every job column, ownership, leases, uniqueness and indexes. No tables reference the jobs table. The API checks the installed table definition before accepting new-provider searches or jobs; YouTube and TikTok continue on the old schema. Setup reports whether this migration is ready.

The Stream importer workflow has a `verify_platform` dispatch input (`youtube`, `tiktok`, `x`, `instagram`, `facebook`, or `all`) and a `verify_query` phrase. This runs a bounded search of at most three requested results per provider, logs only provider/count/duration coverage or error type/HTTP status, and never uploads or changes Peebee data. Optional `verify_download=true` also downloads and probes one candidate of at most 180 seconds, 40 MB and 720p per provider, then deletes the temporary file. These are diagnostic fixture limits; production limits remain controlled in Admin. It does not upload to Cloudinary or publish. Zero measurable video results fails the check. With `none` (including scheduled runs), the normal queue processor runs. A passed search check does not prove download/Cloudinary publishing; validate those separately with a selected video. A restricted Apify token must allow running these Actors and accessing their default run storages; provider plan/credit restrictions can still reject a run.

Provider contracts: [Instagram input](https://apify.com/apify/instagram-search-scraper/input-schema), [Facebook input](https://apify.com/apify/facebook-search-scraper/input-schema), [X input](https://apify.com/apidojo/twitter-scraper-lite/input-schema).


## Interactive searches

Interactive search defaults to direct API execution through Apify. It does not wait for GitHub cron or require the optional GitHub dispatch credential. YouTube discovery uses `streamers/youtube-scraper` with Shorts results; other sources use their existing provider adapters. Results are persisted in the normal search table so bulk selection and publishing continue to use the same ownership and deduplication checks. Only metadata passes through the API; downloads and Cloudinary uploads stay on the hosted runner.

`searchMode` (`interactive` or legacy `runner`) and `searchTimeoutSeconds` (10–120, default 60) are validated and activity-logged with the other Stream settings and editable under Setup. Requests and polling stop with a visible timeout; expired search leases become failed instead of spinning forever. A new direct search supersedes the current admin's pending search in that environment without touching other admins' work.

The live API needs Worker secret `STREAM_IMPORT_APIFY_TOKEN`. The existing API deployment workflow copies the encrypted GitHub secret to that Worker through Wrangler stdin after verifying clean main, without logging its value. Setup reports only whether the connection is configured. The runner still uses its own GitHub copy.

A hosted provider check can set `verify_api=true` to test the live `/internal/stream-imports/search-preview` endpoint using the scoped runner credential. This endpoint returns normalized metadata and never creates a search record, import job, upload or post. It verifies the deployed API connection rather than just the Python adapter.
