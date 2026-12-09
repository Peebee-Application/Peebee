# Unified Peebee Provider app

## Outcome

One installed provider app and one Peebee identity. A person can operate a shop,
food business, boda, car, service business, school, fuel station and pharmacy.
They choose an account to work in and can switch without losing another account.
The header is shared. Bottom navigation has a consistent appearance and changes
to the tools of the selected service and staff membership.

This is a staged migration of the existing apps, preserving their functionality.
An app that only links to the old sites is an interim step, not the finished product.

## Account model and boundaries

- Identity: existing `users` and `user_roles`; do not add a role for every business.
- Service account: keep the existing domain record (`merchants`, `restaurants`,
  `riders`, `car_partners`, `work_providers`, `edu_schools`, pharmacy approvals).
- Membership: account owner, manager, cashier, driver, teacher or staff. Resolve
  permissions from the source domain on every operation.
- Workspace: service type + account ID + membership + live/practice environment.
  Car owner and driver contexts remain distinct even for the same user.
- Approval belongs to the service account. Merchant approval never grants rider
  verification, pharmacy approval, teaching permissions or fuel dispensing rights.
- Selection is UI state, never an authorization grant. Suspended and pending
  accounts remain visible for remediation; operational access stays domain-controlled.

## Delivery plan

### 1. Entry point and account discovery (implemented in this PR)

- New `apps/provider` Next.js app, manifest, shared header and bottom navigation.
- Existing password sign-in and email registration; session validation on restoration.
- Catalogue of eight provider types; read-only `GET /v1/providers/accounts` discovers
  existing memberships for the authenticated identity only.
- Multiple business accounts and separate owner/driver statuses; preserve raw domain statuses.
- Existing Admin module switches control service availability. No new fees,
  verification rules, limits or approval policies are introduced.
- Check optional tables before querying. Missing migrations produce an explicit
  account-lookup-unavailable state, not a failed legacy endpoint.
- Fuel station access is explicitly separate: its existing code/PIN identities
  are not inferred from phone numbers or silently attached to users.
- Continue links preserve existing apps during migration. Authentication and
  selected account do **not** transfer across their origins yet.

Run `pnpm dev:provider` (port 3014) alongside `pnpm dev:api`. Set
`apps/provider/.env.local` using its `.env.example` if needed.
This increment adds no database migration and no production deployment target.

### 2. Shared shell and first complete service: Merchant

Extract reusable merchant screens and domain providers, then mount under
`/merchant/[accountId]/*` in the provider app. Keep existing merchant routes as
thin wrappers around the same screens so both apps remain usable during rollout.
The shell owns header, service/account selector, safe-area spacing, notifications,
theme, session, install prompt and bottom navigation. Domain modules supply their
navigation and screens. Avoid iframes and wholesale copies of business logic.

First navigation adapters: Merchant (Home, Sales, Products, Wallet, Business),
Food (Orders, Menu, Wallet, Business), Rider (Jobs, Activity, Wallet, Account),
Car (Trips, Vehicles, Earnings, Account), Work (Jobs, Services, Team, Earnings),
Learn (Schools, Courses, Classes, Account), Fuel (Redeem, Dispenses, Shift, Account),
Pharmacy (Prescriptions, Inventory, Account). Audit these against current routes
and membership permissions before enabling each adapter; do not invent dead tabs.

Acceptance: existing merchant onboarding, outlet/staff selection, orders, product
editing, payments, wallet and settings work inside the provider origin. Opening
a second business changes all request scoping and clears the first business's data.
Document workflow parity against the old app before marking the adapter complete.

### 3. Onboarding and adding another provider service

Reuse each domain's forms and submission APIs inside the shared app. Show a
service-specific checklist returned by its existing verification settings/schema.
Rider identity/vehicle documents, merchant business details, food premises/menu,
Work service skills/zones, school details, pharmacy licensing and station/outlet
credentials remain independent. Required fields must come from Admin-controlled
policies; any new policy needs settings validation, Admin UI and activity logging.

Reuse `/auth/profiles/activate` with explicit consent when an additional base
customer/rider profile is needed. Switching to an already-held profile must not
silently create a new application. Reuse source review queues and remediation.
Design a verified, audited fuel identity-linking flow; code/PIN credentials must
not be converted to normal user tokens by this frontend.

Acceptance: an existing merchant can apply as a rider, see a pending rider
checklist and continue trading as a merchant; rejection/suspension in one domain
does not change another. Retries cannot create duplicate applications.

### 4. Move the remaining provider apps

Migrate Food, Work, Learn, Car, Rider, Pharmacy and Fuel in small parity PRs.
Extract service-specific CSS into scoped modules to prevent global style collisions.
Keep one active service context; abort requests, reset caches, disconnect old
subscriptions, stop location/watchers and remove stale account headers on switching.
Guard dirty forms and in-progress transactions; ongoing rides/jobs remain server
records and must not disappear when their screen unmounts.

Acceptance for every service: common header and bottom navigation, valid deep
links, correct permissions, documents, notifications, uploads and payment flows;
no other workspace's data visible after switching, signing out or session expiry.

### 5. Packaging and controlled rollout

Add Cloudflare provider worker/domain, preview integration and Admin-controlled
rollout settings with a safe default. Ship API and frontend from merged, clean
`main` using deployment preflight. Apply any future migrations by hand; every
new hot path must tolerate their absence until applied.

Add provider mobile packaging only after domain parity. Verify push notification
deep links carry the correct service/account context and still require membership.
Move legacy links gradually and retain rollback routes until adoption/parity is
verified. Do not retire old apps or change production DNS in this foundation PR.

## Verification

Directory tests cover identity and environment isolation, revoked memberships,
pending/suspended statuses, multiple businesses and missing optional tables.
Provider build, lint and TypeScript checks cover the initial app. Later phases
must add browser/API/data checks for the complete service being migrated, including
cross-account access attempts and switch-during-request races.

## Remaining work after this increment

In-app operational screens, domain-specific bottom navigation, in-app onboarding
checklists, fuel identity linking, Google/MFA recovery flows, production routing,
native packaging and full workflow parity remain planned work. No service is
claimed to be migrated merely because it appears in the selector.
