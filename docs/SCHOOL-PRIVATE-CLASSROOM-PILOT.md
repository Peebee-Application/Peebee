# Restricted school classroom: pilot and media readiness

## Current software

- School-specific approved capture readiness, current verified teacher, current acknowledged institutional subscription and scheduled window are checked before opening. Current online roster membership **and** the frozen timetable roster are checked on every learner interaction. No public join code, TV pairing, guardian access, or legacy classroom session is created.
- A teacher opens and closes the private interaction room, receives individual private questions, answers only to the submitting learner, and creates anonymous option polls. Students can enter only their own assigned session, ask privately, vote once, and see aggregate totals after poll closure. Joining is not attendance; polls are not exam marks. School owner can close a stale room even when the feature switch is off.
- Admin controls per-plan planned delivery mode, early entry, online capacity and interaction limits. Institutional pricing and enrollment remain separate from media operations. The synthetic pilot issues no real provider URLs, API tokens, upload/ingest credentials, actual video, microphone access, recordings or real child records.

## Provider routes

| Plan mode | Technical path | Release gate |
| --- | --- | --- |
| Interactive only | Peebee private interaction room | Sandbox pilot; no media service. |
| Private Cloudflare | Independently provision an exact school live input, check signed playback and allowed origins, then issue short-lived viewer-only signed address from current access | Explicit operational approval, verified school safeguarding/recording consent, provider account, approved retention and bandwidth budget. |
| Licensed education player | Official licensed embedding product only | Provider agreement, eligibility, private-access, cost, age and regional data terms verified. No public YouTube paywall or ad blocking. |
| Private conference | Separate token-required moderated conference | Dedicated provider credentials and room-scoped authorization; never public room fallback. |

Standard public YouTube is only suitable for genuinely open content, not a restricted paid school room. No provider substitution or cost commitment is automatic.

The Cloudflare adapter contract constructs a disabled, signed-only input request and locally signs a short-exact-input viewer token after a fresh authorization callback; both are exercised only with synthetic keys in tests. These helpers are deliberately not exposed by the sandbox route. Actual commissioning requires a verified live school authority model, secure credential storage, provider acceptance and explicit operational approval. Cloudflare's live HLS requires automatic recording mode, so use recorded live delivery only with approved recording and retention; signed URLs and allowed origins belong on the live-input recording settings. The provider defaults to public unless explicitly configured. Short tokens limit already-issued replay, but cannot instantly recall a bearer token; a safety stop must also disable the input at the provider and revoke new token issuance. Use a separate secure recording grant, not the live-room grant. Retention and actual delivery costs must be benchmarked in a controlled pilot before selling capacity.

Primary documentation: [Cloudflare start a live stream](https://developers.cloudflare.com/stream/stream-live/start-stream-live/), [watch live stream](https://developers.cloudflare.com/stream/stream-live/watch-live-stream/), [secure signed playback](https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/). These are implementation references, not a claim of active access or licensing.

Manual migration: `0330_school_private_classrooms.sql`. No live migration or real school operations are approved by this code review. The cumulative Schools branch renumbers its unpublished formal progression migration to 0326 to avoid the independent Clarion 0323 reservation; no previously applied migration is renamed.

## Classroom Connect interface

A school can submit fictional commissioning evidence from compatible existing equipment, a targeted Classroom Connect project, or a full transformation. A project reference is only an identifier for the separately managed service; no stock, payment, quote or installation order is created. The school records capture-mode coverage and checks for power, network, intelligible audio, camera framing, privacy, trained staff, remote support, low-data continuity and budget. Independent Admin approval is versioned and expires under the configurable policy; changing the school profile, acknowledged plan, current owner or commissioning evidence invalidates the certification. Admin may require current certification before sandbox interactions, while actual private media always requires verified current commissioning. An already-bound room becomes stale after commissioning revocation even if optional sandbox gating is subsequently disabled. No provider activation is implied.

Manual migration `0331_school_classroom_commissioning.sql` follows 0330. Private viewer tokens must expire no later than the current reviewed commissioning expiry, the session end and the short token TTL. Actual operational workflow still needs approved provider commissioning and real-world field validation.
