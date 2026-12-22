# Peebee Clarion — Live Circle Meetings (Production Rollout & Config Guide)

## 1. Calling Provider Verification & Required Credentials

Peebee already integrates **8x8 JaaS (Jitsi as a Service)** in `apps/api/src/education/jitsi.ts` (`8x8.vc`, RS256 JWT signing via `jose`, CSP + `Permissions-Policy` in `packages/shared/security-headers.mjs`, and Android `RECORD_AUDIO` / `MODIFY_AUDIO_SETTINGS` + iOS `NSMicrophoneUsageDescription` in `apps/customer-mobile`).

Live Clarion Circle meetings use the same 8x8 JaaS protocol with **separate credentials from Learn classrooms**:
- Unguessable per-meeting server secrets (`room_secret`, 128-bit random hex, cleared on meeting end).
- Short-lived RS256 JWTs (default **15 minutes**, configurable in Admin) scoped to the exact Circle, meeting, member, and `moderator` role (`"true"` for Circle admins & meeting-scoped hosts; `"false"` for members).
- Recording, livestreaming, transcription, and outbound calling disabled by default.
- **Fail-closed security**: if `enabled` is OFF or any dedicated JaaS signing credential is absent, invalid or mismatched, the API returns `audioReady: false` and `media: null` (never falls back to unsigned public Jitsi rooms).

### What Inno needs to provide / configure before enabling live audio
1. Keep **Enable live Clarion Circle meetings OFF** until Inno approves rollout. Do not change the existing Learn key, App ID, Key ID or `JITSI_JAAS_PRIVATE_KEY` secret.
2. In **Peebee Admin → Settings → Clarion → Circles Meetings** (`/settings/clarion/circles-meetings`), Inno enters the Circles **domain** (e.g. `8x8.vc`, hostname only), **App ID**, **Key ID** and uploads his matching **JaaS Private Key (.pk / PEM)**. A full Key ID must start with the same App ID followed by `/`; a bare Key ID is prefixed when signing.
3. The upload accepts unencrypted RSA PKCS#8 (`BEGIN PRIVATE KEY`) or PKCS#1 (`BEGIN RSA PRIVATE KEY`) PEM, 2048–8192 bits, at most 16,000 characters/bytes in the upload UI. PKCS#1 is normalized to PKCS#8. Public, encrypted, malformed, concatenated and non-RSA keys are rejected without echoing parser errors.
4. The API must already have **`CREDENTIALS_ENCRYPTION_KEY`** configured to save an upload. It uses the existing Learn/payment AES-256-GCM security mechanism, with a **separate** `clarion_jaas_private_key_enc` setting. The encrypted envelope binds the key to the Circles domain/App ID/Key ID. Neither PEM nor encrypted envelope is returned by the settings API or written to the activity log. Do not put PEM in issues, chat, shell command arguments, deployment vars, screenshots, or logs.
5. The optional, dedicated **Worker secret `CLARION_JAAS_PRIVATE_KEY`** is used only when no Admin Circles key has ever been saved or removed. The domain/App ID/Key ID must still be configured explicitly on the Circles screen. Operators must provision the matching Circles pair together; the secret never reads `JITSI_JAAS_PRIVATE_KEY` or Learn settings. Prefer Inno's secure Admin upload. Do not provision an actual key as part of this code rollout.
6. **Save / rotate / remove:** `settings.manage` is required by the API. Upload a matching replacement key and updated IDs/domain, then Save settings; the pair and configuration are stored in one atomic database batch. An ID/domain edit without a replacement key invalidates the stored binding and fails closed until re-upload. Remove key + Save stores a removal marker that also disables Worker fallback. A subsequent authorized upload restores signing. A corrupt ciphertext, missing encryption key or invalid key fails closed with no Worker fallback. Rotation/removal affects newly issued tokens; existing JWTs expire on their configured TTL. Ending a meeting clears its room secret and stops refreshes, but provider-side revocation/eviction may be required for already-connected clients.
7. The readiness panel says **Local signing configured** only after the complete identity and RSA key validate. `credentialsConfigured` and the backward-compatible `audioReady` mean local signing configuration only. **Provider connectivity remains `unverified`**: no local parser can prove the public key is registered under that Key ID at 8x8, that the tenant is active, or that audio works. Inno must approve a controlled real-provider test before enabling live calls; use two devices to confirm audio, host moderation and reconnection. A wrong provider registration may still pass local validation.
8. **Web Push VAPID keys** are separate prerequisites for reminders. Verify `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY` in the target environment; nonempty values alone do not prove push delivery. Check migration 0226 status as below.

