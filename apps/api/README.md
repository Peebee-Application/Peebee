# peebee-api

Hono API for Peebee Concierge. Real order lifecycle, auth, rider matching, MoMo
escrow, and chat. Runs as a Cloudflare Worker (`src/worker.ts`) backed by D1
(`env.DB`, native binding, no HTTP hop) — and unchanged as a Node process
(`src/index.ts`) for local dev, backed by Turso (libsql over HTTP) since a D1
binding only exists inside a Worker. See `src/db/client.ts`.

## Local

```bash
pnpm install
cp .env.example .env.local   # fill in JWT_SECRET and TURSO_DATABASE_URL/TURSO_AUTH_TOKEN
pnpm --filter api migrate    # creates tables
pnpm --filter api seed       # demo customer/rider/admin (password: password123)
pnpm --filter api dev        # http://localhost:10000
```

For `TURSO_DATABASE_URL`, run `turso dev` and point at that — **not** any pre-existing
Turso database, in case it carries an unrelated schema (this bit us once in staging: a
same-named `users` table from earlier scaffolding, no `id` column). Local dev has no
D1 access, so it always uses this Turso fallback regardless of what staging uses.

## Endpoints

See `GET /v1` for the full live list. Highlights:

- **Auth**: `POST /v1/auth/register`, `POST /v1/auth/login`, `GET /v1/auth/me`
- **Lists**: `POST /v1/lists`, `GET /v1/lists/recent`, `GET /v1/lists/:id`
- **Orders** (stage machine: Create → Match → Fund → Shop → Substitute → Approve → Deliver → Handover → Settle):
  `POST /v1/orders`, `GET /v1/orders/:id`, `POST /v1/orders/:id/match`,
  `POST /v1/orders/:id/fund`, `POST /v1/orders/:id/substitutions`,
  `POST /v1/orders/:id/substitutions/:subId/decision`,
  `POST /v1/orders/:id/deliver`, `POST /v1/orders/:id/handover`,
  `POST /v1/orders/:id/settle`
- **Chat**: `GET|POST /v1/orders/:id/chat`
- **Payments**: `GET /v1/payments/:id/refresh` (polls MoMo status),
  `POST /v1/payments/momo/callback` (webhook)
- **Riders**: `POST /v1/riders/apply`, `POST /v1/riders/status`,
  `GET /v1/riders/me`, `GET /v1/riders/me/orders`
- **Admin** (mock manual KYC — no real document verification integration):
  `GET /v1/admin/riders`, `POST /v1/admin/riders/:userId/verify`,
  `GET /v1/admin/stats`, `GET /v1/admin/integrations`,
  `GET /v1/admin/customers`, `GET /v1/admin/customers/:id`,
  `GET /v1/admin/orders`, `POST /v1/admin/users/:id/status`

## Peebee identity and wallets

One verified `users` identity can explicitly add the Customer or Rider app
profile; provider memberships (Merchant, Car, Work, Relay, Learn, service
business, and Peebee Hire) remain attached
to that same identity. A profile is not created in another app merely because
the person signed in there. Self-transactions across the same identity are
rejected.

Rider, merchant, Car, Work, Relay, Learn, service-business, and Peebee Hire
earnings stay in their provider work wallet. Channel earnings remain in the
existing creator ledger. The personal wallet is separate and optional. Providers
can activate it by choice and move eligible work funds into it; rider reserves,
merchant holds/settlements, wallet caps,
freeze controls, owner access, and the Admin transfer switch are enforced.
Activating the personal wallet does not create a Customer app profile.
Channels creator earnings also remain in their creator balance until the owner
activates a personal wallet and chooses to move funds.

The identity and wallet changes require the hand-applied D1 migrations
`src/db/migrations/0175_peebee_account_roles.sql` followed by
`src/db/migrations/0176_provider_wallets.sql`. Existing customer-only personal
wallets are kept active. Provider work-wallet records are created for registered
profiles and automatically for new profiles after migration. Legacy provider
earnings already sitting in `users.wallet_balance` are not automatically
reclassified because the old balance does not identify its source; it remains
in place and can be accessed if the owner activates the
personal wallet. Apply migrations manually before enabling provider transfers
in Admin → Customer Wallet.

## MoMo (escrow funding + rider payout)

Real MTN MoMo Open API integration (`src/momo/client.ts`), defaults to the
**sandbox** environment — no real money moves until you switch
`MOMO_TARGET_ENV=production` with real MTN merchant credentials, which you
must obtain yourself (MTN business approval required; this repo can't do
that for you).

To test against the free sandbox:

1. Create a developer account at https://momodeveloper.mtn.com/, subscribe
   to Collections + Disbursements, copy the subscription key(s).
2. Set `MOMO_SUBSCRIPTION_KEY` in `.env.local`.
3. Run `pnpm --filter api exec tsx src/momo/provision-sandbox.ts` — prints
   `MOMO_API_USER` / `MOMO_API_KEY` to add to `.env.local`.
4. Fund an order (`POST /v1/orders/:id/fund`) with a sandbox test MSISDN,
   then poll `GET /v1/payments/:id/refresh` until `status: "successful"`.

## Cloudflare Workers (`peebee-api`) — primary deploy target

```bash
pnpm --filter api deploy   # wrangler deploy
```

DB is the `DB` D1 binding declared in `wrangler.jsonc` (database `peebee-api`) — no DB secrets
needed in production. Secrets via `wrangler secret put <NAME>`: `JWT_SECRET` (set), MoMo
credentials (optional). See `infra/CLOUDFLARE.md` for the full picture (including known
bundling gotchas) and `infra/ENV.md` for the env name matrix.

Do not commit secrets. `render.yaml` / the old Render service are kept for reference only.

### Customer Home weather

Home requests coarse Uganda weather cells through the Peebee API with no
account credentials. It does not call a weather provider directly. The Worker
endpoint defaults off when not configured. Production explicitly opts in after
the operator accepted the [MET Weather API terms](https://api.met.no/doc/TermsOfService).
Disable via `PEEBEE_MET_WEATHER_ENABLED=false` if needed. Do not send API
keys or individual device coordinates to the provider. Keep their response
expiry, conditional revalidation, provider backoff and attribution intact.
The [global forecast cadence](https://api.met.no/weatherapi/locationforecast/2.0/documentation#update-intervals)
requires identical requests to be spaced at least three hours apart. Existing
R2 storage under the isolated `public-cache/home-weather/v2/` prefix coordinates
refreshes across Worker locations. Without storage, the service never calls
upstream. Selecting the current hourly forecast from stored data needs no
new upstream call. Data is not a rain gauge or severe weather alert.
