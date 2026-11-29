# Shared account MFA and protected-payment release — 29 November 2026

This continues the deployed PRs 550–552. It does not recreate or redesign Taxibee.
No claim of an unattackable application, security certification or independent penetration test is made.

## Findings and changes

- A stolen password or primary JWT previously sufficed for privileged/private access. Accounts can enroll an authenticator; an enrolled identity now needs a signed, factor-version-bound MFA JWT for private API access. A completed session challenge returns a fresh JWT, revokes its primary JWT, and retains the original expiration. It does not upgrade every copy of the primary token.
- High-risk writes previously had no separate proof of intent. The server now issues short-lived, one-use payment grants bound to user, session, exact method/path/query/body, idempotency header, factor version and (for order funding) current order quote fields. Fingerprints use a domain-separated server-keyed HMAC so database disclosure does not allow offline guessing of low-entropy request fields such as a card CVV. Verification alone never moves money. Retry still passes existing ownership, validation, ledger/idempotency and provider checks.
- Whole-second password cutoffs allowed a same-second session to survive. Password changes, OTP resets and staff resets now atomically replace a random account token epoch with the password write; OTP consumption is in the same transaction. MFA enable/replace/remove also rotates that epoch. Password/factor changes revoke account push subscriptions in the same transaction, including legacy subscriptions without a session ID. Devices must register notifications again. Resetting a password does not remove an enrolled authenticator.
- Production-bound API version previews could retain old authentication behavior while sharing production credentials/data. API workers.dev and version previews are disabled; CI no longer uploads backend previews. Reintroducing staging requires isolated databases and secrets. Customer apps use the stable custom API domain.

## Boundaries and recovery

Authenticator secrets are AES-256-GCM encrypted using the existing credential encryption secret. Recovery codes have 128 random bits and only SHA-256 hashes are stored. A recovery code and a TOTP time step can each succeed once. Enrollment is password-protected, session-bound, expires, has a strict attempt budget, and replacing/removing a factor requires the existing factor or unused recovery code. Payment verification for enrolled accounts requires fresh TOTP, not a recovery code. A session proof followed immediately by payment may require waiting for the next 30-second authenticator code.

Password-only accounts confirm protected payments with their current Peebee password. Google-only accounts must first set a password through the existing recovery flow or enroll a factor. Administrators can require MFA for payments after enrollment readiness. These are additional application controls; they do not replace bank/provider authorization or 3-D Secure.

Guest OTP sessions retain their one-order scope. Payment-status reads now check the exact guest order, not just the customer ID. Account-wide push subscriptions require a full sign-in; guests can track their individual order in the app. They cannot spend account wallets, shared wallets or travel allowances; external/cash checkout still uses the existing provider controls. Practice exemptions apply only in the signed practice database context.

Taxibee handles new JWTs through its existing host-only Secure/HttpOnly/SameSite cookie; the browser receives only a session marker. The shared SDK handles verification, token rotation and account-change races for consuming apps. Parallel reads coalesce MFA proof and retry obsolete authentication responses after same-session rotation; a late old-token 401 does not erase a newly rotated Taxibee cookie. Explicit logout still clears it. Setup QR codes render locally, never through a third-party QR service. Recovery codes are shown once. Native Android clients need the updated customer bundle; old clients fail closed on protected writes and must update.

## Payment coverage in this release

Personal wallet transfers/withdrawals/sharing, transfers between wallets and provider wallets, paying wallet requests, rider withdrawals, creator withdrawals/payout accounts, merchant settlements/destination changes, gas manager withdrawals/destinations, car withdrawals, travel vouchers/repayments, ordinary order funding and travel-credit order funding. Security-policy changes always require proof, even before global payment enforcement is enabled.

