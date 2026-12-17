# Peebee → Spaces → Stay

## Catalogue and calendar slice

- The existing `/spaces/stay` entry is the customer surface. Other Spaces categories and the Practice world are unchanged.
- Hosts create drafts with rates, guest capacity, turnaround, discounts and private arrival instructions. Staff review and publish the public listing. Only the coarse area and public listing fields leave the API. Do not put contact information or exact arrival details in public listing copy.
- One listing represents one physical unit. Host blocks, future payment holds and confirmed stays compete for the same half-open intervals. Overnight dates use check-in/check-out times in East Africa Time. An hourly stay and an overnight stay cannot claim overlapping time, including turnaround. A database trigger enforces this rather than relying on a stale availability poll.
- Public quotes are estimates, not reservations. Checkout places a temporary calendar hold.
- Admin → Settings → Home menu → Spaces → Stay controls catalogue enablement (defaults off) and the host commission default (7%, adjustable). Fee is host-only; it is not a line charged to the guest. The migration is `0199_spaces_stay.sql`. Do not enable the catalogue before confirming the migration and the staff review process.

## Live checkout

With both catalogues enabled, a published and verified listing can use the shared Payment page. The guest reviews the held dates and amount. Only the final wallet payment confirms the interval and grants access. Expired holds cannot be revived by a late top-up. See [Spaces rollout](spaces.md) for release and refund steps.

## Checks

From `apps/api`, run `node --import tsx --test src/stay/stay.integration.test.ts`. For the UI, start the customer app and run `STAY_SMOKE_URL=<customer origin> node scripts/stay-smoke.mjs` from `apps/customer` with Playwright Chromium installed. The UI check intercepts API requests locally; the API integration test covers the actual migration, routes, and interval rules.

## Sandbox checkout review

- Migration `0200_stay_checkout_intents.sql` adds the guest-owned, idempotent, immutable checkout record. Price lines and exact host fee are snapshotted server-side. The database prevents expired/released holds from moving to confirmed; it does not process a late payment. The calendar hold and checkout record are created in one transaction.
- With the catalogue enabled, Admin can enable **Stay checkout review in Sandbox only** and change the checkout hold duration. Practice Mode rejects the booking endpoints. The setting defaults off.
- After a price quote a signed-in Sandbox guest can hold a slot and review it through the existing Peebee `/orders/:id/pay` entry. A typed Stay target bypasses order matching/polling. The same Payment screen layout shows the Stay summary, hold deadline, and a release action. Neither a real charge nor a simulated charge is attempted.
- Before letting guests pay, implement the collection adapter with verified provider status, reconciliation/refunds, pay-out and access-grant semantics. Payment application remains blocked; no production instructions, activation or fiscal action are implied by this slice.
