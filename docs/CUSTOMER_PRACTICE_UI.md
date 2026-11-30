# Customer practice: standalone UI

The Customer app's `/practice` and `/services/hire/practice` pages are standalone visual simulations. They require no sign-in. They do not create a practice token, call an API, read settings, access account data, or use browser persistence. A reload or document exit discards the React state. The other apps still use the older practice implementation until their individual rebuilds.

## Navigation and coverage

The home page groups fictional journeys into Ride, Buy & eat, Deliver, Work & services, Learn, Discover, Wallet and Account. Home, Activity, Wallet, Messages and Account are navigable within the same document. Each journey has editable sample fields, review screens, a simulated outcome, cancellation and a receipt in session-only Activity. Back preserves selections. Restart clears the session. Every journey exposes normal, empty and failed-action states, with retry preserving inputs.

- Ride: boda, car, rideshare, selfdrive collection/return, moving, VIP, ambulance transport, Taxipress seats/tickets/boarding.
- Buy & eat: shopping lists, groceries, stores/products, deals, cart/saved lists, guest checkout, restaurants, kitchens, street food, juice, bakeries, pharmacy request/review and substitutions.
- Deliver: parcels and concierge collections, payment preview, tracking and handover.
- Work & services: cleaning, laundry, repairs, worker booking, Hire activities/contracts/plans and space bookings.
- Learn: course browsing/enrolment, study/quiz/tutor/certificate previews, classroom activities/homework/parent participation, school-fee preview and course drafting/resources/private study/publishing.
- Discover: TV/viewer controls, Spotlight/channel actions/comments, creator studio/post/broadcast/member/earnings previews and contributions to causes.
- Wallet: add/send/withdraw, shared wallets, travel allowances and transaction/receipt forms.
- Account: sign-in/registration/recovery/verification previews, orders/history/tracking, conversations/call controls, profile/saved places, preferences/security, safety/trip sharing, support/disputes and notifications.

These are basic screen simulations, with no operational validation engine, real calculations, streaming, maps, uploads, device permissions or external handoffs. Prices, balances, availability and status choices are labelled fictional examples rather than platform rules. No practice completion is reported to the backend.

## Isolation boundary

`CustomerRuntime` selects the URL boundary before rendering providers. `LiveCustomerRuntime` is dynamically imported only for live routes; practice imports React, its own catalogue, and its CSS module. Auth, calls, push, installation prompts, polling, module/settings requests, and service-worker registration are excluded. The early theme script skips its saved-theme lookup on both practice entry URLs. Entry buttons perform full document navigation to unload live effects; the Exit practice link opens the live account page with a fresh document.

Practice responses set `connect-src 'none'` and disable camera, microphone and location permissions. A service worker already controlling the browser bypasses its Cache Storage handlers for practice documents and assets referred by practice. Ordinary delivery of HTML, JavaScript, CSS and icons still requires loading the app; the browser's own handling of these static resources is distinct from persisting practice state.

Admin's existing practice setting continues to control discovery buttons in the live app. It is deliberately not consulted inside the standalone preview; direct practice URLs remain accessible without a settings request. A change to Admin settings does not affect an open practice session.

The live Customer API no longer installs the shared practice interceptor. Before loading the live identity or reading its token, it retires any legacy practice flag and restores a saved live-session backup locally. This migration runs only in the live app. Backend practice machinery stays in place for apps that have not yet been rebuilt. No database migration is needed.

## Checks

From the repository root:

```sh
pnpm --filter customer exec tsc --noEmit
pnpm --filter api exec tsx --test ../customer/lib/live-session.test.ts
node --test scripts/customer-practice-cache.test.mjs scripts/home-image-cache.test.mjs
pnpm --filter customer build
pnpm --filter customer exec playwright install chromium
pnpm --filter customer test:practice
```

The browser test launches a local production server on port 3107. `PRACTICE_BASE_URL` can point it at an already-running production server. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` optionally selects an existing Chromium executable. Screenshots go to ignored `apps/customer/test-results/`.

The test walks every catalogue journey, forbids storage reads/writes, cookies, fetch/XHR/WebSocket/EventSource/beacons, service-worker registration and device access, and rejects external/API requests. It also checks editable selections/back, empty/error recovery, cancellation, restart, refresh, Hire entry, signed-out access and viewport overflow. The service-worker test separately exercises a worker inherited from a previous live visit.
