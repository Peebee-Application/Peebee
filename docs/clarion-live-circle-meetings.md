# Peebee Clarion — Live Circle Meetings (Production Rollout & Config Guide)

## 1. Calling Provider Verification & Required Credentials

Peebee already integrates **8x8 JaaS (Jitsi as a Service)** in `apps/api/src/education/jitsi.ts` (`8x8.vc`, RS256 JWT signing via `jose`, CSP + `Permissions-Policy` in `packages/shared/security-headers.mjs`, and Android `RECORD_AUDIO` / `MODIFY_AUDIO_SETTINGS` + iOS `NSMicrophoneUsageDescription` in `apps/customer-mobile`).

Live Clarion Circle meetings **reuse** this 8x8 JaaS integration with:
- Unguessable per-meeting server secrets (`room_secret`, 128-bit random hex, cleared on meeting end).
- Short-lived RS256 JWTs (default **15 minutes**, configurable in Admin) scoped to the exact Circle, meeting, member, and `moderator` role (`"true"` for Circle admins & meeting-scoped hosts; `"false"` for members).
- Recording, livestreaming, transcription, and outbound calling disabled by default.
- **Fail-closed security**: if `enabled` is OFF or any JaaS signing credential is absent, the API returns `audioReady: false` and `media: null` (never falls back to unsigned public Jitsi rooms).

### What Inno needs to provide / configure before enabling live audio
1. **8x8 JaaS App ID**: Already defaulted in `learn_jitsi_app_id` (`vpaas-magic-cookie-e7c5b882c5f24682aeedb7f9f4ccc39a`) or override in **Peebee Admin → Clarion → Circles Meetings**.
2. **8x8 JaaS Key ID**: Configure in **Peebee Admin → Settings → Peebee Learn** (`learn_jitsi_key_id`) or override in **Peebee Admin → Clarion → Circles Meetings**.
3. **8x8 JaaS RS256 PKCS#8 Private Key (`.pk`)**: Either upload via **Peebee Admin → Settings → Peebee Learn** (encrypted at rest using `CREDENTIALS_ENCRYPTION_KEY`) **or** set Cloudflare Worker secret `JITSI_JAAS_PRIVATE_KEY` (`wrangler secret put JITSI_JAAS_PRIVATE_KEY`).
4. **Web Push VAPID Private Key** (for 15/10/5-minute push reminders): Verify `VAPID_PRIVATE_KEY` Worker secret is set (`VAPID_PUBLIC_KEY` is already in `apps/api/wrangler.jsonc`).

> No new paid provider subscription is required if the existing 8x8 JaaS tenant is active.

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
- **Permissions**: View requires `channels.view` or `settings.manage`; edits require `settings.manage` and are recorded in `admin_activity_log` (`clarion.circle_meetings.config.update`).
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
