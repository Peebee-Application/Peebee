# Cloudinary media storage

Peebee's API uses Cloudinary for uploads, reads, and deletes. Application rows continue to hold their existing stable storage keys; `cloudinary_media` maps each key to the Cloudinary account and public ID that owns the bytes. Private assets use Cloudinary authenticated delivery. Existing API authorization remains the access check, and the API streams signed media to the caller.

## Account rotation

Admins link Cloudinary accounts in **Admin → Settings → Media storage** with the Cloud name, API key, and API secret. Peebee checks the credentials with Cloudinary before saving them. The API key and secret are encrypted in D1 using `CREDENTIALS_ENCRYPTION_KEY` and are never returned by the settings API.

Enabled accounts are ordered by link time. The first upload on a calendar day chooses that day's account using the configured timezone (default `Africa/Kampala`) and stores the choice in `cloudinary_rotation_state`. Linking another account during that day does not change the pinned choice. Disabling the selected account advances to an enabled account immediately; assets already stored in the paused account remain readable. An account that owns files cannot be removed.

## Setup

1. Apply `apps/api/src/db/migrations/0172_cloudinary_media.sql` to the live D1 database. Production migrations are applied by hand; deploy does not run them.
2. Set `CREDENTIALS_ENCRYPTION_KEY` as a Cloudflare Worker secret for the API. Keep it stable so saved credentials remain decryptable.
3. Deploy the API and Admin changes, then link and verify at least one Cloudinary account in **Admin → Settings → Media storage**.
4. Link additional accounts to enable daily rotation. Set a timezone if midnight should follow a location other than Kampala.

## Existing R2 objects

The database migration creates the new account and file-mapping tables; it does not copy bytes from R2. Cloudflare currently rejects Peebee's R2 binding with error 10136 because R2 is not enabled on the account, so an R2-to-Cloudinary backfill cannot run until the old bucket is accessible. Confirm that the bucket has no required files, or complete and verify a backfill before deleting any remaining R2 data. Unmapped legacy keys are not readable through the Cloudinary adapter.
