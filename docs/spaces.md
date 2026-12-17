# Spaces rollout

The customer navigation now contains Stay, Homes, Offices and Storage. The sale route no longer has a static parameter or a menu entry.

## Setup

1. Apply `apps/api/src/db/migrations/0202_spaces.sql` manually to the intended D1 after 0199 and 0200. Deployment does not migrate D1. Use synthetic documents, locations and bank references for sandbox exercises.
2. Open Admin → Settings → Home menu → Spaces. Turn on the Spaces navigation entry and the separate verification and booking setting. The latter defaults off. Leave SMS off during testing. Set review months (6–12), workday lengths, viewing duration, rent reminder lead and host fee in basis points.
3. In Sandbox only, enable simulated payment. The existing Stay catalogue and checkout have separate controls. When Spaces verification is enabled, Stay discovery, quotes and holds require both publication and an approved matching record. With Spaces disabled, Stay keeps its previous behavior.
4. Submit a listing as an owner from Host. For Stay, first make a Stay draft and select it for verification. Enter a Pbee user ID for a manager only when the owner authorizes that user. Submit private proof and the GPS pin separately from public photos and zone. A saved draft requires a complete form.
5. A separate admin with settings.manage checks the photos, documents, location and public copy. Verify that the public text and photos contain no contacts, payment instructions or precise addresses. Call the owner using an independently checked number. Record the result, registry checks and field verification. These are reviewer attestations. No registry is queried automatically.
6. As a different customer, request a viewing or booking. The owner accepts, then the customer reviews the amount at checkout. A viewing uses a zero-value confirmation. Use Bookings to refresh messages, inspect the invoice, request an extension and record handovers. A second party confirms each snapshot. Report discrepancies from the same screen. Private support requests appear in the Admin panel.

## API and storage

- GET and POST /v1/spaces read the public catalogue by cluster and submit validated owner records. GET /mine returns the caller's own records. GET /nodes searches current verified storage capacity by exact neighbourhood name.
- GET /admin and POST /admin/{id} provide review history and revision-checked decisions. GET /support and POST /support/{id} manage private replies.
- POST /media stores compressed WebP data. GET /media/{id} checks active catalogue membership. The /admin and /private suffixes restrict verification evidence and handover evidence respectively.
- GET and POST /bookings list role-specific reservations and create requests. POST /bookings/{id} applies actions. Calendar conflicts are checked atomically at confirmation or extension. Monthly reminders use the daily Worker sweep.
- Public and private JSON on spaces are validated against separate field sets. Public projections exclude owner records. Confirmation snapshots access data in space_bookings. Reviews, events and outbox records have distinct tables. Media is stored in D1. Review storage limits, document retention, deletion and encryption requirements before onboarding real identities.

## Integration boundary

Live bookings use /orders/{id}/pay. GET /v1/spaces/checkout/{id} quotes an accepted request or an unpaid invoice. A shortfall opens the existing wallet top-up with the platform payment options. A successful top-up stays in the wallet until the customer confirms. POST rechecks the invoice and commits the balance, ledger, receipt and reservation together. USD listings require a positive Admin UGX per USD rate. Each booking keeps its rate.

After the start the customer can release the fee-adjusted amount to the verified owner's active personal wallet. Open reports or support cases block release. The owner can refund unreleased payments and return a security deposit separately. Before the start, return the deposit before refunding the initial payment. Withdrawals use existing wallet eligibility, limits and Admin settings. These are internal escrow entries and wallet payouts. No direct bank transfer or EFRIS document is issued.

Set each kit product ID in Spaces settings to link confirmed bookings to the separate Marketplace checkout. Set a Work service ID for storage pickup and require approved workers in Work. After confirmed intake, the customer reviews the Work charge, provides a destination and books one job against the storage pin. Leave mappings blank until matching inventory and a suitable service are available.

Sandbox uses simulated payment and outbox records only for reservation settlement. Contact detection is heuristic and cannot inspect photos. Push uses the existing subscription service. Optional live SMS alerts use the existing gateway when there is no registered push subscription.

## Local checks

From apps/api run `node --import tsx --test src/spaces/spaces.integration.test.ts src/stay/stay.integration.test.ts ../customer/lib/nav-layout.test.ts`. Run `pnpm exec tsc --noEmit` in api, admin, merchant and customer.

## Existing live catalogue rollout

After deploying the corrected customer routes, apply `0203_spaces_catalogue_rollout.sql` manually. It seeds the Admin setting only on a live installation with Stay enabled, no published Stay inventory and no prior Spaces setting. It logs the system rollout in security_audit_log. To stop new activity, turn off Spaces in Admin. The seed preserves that decision on repeat runs. The seed leaves simulated payments and SMS off. Live checkout uses the current platform environment.
