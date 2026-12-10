# Unified Peebee Provider app

## Product and account model

One installable app at `provider.peebee.online`, using the customer app's actual
shared login, registration, Google sign-in, recovery and verification interface.
A person selects a service and account, then uses its existing operational screens.

Identity remains `users`/`user_roles`. Business accounts and memberships remain in
their existing domain tables. Merchant, Food, Work, Learn, Car owner/driver, Rider,
Pharmacy and Fuel requirements and approval states remain independent. Selecting
an account never grants permissions or changes an approval. Adding a missing base
profile requires explicit consent; fuel linking requires the existing code/PIN
proof and explicit consent, and cannot replace another person's link.

## Ordered implementation plan

1. **Shared identity and account discovery — implemented.** Authenticated directory,
   environment filtering, membership checks, multiple accounts, separate car roles,
   optional-schema handling, session restoration and shared customer login UI.
2. **Shared shell and Merchant — implemented.** One header implementation, account
   selector, common navigation appearance, original domain tabs and service controls.
   Merchant selection is isolated per tab and every request retains ownership checks.
3. **Independent service onboarding — implemented using existing workflows.** Source
   onboarding, document forms, verification and review queues are mounted in the
   unified app. Rider documents do not become merchant requirements. Pharmacy remains
   approval-controlled. Fuel identities are linked only after credential proof.
4. **Remaining services — integrated.** Food, Work, Learn, Car, Rider, Pharmacy and
   Fuel run under their own paths on the same origin. No iframe or copied operational
   screens. Account-scoped Food/Work/Pharmacy queries narrow existing ownership checks.
5. **Installation and release infrastructure — implemented.** One PWA manifest,
   network-only service worker, push deep-link routing, Cloudflare gateway, service
   bindings, sequential builds and main-only release workflow. Admin activation defaults
   off. Production release and real-device acceptance remain release gates below.

## Runtime architecture

Next.js multi-zones preserve all eight source applications, their auth providers,
CSS, guards, navigation and business logic. Hosted builds use these base paths:

| Service | Source app | Path |
| --- | --- | --- |
| Merchant | merchant | `/merchant` |
| Food | restaurant | `/food` |
| Work | work | `/work` |
| Learn | learn | `/learn` |
| Car | partner | `/car` |
| Boda rider | rider | `/rider` |
| Pharmacy | pharmacy | `/pharmacy` |
| Fuel | gas | `/gas` |

Within a service, Next.js routes normally. Between services, full document navigation
unloads the previous app's subscriptions, stores and location watchers. The common
header retains original specialist controls under **Service controls**. Each domain
still decides its tabs from its existing permissions, mode and Admin module settings.
Standalone builds retain their original behavior.

A scoped provider token shares the parent login's session ID and expiry. Revocation
therefore invalidates its sibling service tokens. Fuel tokens retain their narrower
actor permissions and additionally validate the bound parent identity/session. No
phone-number matching or silent identity linking is used.

The gateway forwards only fixed zone bindings. Root-relative legacy media assets
resolve using a same-origin referring zone; this does not proxy APIs or arbitrary
hosts. All manifests and service-worker paths resolve to the one root installation.
No account responses, credentials or documents are cached offline.

## Creator Studio

Creator Studio is an independent service in the Provider picker at `/studio`.
It runs inside the Provider entry app and shares the existing Customer Studio
screens, channel records, publishing, broadcasts, and earnings APIs. The
Provider header and bottom tabs apply throughout Studio. Public viewing opens
the Customer viewer, while authoring and live host controls stay in Provider.
Access follows the Unified Provider app switch and Admin's existing Channels
settings. No schema changes are required.

## Commands and rollout

- `pnpm dev:provider` starts root, eight hosted zones and the local gateway on 3014.
  Run the API separately on 10000. Set `NEXT_PUBLIC_API_URL` if needed.
- `pnpm build:provider` builds the zones sequentially, then the root.
- `node scripts/provider.mjs bundle` also creates all OpenNext Worker bundles.
- `pnpm check:provider` builds and typechecks each hosted app.
- `pnpm deploy:provider` runs deployment preflight, then builds/deploys zones, root
  and finally gateway. It requires clean `main` matching freshly fetched `origin/main`.
- GitHub **Deploy unified Provider** is manual and main-only. It uses the repository's
  Cloudflare secrets and the same preflight. Deploy the API before enabling the app.

Admin → Services → Hive → Unified Provider app controls `provider_app_enabled`
(default `0`). Existing service switches remain authoritative. No new migration is
required: fuel uses the existing nullable `user_id` links. Missing optional schema
produces an explicit unavailable state. Future migrations must be applied by hand.

Keep legacy applications available during rollout. Disable the Provider module to
stop new workspace entry without affecting those legacy apps.

## Verification and release gates

Local verification has covered production compilation of all eight hosted apps and
root; real browser sign-in and entry to each workspace; multiple merchants; separate
car roles; rider document requirements; linked fuel manager entry; and targeted API
security, ownership, onboarding, session-revocation and gas tests. The fixture API
uses disposable local data, never live business records.

Before general rollout, verify Cloudflare bundles and deployment, real Google OAuth
origin configuration, email links, uploads, payment/bank returns, push delivery and
installation on supported phones. Exercise real operational transactions in staging,
including switching during a job and session expiry. Existing business workflows
are reused; browser entry tests do not prove every transaction or device behavior.

The delivered installation target is the PWA. No native APK/IPA or app-store listing
is claimed. Native packaging and background location/push parity require a separate
mobile acceptance pass before store distribution.

Practice remains within the active service across document navigation. Switching back
to the service selector exits practice; signing out discards saved practice credentials
before clearing service sessions. Real fuel credentials are isolated per tab. Storage
regression tests cover identity changes, stale accounts, practice separation and request
headers. Release tooling pins patched cross-spawn and Capacitor tar dependencies; the
archive update was checked against all five Capacitor platform/plugin templates.
