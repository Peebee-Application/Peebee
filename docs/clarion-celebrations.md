# Clarion Celebrations pilot

Birthday and Wedding share a card, one guestbook, optional gifts and an optional free party. There are no new foundation entities. This branch is for isolated staging fixtures. Keep it out of production.

## Integration map

| Area | Existing surface and pilot behavior |
| --- | --- |
| Navigation | ClarionHome uses the shared filter bar and lazy loads /clarion/celebrations when the API permits it. The signed-out web route is /guest/celebration with a card or party query parameter. A URL only identifies the page. |
| Admin | The existing Clarion settings page renders the Causes field group from CHANNELS_FIELDS. The Channels settings route sanitizes and audits changes. Both Celebrations and simulated gifts default off. The service requires sandbox, Channels, Celebrations and the card table. The disconnected browser-only Practice catalog does not simulate this API. |
| Identity | Auth middleware verifies sessions. Friends nominate an account ID. A named partner sees the draft in their own list. Existing KYC expiry, adult age, phone verification, personal wallet activation and freeze controls govern recipients. Child creation is disabled. Known minor hosts are rejected. There is no guardian relationship proof or complete age assurance for accounts missing birth data. |
| Media | Public channel upload URLs cannot enforce invite revocation. Small client-reencoded JPEGs live in a separate staging table. View requests recheck the current card and photo membership. Responses are private and uncached. Already downloaded copies cannot be withdrawn. |
| Payments | The server-generated receipt is the Yo mock status reference. Personal confirmations use primaryWalletMovementStatements in an atomic batch with the receipt change. Keep-mode live sandbox causes use anonymous donations, finalizeDonation and existing project refund records. Receipt IDs starting with bgift_ are excluded from the public donor wall. The Channels sweep and donor refresh reconcile status. Only a trusted fixture function exercises personal reversals. There is no live payment initiation, provider refund or callback path in this pilot. |
| Communications | Staging notices, report records, one opt-in reminder and verification codes stay in celebration_outbox. No message worker consumes this table. A WhatsApp action opens a composer with a generic link. Use only fixture data and do not send. The phone challenge uses a separate purpose and the existing rate-limited proof verification route. |
| Entry | Like the ticket capability, passes are signed and bound to their subject. The app uses jose with a separate issuer, party audience, guest ID, invitation version and short expiry. The scanner performs one server transition. A stale version retries against current state. Door lists exclude numbers, card content and money. Invitation organizers can add guests without roster access. |

## Rules for review

A wedding can have one signed-in host or two named Peebee hosts. Each approves the page and then the exact proposal, including one named host’s active verified personal wallet, optional milestone and Kampala deadline. Changing a proposal clears earlier consent. The first pledge or payment locks the proposal. A disabled or ineligible destination pauses new money. Only birthdays support a project. Their deadline is the exclusive midnight after the selected closing day.

A private pledge is voluntary. This pilot has one pledge per guest per wedding. Earlier direct gifts stay separate. An installment references its pledge. The open balance is the remaining promise after confirmed linked gifts, floored at zero. A refund restores the unpaid amount on an active pledge. Cancellation keeps past payments and prevents reopening the promise. Pending gifts contribute nothing to received. One pending session per donor per card prevents duplicate prompts. Expired balances stay historical and contribute zero to outstanding. Reconciliation uses the original destination after the cutoff. No automatic collection occurs.

## Migration review and rollback

Use a disposable copy of the staging database with the existing Channels, KYC, wallet, settings and causes migrations. Apply only the final new file, apps/api/src/db/migrations/0224_clarion_celebrations.sql, by hand in staging. Do not apply the intermediate birthday migration from the commit history. The final migration adds three tables and one index. It does not alter user or ledger schemas. Test setup applies the migration chain to in-memory SQLite. No remote D1 migration has been run.

Enable Channels, Celebrations and optionally simulated gifts under Admin Clarion settings. Enable Causes separately for a project fixture. Create two fixture accounts and use their account IDs shown in Celebrations. The fixture operator can read the latest six-digit code for the invited number in the staging outbox. Never copy an OTP into a shared screenshot or issue.

For rollback, disable simulated gifts first and drain existing pending receipts with the feature still enabled. Verify wallet ledger keys, cause donations, reversals and received totals. Then disable Celebrations and return to the previous app revision. In an emergency turn off the master flag immediately and retain pending records for supervised reconciliation. Preserve audit data and restore the pre-test snapshot for a disposable staging database. Do not drop shared ledger or donation rows. The feature tables can remain dormant. Remove photos and outbox before cards only after an approved retention review.

## Reproduce checks

From apps/api run the following commands with workspace dependencies installed.

```sh
node_modules/.bin/tsx --test src/celebrations/*.test.ts src/channels/config.test.ts src/channels/channels.integration.test.ts
node_modules/.bin/tsc --noEmit
```

From apps/customer run the type check and start a local test server.

```sh
node_modules/.bin/tsc --noEmit
NEXT_PUBLIC_API_URL=http://127.0.0.1:3110 node_modules/.bin/next dev --webpack -H 127.0.0.1 -p 3110
```

From apps/api run the browser fixture. Set PLAYWRIGHT_EXECUTABLE_PATH if using system Chromium and CAPTURE_DIR to an existing private directory for screenshots.

```sh
node_modules/.bin/tsx ../customer/scripts/celebrations-smoke.mts
```

The smoke test intercepts calls with the in-memory API, adds 650 ms per fixture request, and blocks external traffic. It uses a 360 px touch viewport. It submits the issued pass to the scan endpoint without using a physical camera. The simulated settlement clock is advanced and the mock reference selected for success.

## Before any wider pilot

- Test ordinary Android devices, TalkBack, large text, slow or interrupted data, low battery, WhatsApp in-app browsing, OTP delays and real camera compatibility. BarcodeDetector availability varies. Confirm the guest’s name and watch a live refresh. Even a fresh image can be copied.
- Rehearse one printed list with one host desk. Stop other scanners before offline admission. Mark each guest once and match the ID and version on reconnect. Escalate changed or revoked entries. Independent offline desks cannot guarantee one admission.
- Review consent, eligibility, refund funding, AML/KYC, custody, platform and fundraising licensing with the relevant teams before designing live collection. Decide how to handle unavailable wallets, refunds after spending, notification delivery and retention, moderation queues and guardian verification.
- Load-test D1 row and batch limits before larger events. The pilot uses one versioned JSON record per card with a 1.5 MB safety bound. Very active cards contend and large guest lists or bulk notices can exceed D1 limits. Review pagination, normalized high-volume storage, media scanning, abuse controls, durable notice delivery and ledger reconciliation under sustained load.
