# Private Celebration guest core

This is the first scoped Celebration release. It adds private Birthday and Wedding events, invited-phone verification, Birthday wishes before RSVP yes, Wedding RSVP, short-lived reopenable passes, and online staffed admission. It does not send invitations or collect gifts. The existing Practice screens and database remain separate.

## Rollout

- Admin: Channels settings → Causes → **Private Celebrations** defaults **off**. Pass lifetime and venue-after-RSVP policy are controlled there and recorded by the existing Channels settings audit.
- Migration: manually apply `apps/api/src/db/migrations/0227_clarion_celebration_guests.sql` in a disposable environment, then staging. Deploy does not apply it. The API fails closed when the flag or schema is absent.
- Rollback: turn the flag off first. Existing event and audit rows stay in place. Reverting code does not require dropping tables.
- Do not enable live guest phone codes or invitations without operating/compliance approval. The browser guest page works without Peebee installed; its title and description are generic so link previews do not reveal event details. Verification uses the existing SMS phone-proof flow.

## Confirmed in synthetic tests

The API integration test applies the migration chain to an in-memory database, reapplies 0227, uses synthetic accounts and an intercepted SMS sender, and checks signed-out/outsider denials, verified RSVP, venue policy, pass reopening, two simultaneous online scans with exactly one admission, repeat scans, revoked links and passes, stale manual admission, staffed fallback, audit count, and flag rollback/re-enable. No real messages, guests, or payments are used.

## Remaining before activation

- Browser UI negative-case automation and physical Android/TalkBack review.
- WhatsApp invite opened on a handset without Peebee, network drop/recovery, physical camera scanning, and two offline devices. This release does **not** admit offline, and makes no offline duplicate-protection claim. The staffed fallback requires a live connection.
- Guest comments and updates sheets, organizer reissue and cancellation, explicit invite-sent tracking, and gifts remain separate follow-up work. The Birthday guestbook is currently organizer-only and has no moderation tools yet.
- Validate SMS provider configuration, invitation/contact operating policy, migration rollout, and event-data retention with the named owners before enabling the flag.

The old #806 draft supplied the useful model of verified phone proof, versioned passes, and atomic admission. Its JSON card store, sandbox-only environment rule, payment paths, and UI were not merged into this slice.