### Upgrading the merged #841/#842 implementation

There is **no new schema migration** for credential separation: the new setting uses the existing `settings` table and is created on the first authorized upload/removal. Existing `clarion_circle_meetings_config` policy/IDs are retained, but **Learn inheritance is removed immediately**. Blank Circles fields or a missing dedicated key therefore disable Circles signing even if Learn is fully configured. There is no automatic key copy or rotation and no change to Learn classrooms.

Merge the API/Admin/shared change through review, then deploy from clean `main` matching `origin/main` using the normal scripts and `scripts/preflight-deploy.mjs`. Stage and verify the dedicated route before asking Inno to enter the real key. The repository intentionally disables remote API previews because their bindings share production data/credentials; remote end-to-end staging requires an isolated API database and security bindings. Until those exist, use a disposable local API/database to verify this screen and never submit test keys to the production backend. Keep live meetings OFF during deployment and credential entry. Verify target encryption configuration, migration 0226, VAPID and the authorized two-device provider test before rollout. No production credentials or live meetings are needed for local verification; tests generate disposable RSA pairs.

---

## 2. Database Migration (`0226_clarion_circle_meetings.sql`)

Migrations are applied **manually** to the live D1 database (deploy does not run them). All new routes guard table/column access with `hasTable()` / `hasColumn()` so code can deploy safely before the migration lands.

Apply to staging first, then production only after rollout approval:

```bash
# Staging / disposable D1
wrangler d1 execute <DB_NAME> --file=apps/api/src/db/migrations/0226_clarion_circle_meetings.sql
```

Tables added (strictly additive):
- `clarion_circles`
- `clarion_circle_members`
- `clarion_circle_meetings`
- `clarion_circle_meeting_hosts`
- `clarion_circle_meeting_participants`
- `clarion_circle_meeting_messages`
- `clarion_circle_meeting_agenda_comments`
- `clarion_circle_meeting_minutes`
- `clarion_circle_meeting_reminders`
- `clarion_circle_meeting_audit`

---

## 3. Feature Flag & Admin Policy

- **Default state**: `clarion_circle_meetings_config.enabled = false` (safe default OFF).
- **Admin UI**: **Peebee Admin → Clarion → Circles Meetings** (`/settings/clarion/circles-meetings`).
- **Permissions**: View requires an admin account with `channels.view`; edits require an admin account with `settings.manage` and are recorded in `admin_activity_log` (`clarion.circle_meetings.config.update`).
- **Centralized Reminder Policy**: Default offsets `15, 10, 5` minutes before scheduled start, dispatched by the 2-minute Cloudflare Worker cron (`sweepClarionCircleMeetings` in `apps/api/src/worker.ts`). Ordinary members and Circle admins cannot override these offsets.
- **Practice isolation**: Practice mode (`CircleMeetingPractice.tsx`, `DsLaPractice.tsx`) remains completely isolated with no microphone access, no live push reminders, and no real money movement.

---

## 4. Rollback Steps

1. **Instant kill-switch (zero downtime)**: Turn OFF **Enable live Clarion Circle meetings** in **Peebee Admin → Clarion → Circles Meetings**. This immediately stops issuing live room JWTs and halts automated reminder dispatches.
2. **Code rollback**: Revert the PR on `main` and redeploy via `scripts/preflight-deploy.mjs`.
3. **Database**: Migration `0226_clarion_circle_meetings.sql` is purely additive and does not alter any existing Peebee tables; no destructive schema rollback is needed.

---

## 5. Pre-Rollout Verification Checklist

- [x] API integration tests (`apps/api/src/clarion-circles/clarion-circles.integration.test.ts`): lifecycle, isolation, RS256 JaaS JWT scoping, moderation, host delegation, agenda comments/edit/checkmarks, key takeaways, agenda-referenced decisions & user-assigned action items, fake-clock 15/10/5m reminders, retries, reschedule/cancel invalidation, auto-start, no-show expiry.
- [x] Typechecks (`api`, `admin`, `customer`) and Practice regression unit tests.
- [ ] **BLOCKED (requires live JaaS signing key + two devices)**: Controlled two-client live audio exchange & remote host mute verification on 8x8 JaaS.
- [ ] **BLOCKED (requires physical Android device + Capacitor build)**: Real Android microphone permission prompt, live audio, network drop/reconnect, and Web Push / notification tap deep-link.
