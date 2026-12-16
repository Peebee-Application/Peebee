# Peebee → Spaces → Stay

## Catalogue and calendar slice

- The existing `/spaces/stay` entry is the customer surface. Other Spaces categories and the Practice world are unchanged.
- Hosts create drafts with rates, guest capacity, turnaround, discounts and private arrival instructions. Staff review and publish the public listing. Only the coarse area and public listing fields leave the API. Do not put contact information or exact arrival details in public listing copy.
- One listing represents one physical unit. Host blocks, future payment holds and confirmed stays compete for the same half-open intervals. Overnight dates use check-in/check-out times in East Africa Time. An hourly stay and an overnight stay cannot claim overlapping time, including turnaround. A database trigger enforces this rather than relying on a stale availability poll.
- Public quotes are estimates, not reservations. The sandbox checkout review can place a temporary hold; there is no charge endpoint.
- Admin → Settings → Home menu → Spaces → Stay controls catalogue enablement (defaults off) and the host commission default (7%, adjustable). Fee is host-only; it is not a line charged to the guest. The migration is `0199_spaces_stay.sql`. Do not enable the catalogue before confirming the migration and the staff review process.

## Next: connect the real booking to existing Peebee checkout

The present common customer Payment page (`/orders/:id/pay`) assumes a rider/order lifecycle. Extend the shared checkout entry point to accept a typed Stay payment target rather than creating a delivery order or a parallel gateway flow. Share the payment UI and the payment/ledger infrastructure; do not call a booking confirmed merely because the user approved a payment prompt.

1. Authenticate the guest and create a server-priced booking with an atomic interval hold, an expiry and an immutable snapshot of accommodation, discounts, extras, host commission, currency and total. Add idempotency for retries. Extras that change duration expand the interval before checking availability.
2. Pass the booking into shared checkout. Keep the hold while a payment can still complete; reconcile late success inside the ledger. Never confirm a late payment against a reassigned interval. Define the provider-supported refund path and fail closed until that path is verified.
3. Bind payment confirmation to the booking and the verified amount/currency. Unlock private arrival instructions to the confirmed guest only. Keep contact, updates, extensions, and support in-app. Separate cancellation/refund state from stay and settlement state.
4. Agree on payment custody, payout triggers and damage holds before allowing real payments. A ledger balance alone is not proof of a compliant escrow arrangement.
5. Feed immutable transaction facts into a reusable tax/fiscal-document service. Keep host charges, the Peebee fee and corrections separate. Do not use an ordinary payment receipt as proof of EFRIS issuance. Real EFRIS integration waits for requirements confirmation.
6. Add Practice Mode after the real flow is verified. Do not ship Practice fixtures or simulated payments under the live booking path.

## Checks

From `apps/api`, run `node --import tsx --test src/stay/stay.integration.test.ts`. For the UI, start the customer app and run `STAY_SMOKE_URL=<customer origin> node scripts/stay-smoke.mjs` from `apps/customer` with Playwright Chromium installed. The UI check intercepts API requests locally; the API integration test covers the actual migration, routes, and interval rules.

## Sandbox checkout review

- Migration `0200_stay_checkout_intents.sql` adds the guest-owned, idempotent, immutable checkout record. Price lines and exact host fee are snapshotted server-side. The database prevents expired/released holds from moving to confirmed; it does not process a late payment. The calendar hold and checkout record are created in one transaction.
- With the catalogue enabled, Admin can enable **Stay checkout review in Sandbox only** and change the checkout hold duration. Live mode and Practice Mode reject the booking endpoints, even if the setting is on. The setting defaults off.
- After a price quote a signed-in Sandbox guest can hold a slot and review it through the existing Peebee `/orders/:id/pay` entry. A typed Stay target bypasses order matching/polling. The same Payment screen layout shows the Stay summary, hold deadline, and a release action. Neither a real charge nor a simulated charge is attempted.
- Before letting guests pay, implement the collection adapter with verified provider status, reconciliation/refunds, pay-out and access-grant semantics. Payment application remains blocked; no production instructions, activation or fiscal action are implied by this slice.
