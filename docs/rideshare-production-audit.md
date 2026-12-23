# Ride Share audit

Original reproduction baseline `817e7662eed5a9da9633ba919305819cd241eb68`. PR #911 merged during the audit. Its deterministic reservation list, deferred matching, search bounds, destination picker, payment protections and tests are integrated here. The observations below describe the original baseline. All examples use local fixtures. No production acceptance is implied.

## Entry points and boundaries

* Customer searches in `apps/customer/app/carpool/page.tsx`. The optional destination picker filters direct trips by route endpoints and Kampala service date. The API also supports coordinates at both ends. These are direct scheduled journeys. Each reservation occupies its seats for the entire trip. No intermediate stops, detours, segment reuse or accessibility guarantees are offered.
* Partners publishes in `apps/partner/app/trips/page.tsx`. The assigned driver hosts the trip. Each passenger has a separate order rendered through `apps/partner/components/ActiveRide.tsx`. There is no open driver auction for these tickets.
* `apps/api/src/car/carpool.ts` owns trip and ticket operations. The transaction uses the order creation path in `apps/api/src/orders/routes.ts` and the D1 batch helper in `apps/api/src/db/client.ts`. No migration is included. The atomic conditional write serializes both capacity and active membership for a trip. Existing duplicate bookings need manual reconciliation. Never delete a duplicate with a collection.
* Peebee Checkout handles collection and wallet payment. Existing payment processing and cancellation logic remains in `apps/api/src/payments` and `apps/api/src/orders/time-fees.ts`. The split remains in `apps/api/src/car/service.ts` and the provider ledger in `apps/api/src/wallet/provider-work-wallet.ts`.
* Admin controls live in `apps/admin/app/settings/car/page.tsx` and `apps/api/src/lib/settings.ts`. The service switch, seats per booking, cutoff, payment window, radius and repeat weeks remain configurable.
* Customer UI Practice uses `apps/customer/lib/practice/bootstrap.ts` and `packages/shared/src/practice-runtime.ts`. Its browser memory is disposable. Server Practice uses sandbox records. A full reload of the isolated UI starts another simulation.

## Reproductions and repairs

| Reproduction | Baseline observation | Repair |
| --- | --- | --- |
| In Customer UI Practice select two UGX 6,000 seats and confirm UGX 12,000. | Chromium showed Ride booked, PIN and Pay now together. | Check the ticket and collection in `apps/customer/app/orders/[id]/page.tsx`, redirect stale checkout in its pay page, render `CarpoolSeatSummary` inside `RideJourney` and expose paid holds in Practice. |
| Send two parallel one-seat requests for the same passenger with spare capacity. | Both returned 201. | Batch the capacity claim, order, booking, seat and assignment. The losing duplicate reads the winner. Cancellation allows a subsequent booking. |
| Switch environments with the same driver ID, list trips and cancel a foreign trip. | Two foreign trips were visible and cancellation returned 200. | Scope trip, linked booking, order, host manifest and driver/owner history queries in the API car and order routes. |
| Depart and complete with unpaid bookings. | Both transitions returned 200. | Conditional trip writes check boarding, payments and independent settlements, including nonzero owner and driver wallet credits. |
| Use the regular driver order cancellation action on a passenger hold. | It returned 200 and detached the assigned driver. | Reject general rematching for a shared ticket. Report missing passengers on the manifest. |

## Operating rules

A trip moves from open to full when capacity is exhausted. A released seat can reopen a full trip. Only an empty trip can be cancelled directly. Departure requires all active orders to be boarded and payment resolved. Completion requires each remaining passenger to have settled. Invalid transitions return a conflict.

A ticket begins at Match with a deadline. A pending or unknown payment blocks expiry. Verified collection confirms payment. Cash confirmation is shown separately. Pickup, boarding, handover and settlement use existing order stages. Cancellation and expiry release only that booking. After the scheduled departure and the existing pickup waiting period, the host can record a no-show against an arrived order. This is evidence for review. It does not settle, refund or cancel the booking. Support must resolve an exception before the trip can close. A late passenger can still board.

## Verification and outstanding acceptance

Run the Car, Practice and world-ride tests from `apps/api` with `node_modules/.bin/tsx --test src/car/car.integration.test.ts src/car/carpool-practice.test.ts src/practice/world-ride.integration.test.ts`. The two-passenger test supplies order-stage snapshots and calls the settlement service on a local database. Run `node scripts/rideshare-smoke.mjs` from `apps/customer` with Customer on port 3000 and Partners on 3006 using a same-origin Partners API URL. The smoke uses the real pages, UI Practice and a mocked Partners API.

Before release, verify real provider callbacks, late success and refund reconciliation, disputed fares, support handling of driver cancellation and no-shows, settlement recovery after partial wallet writes, and driver earnings against actual assignment terms. Validate production deployment and a controlled real ride separately with authorization. Browser checks do not prove those outcomes.
