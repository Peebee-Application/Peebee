# Provider identity rollout

Apply `apps/api/src/db/migrations/0197_provider_identity.sql` once using the reviewed database migration workflow. All new tables are additive. Live checks, mandatory checks, mandatory simulation and passkeys default off. Keep the migration when rolling back code. To pause, turn off mandatory checks before disabling live verification. Sign-in with a password remains available.

## Rehearse without credentials

Open Provider → Account → Provider identity with a practice session. Choose a simulated outcome. In Admin → Settings → Provider identity, choose Show sandbox checks. Only a super admin can change policy, decide reviews or request a new check. Use the separate sandbox requirement to test gates without changing live policy. Never switch the entire production platform to sandbox to run this drill.

Run `pnpm --filter api exec tsx --test src/identity/identity.test.ts` for isolated tests with a migrated in-memory database, mocked HTTP responses and generated passkey. These tests cannot certify camera capture, vendor account configuration, hardware behaviour or accuracy.

## Before live use

* Complete the privacy assessment, consent and alternative review procedure, retention and deletion arrangements with both processors. Confirm pricing, vendor access controls and supported IDs. Admin cost fields are estimates per start. Deleting local references does not erase vendor-held media.
* Configure API Worker secrets VERIFF_API_KEY, VERIFF_SHARED_SECRET and a separate stable high-entropy IDENTITY_HASH_SECRET. Set VERIFF_BASE_URL for the approved integration and PROVIDER_APP_URL to the exact production HTTPS provider origin. Use Veriff ID plus live selfie and enable access to approved attempt media. Configure the signed decision webhook at `https://api.peebee.online/v1/identity/veriff`. The Peebee check ID is vendorData. Review evidence in Veriff before a manual decision. When unsure, request another check.
* For hybrid checks configure IDENTITY_AWS_REGION, IDENTITY_AWS_KEY, IDENTITY_AWS_SECRET and IDENTITY_AWS_STREAM_ROLE. Scope the backend to CreateFaceLivenessSession, GetFaceLivenessSessionResults, CompareFaces and assuming that role. The browser role should allow only StartFaceLivenessSession. Do not expose long-lived secrets in Admin or browser builds. Confirm reference image availability for the configured renewal period.
* Verify with vendor test accounts in an isolated deployment and on real devices before live activation. Confirm consent, redirects, signatures, duplicate review, camera permissions, interruption, low light, failed comparison, expiry, costs and deletion. Passkeys use the provider hostname and device verification, which can include a PIN. They do not replace the ID or selfie checks.
* Offer optional verification first. Confirm linked personal accounts for station staff. Test the protected endpoints in identity/policy.ts for each selected workspace, gas staff duty and management routes, rider assignment and provider balance transfers before requiring verification. A check does not replace business onboarding, professional licences or staff approval. Delivery progress, returns and emergency support stay accessible. A new consent version requires new document checks.
