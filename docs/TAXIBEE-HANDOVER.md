# Taxibee continuation handover

Updated 29 November 2026. **Continue the existing app. Do not start over.**

> **Storage note:** The R2 deployment recommendation below predates the Cloudinary cutover in [docs/CLOUDINARY-MEDIA.md](CLOUDINARY-MEDIA.md). The API no longer binds R2. Enable R2 only if existing objects need to be backfilled; do not treat the old instruction to retain the binding as current storage guidance.

## Live rollout checkpoint — 29 November 2026

**Continue the merged work; do not recreate the app or MFA implementation.**
[PR 553](https://github.com/Peebee-Application/Peebee/pull/553) merged as
`c4f8b5e51e110c59412b41b4e478b05614e95389`. Its final CI, browser tests and
dependency audit passed. See [the security report](security/TAXIBEE-MFA-2026-11-29.md).

The shared deployment [run 46263209802](https://github.com/Peebee-Application/Peebee/actions/runs/46263209802)
completed every frontend job successfully; **the API job failed**. The direct
Cloudflare API identified the blocker: code **10136**, “R2 binding error for
bucket 'peebee': Please enable R2 through the Cloudflare Dashboard.” Listing
R2 buckets independently returns HTTP 403/code 10042 with the same instruction.
The deployment token is active with the required permissions. Retrying and
inheriting existing bindings did not permit deployment. Do not remove the R2
binding or enable public backend previews as a workaround.

- The owner must enable R2 in the [Peebee Cloudflare account](https://dash.cloudflare.com/5b3ae942adb5457f1fa4d7f5effbf3ff/r2/overview).
  This requires Cloudflare dashboard setup; no billing changes were made by the agent.
- API production remains on version `b6a04157-7915-4315-bc5a-a7e6abdd65a8`.
  The new MFA/password/guest/push API protections are **not yet live**.
- Taxibee frontend/Worker deployed from verified clean main `c4f8b5e5`, active
  version `627248fa-b835-4b1a-a8dc-39a96d48197a` (100%). Other web frontends
  are also published. This does not mean the blocked API security release is active.
- Migration **0177_mfa_and_step_up.sql** was manually applied successfully;
  four additive security tables/indexes exist. An operator audit records it.
- API and Taxibee workers.dev/version previews are disabled and read back false/false.
  The custom API domain still works. An operator audit records closing API previews.
- No `security_policy` setting has been written: enrollment/payment enforcement
  remains at the default off state. Do not claim deployment or activation from source alone.

After R2 setup, verify its API reports success, then deploy the API from clean,
current main through the usual preflight. Prefer a fresh manual workflow:

```sh
gh workflow run deploy.yml --ref main -f apps=api -f target=live
# Wait for successful deployment, then publish the compatible native screens:
gh workflow run customer-mobile-bundle.yml --ref main
```

The Android/native publisher repair is already merged: it provisions a masked
per-run publish credential using existing scoped deployment access if no dedicated
publish token is configured. No GitHub secret-management access is needed.
Verify the actual live customer update manifest and checksum before enabling payment
checks. This is a delivery/build step, not a reason to rewrite any app code.

Only after API/web/native readiness: validate and persist the security policy
with an operator audit (enable enrollment/payment step-up; initially keep mandatory
staff MFA and mandatory payment MFA off). The owner enrolls their own authenticator
and saves recovery codes privately before requiring staff MFA. Never generate the
owner's factor or request secrets/codes in chat. Continue the explicit remaining
security review in the report; there is no claim of an unattackable application.

## Retained evidence on the same cloud machine

`/workspace/.onboarding/peebee/` contains the applied-schema, closed-preview,
blocked-rollout and live-check JSON records. `/tmp/security-mobile-main-build.log`
records the fresh native bundle build from main; `apps/customer-mobile/www/` is
build output, not application source. `/tmp/mfa-lazy-dependencies.patch` is a
**discarded diagnostic experiment**, not a required fix: the R2 error established
the real deployment blocker. Do not reapply it or redo the implemented security work.

## Current security continuation — read before the historical notes

The original implementation below has already been merged and substantially
expanded. It is historical context, not a request to recreate the app, its
artwork, integrations, or branding.

- Fetch GitHub and inspect current `origin/main`, PRs, workflow runs and local
  status before acting. Preserve all local work and follow `AGENTS.md`.
- Security phase 1 is merged in [PR 550](https://github.com/Peebee-Application/Peebee/pull/550),
  merge commit `1a2b4076c02b10a0e643d91cd75bbbdc191015da`.
  It introduces HttpOnly cookie sessions, origin checks, fixed upstream,
  safe payment URL handling, trusted client IP forwarding and Hono patches.
- Security phase 2 is [PR 551](https://github.com/Peebee-Application/Peebee/pull/551),
  branch `codex/taxibee-security-phase2`. It removes inline JavaScript from
  Taxibee's enforcing CSP, replaces source handlers with explicit listeners,
  patches Next.js/OpenNext/tooling and adds continuous dependency audits.
  Inspect whether this PR has merged; do not reimplement its changes.
- Read [the security report](security/TAXIBEE-2026-11-28.md) for evidence,
  limitations, remaining findings and Cloudflare changes. The latest local
  audit had zero known advisories in both production and the full workspace.
- Phase-1 API deployment succeeded in GitHub run `46183147043`.
  Explicit Taxibee live release was requested in run `46183458283`.
  Check their actual status and newer releases; a requested release is not
  proof of publication. Deploy only clean `main` matching `origin/main`.
- Cloudflare readback confirms zone minimum TLS 1.2 and Taxibee-host-scoped
  Cloudflare Managed Free Ruleset execution. Do not overwrite unrelated
  Cloudflare configuration or rotate shared secrets during continuation.
- Full phase-1 CI passed, including the real P2P browser fixture. Local audio
  checks could not generate ICE network candidates. Phase-2 CI reruns the
  full suite. The Customer OpenNext Worker build passed locally with patches.
- The user authorized deployment and security hardening autonomously. They
  asked for bank-grade/unattackable security; explain that no system is
  unattackable and do not claim certification. MFA, authenticated independent
  testing, recovery drills and the report's open findings remain necessary.
- No new database migrations were added. Do not provision a separate backend,
  duplicate users/databases, weaken tests, bypass deployment preflight, or
  ask for secrets in chat. Use the existing environment secrets securely.

## Historical implementation handover — 23 November 2026

## Read first

- Repository: `Peebee-Application/Peebee`, local checkout `/workspace/Peebee`.
- Implementation branch: `codex/taxibee-customer`.
- Implementation commit: `7fd72cd1391ac3ae7f30aaabd3137645c30987a0`, pushed to GitHub.
- App: `apps/taxibee`. Read its `README.md` and this repository's `AGENTS.md`
  and `COLLABORATION.md` before doing anything.
- Reference: existing checkout `/workspace/flyexpress`, repository
  `xristo7/flyexpress`, commit `84e0470fb20f506d253068208fa25844b0a4f796`.
- `xristo7/flyexpressprojections` is a different selected repository, not the
  customer UI reference. Do not modify it for this task.

Fetch and inspect Git status, branch, upstream, commits and PR state. The
handover itself is a later commit on the same branch. If this PR has since
merged, continue from current `origin/main` and preserve the merged work.
Do not reset, clean, overwrite, recreate the app or recreate its assets.
Read the existing diff before making changes. Use the existing isolated
checkout unless concurrent work requires otherwise under repository rules.

## User's approved scope

Create an independent customer app called **Taxibee** at
**https://taxibee.peebee.online**. First reproduce the complete Fly Express
mockup, changing its branding to Taxibee/Peebee: official Peebee symbol,
black, gold, charcoal and cream. Preserve layouts and flows; later design
modifications wait until the user reviews this replica.

Taxibee is another frontend for Peebee's existing TaxiPress taxi service.
It must share the same users, API, wallet, bookings and database. Do not
provision a separate backend or database. The user approved retaining the
original JavaScript UI while using TypeScript for the API integration.
The user authorized proceeding autonomously; do not repeat design approval
questions or ask for credentials already available. Never bypass required
platform/repository protections or expose credentials.

## Already implemented — reuse it

- Original HTML/CSS/JavaScript screens copied and rebranded in `public/`.
  Source demo passwords/local account provisioning were removed.
- Official Peebee SVG logo and finished rebranded fleet, driver and
  onboarding artwork are committed under `public/assets/`. **Do not spend
  credits regenerating these assets.** Seat layout geometry remains the
  original source, with positioned identity overlays to preserve hotspots.
- `src/live.ts`: typed adapter using the existing shared Peebee API client.
  Supports customer authentication, TaxiPress queues/bookings, wallet and
  mobile-money/cash payment requests, server-issued ticket codes, cancellation,
  wallet top-ups and display-name updates. Browser sessions are per-origin;
  user identities and backend records are shared, not duplicated.
- `src/worker.mjs`: fixed-origin `/api/v1/*` gateway to
  `https://api.peebee.online/v1/*`. Forwards customer bearer authentication,
  drops cookies, prevents customer-response caching, adds security headers,
  and returns a safe 502 on upstream connection failures.
- Full reference mockup available at `/?preview=1` → **Enter design preview**.
  A persistent banner identifies sample data. Preview never authenticates or
  writes through the API.
- All icon/map/barcode/QR code libraries are bundled locally.
- Root scripts: `dev:taxibee`, `build:taxibee`, `test:taxibee`, `deploy:taxibee`.
- Wrangler configuration creates only Worker `peebee-taxibee` and custom
  domain `taxibee.peebee.online`, in Peebee account
  `5b3ae942adb5457f1fa4d7f5effbf3ff`. No DB migrations or modifications to
  existing Peebee frontends/API were made.

## Important limits — do not overstate completion

As of this handover, implementation is committed and pushed. **It has not
been merged or deployed.** Recheck the PR/deployment state before acting;
another agent may have advanced it after this document was written.

The full UI replica is in design-preview mode. Live backend parity does not
cover every simulated mockup service. The existing TaxiPress API does not
provide the mockup's numbered-seat allocation, bundled return packages,
corporate/voucher demo payments or synthetic traffic tracking. Separate
parcel/charter simulators are also not connected here. Live mode blocks
fake success and sends unsupported services to Peebee. Read the app README
for the exact scope; never describe every mockup feature as production-ready.

Authenticated real-production customer flows and real payment settlement
have **not** been exercised. Browser integration tests use API fixtures,
not real customer records. Do not spend live money just to test.

## Verified checks — do not repeat without a reason

- Production build and TypeScript check passed.
- Four gateway tests passed: auth/cookie/cache handling, write forwarding,
  status preservation, fixed routing and safe upstream errors.
- Chromium mobile/desktop smoke tests passed: replica screens, 14 passenger
  seats and disabled driver control, preview makes no API writes, rejected
  login, shared customer/booking payloads, wallet payment, server QR/code,
  persistence after reload, loaded assets and no horizontal overflow.
- Reference comparison at 390px and 1440px showed identical measured bounds
  for search, services, departure cards and wallet cards. This is not a
  claim that every pixel of every screen was independently certified.
- All literal local media references resolve. Classic-script syntax passed
  via `node --input-type=commonjs --check < public/script.js`. Do not check
  the legacy file as an ES module: the original contains duplicate function
  declarations valid in its classic-script context.
- Git diff whitespace check passed. Lockfile changes are scoped to the new app.
- Direct production API request without a customer token returned expected
  401. Local Workerd cannot resolve external hosts in this proxy-only cloud
  runtime; that produced a diagnosed local gateway 502, not a production
  authentication failure. Cloudflare production networking is still to verify.

## Access already configured

- GitHub reads, API access, and push access verified for this repository.
- `CLOUDFLARE_API_TOKEN` securely bound in the published environment, restricted
  to `api.cloudflare.com`. Token validity and account/zone reads verified.
- `peebee.online` zone is active. At the last read there was no
  `peebee-taxibee` Worker and no `taxibee.peebee.online` DNS record.
- Write permissions for actual Worker/custom-domain deployment remain to be
  verified by performing that deployment. Do not print secret values or
  copy them into files. Reuse injected credentials; inspect names/status only.
- Network destinations configured: `api.github.com`, `api.cloudflare.com`,
  `*.peebee.online`, `*.workers.dev`, plus package-manager presets.

## Next actions, in order

1. Check current Git/PR status and read this app's existing files. Do not
   reimplement or regenerate anything already present.
2. Open or reuse a PR from `codex/taxibee-customer` to `main`. The suggested
   description is also in `/tmp/taxibee-pr.md` if the same machine remains.
   Include the distinction between full design preview and live API scope.
3. Review the change and merge through the PR, respecting branch protections.
   Do not bypass `scripts/preflight-deploy.mjs`.
4. Switch to a clean local `main` matching current `origin/main`. Run
   `pnpm deploy:taxibee` with available Cloudflare authentication. This deploy
   must only affect the new Worker/domain; preserve other Peebee services/DNS.
5. Verify HTTPS, DNS/custom-domain attachment, root/preview HTML, scripts and
   assets, the gateway's expected unauthenticated 401, and browser rendering
   with no JavaScript exceptions. Do not equate an upload with a working site.
6. Give the user the live URL and preview URL for replica review, PR/commit,
   test evidence and the precise remaining backend limitations. Do not begin
   a redesign before their review.

## Commands and retained local resources

Use Node >=22 and the pinned pnpm 9.15.0. This machine has Node 24 and pnpm at
`/workspace/.onboarding-tools/node_modules/.bin/pnpm`; add that directory to
PATH. Dependencies are installed. Only reinstall if missing or changed.

```sh
cd /workspace/Peebee
pnpm --filter taxibee build
pnpm --filter taxibee typecheck
pnpm --filter taxibee test
pnpm --filter taxibee test:browser
```

Browser tests expect a dev server at port 3015 and `/usr/bin/chromium`.
Override `TAXIBEE_TEST_URL` and `CHROMIUM_PATH` if needed. Startup:

```sh
XDG_CONFIG_HOME=/workspace/.onboarding/config WRANGLER_SEND_METRICS=false \
  pnpm --filter taxibee exec wrangler dev --port 3015
```

Restart this dev server after a build adds/removes assets: its asset manifest
can otherwise retain an older file list. Processes do not survive snapshots.
The proxy environment requires writable npm cache/config paths under
`/workspace` or `/tmp`; do not disable TLS or checksum verification.

On the same machine, screenshots are in `/tmp/taxibee-evidence/`, the reference
layout comparison script in `/tmp/taxibee-compare.cjs`, and logs in
`/tmp/taxibee-dev.log`. The source reference server was started on port 3005.
Treat these as optional retained evidence, not files guaranteed in a new task.