This is an explicit route inventory, not a claim that every financial operation in all Peebee modules has been audited. Internal settlement, refund, education, talent, stage and other module-specific flows need their own subsequent authorization/ledger review. Server-priced actions cannot evade verification by submitting a fake low `amount` or `acceptedAmount`. Quote fields are included in the approval fingerprint; this does not introduce a new atomic quote lock across existing business transactions.

## Android delivery repair

Production had no app-update publishing credential and no published customer bundle. The trusted main-only Android publishing workflow now uses a dedicated configured token, or provisions a masked per-run random credential using the existing Peebee Cloudflare deployment access. Cloudflare access is exposed only to that provisioning step. This does not require GitHub secret-management permission (the connected integration cannot manage repository secrets). Concurrent publishers are serialized by the existing workflow group. The publisher uses a descriptive User-Agent/Accept headers accepted by the existing edge protection; no firewall protection is disabled. A new update remains subject to the existing admin-controlled auto-live/update policy and minimum native-build compatibility.

## Migration and activation

Apply **only** `apps/api/src/db/migrations/0177_mfa_and_step_up.sql` manually to production D1. It adds four tables and indexes and changes no existing balance, user, password, or policy. Missing tables preserve legacy behavior with the default-disabled policy; enabling policy without storage fails closed with 503. Do not automatically execute every historical migration.

1. Merge only after CI passes. Deploy clean main matching origin/main through the existing preflight and deploy workflow.
2. Confirm the migration, existing encryption-key binding, API deployment, every consuming web deployment, Taxibee deployment, and Android bundle publication/activation. Read back API workers.dev/version-preview status.
3. Enable enrollment and selected payment checks with a validated `security_policy` setting and an operator security audit event. Keep mandatory staff MFA off until the owner enrolls their own authenticator and privately saves recovery codes. Do not generate or enroll an owner factor on their behalf; never request keys, OTPs, passwords or recovery codes in chat.
4. Admin → Settings → Security exposes all timing/attempt/threshold/policy controls, super-admin-only writes, and security activity. Policy persistence and its dedicated audit event commit together. Existing admin activity logging also records changes.

## Verification and release status

Backend tests cover RFC 6238 SHA-1 vectors, enrollment encryption and recovery hashing, OTP/recovery replay, primary-session revocation, original JWT expiry, cross-account challenge denial, exact-body/session/idempotency grant binding, grant expiry/reuse, fake-amount bypass, enrollment attempts/session binding, same-second password invalidation, and missing migrations. Real Chromium exercises the shared SDK through the actual Taxibee gateway, including MFA login, cookie rotation, payment prompts/grant forwarding, and preservation of newer logins. Both are checked into CI.

At the first feature commit, deployment and policy activation are **pending**. Inspect the PR/workflow and production readback; do not infer deployment or activation from source code or this document. Final operational evidence will be recorded in the PR and handover.

Remaining work: owner enrollment and staff-MFA enforcement, passkeys/phishing-resistant MFA, broader module-specific payment review, review of other apps' browser token/DOM boundaries, independent authenticated penetration testing, restore exercises, and incident-response/monitoring procedures. Existing GitHub branch-protection configuration is preserved; integration permissions do not allow inspection.


## Operational checkpoint after merge

PR 553 merged as c4f8b5e5. Final PR CI and all browser/dependency checks passed.
Taxibee version 627248fa-b835-4b1a-a8dc-39a96d48197a and every other web frontend
were published. Migration 0177 is applied and API/Taxibee preview aliases are closed.
**The shared API deployment is blocked by Cloudflare R2 not being enabled.**
Explicit API calls returned 10136 on deployment and 403/10042 on bucket listing,
requesting R2 dashboard activation. The token is valid; all retries preserved the
existing bindings and active API version b6a04157-7915-4315-bc5a-a7e6abdd65a8.
No billing setup or replacement storage was provisioned. Enrollment/payment policy
has not been enabled. Follow docs/TAXIBEE-HANDOVER.md after the owner enables R2;
do not infer that the API findings are fixed in production from the merged source.
