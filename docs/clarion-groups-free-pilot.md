# Clarion free Groups pilot

This scoped pilot replaces the Practice-only live Groups placeholder with persistent private Group rooms. Practice remains independent and unchanged. Admin Channels settings (Causes section) controls the default-off pilot, admission and publishing modes, comment availability, member-list visibility, and maximum offer quantity. Changes to these settings use the existing Channels settings validation and activity log.

## Data and access

- Manually apply additive `apps/api/src/db/migrations/0228_clarion_groups_free.sql` after `0227` is allocated to the Celebration PR. A deploy does not apply it. The API fails closed until the flag and tables are present.
- Open, approval, and private admission are separate from role and tier. The pilot only grants Free membership. Standard and VIP exist in the schema for access checks but cannot be assigned or sold through the API. No paid membership is activated.
- Every chat, post, poll, comment, and reservation request rechecks active membership. Removed members cannot reopen direct Group links or act on old notification targets. Member lists are private by default. Moderators can hide messages, posts, and comments; actions are recorded in `clarion_group_audit`.
- Seed-offer reservation uses an atomic conditional stock update and unique member reservation. Cancellation and member removal release stock. There is no payment or delivery integration.

## Synthetic verification

The integration test applies and reapplies the migration in disposable in-memory SQLite, then checks signed-out and outsider denials, open/approval/private admission, pending and removed member refusal, approved Free chat, role-controlled articles and comments, thumbnail data, one vote per member, tier-hidden fixture content, moderation audit, and two simultaneous reservations for one item without oversell. It also checks the feature kill switch. No real members, sales, or messages are used.

## Before activation

Run browser UI role and direct-link tests, physical Android and TalkBack checks, dropped-connection recovery, and staged migration rollback rehearsal. Review moderation operations, abuse response, content retention, and notification behavior. The pilot does not include paid memberships, media upload, notification delivery, or commerce fulfillment. Operating/compliance approval is required before dues or paid tiers.

The Group live component uses the established Clarion field and card styles. It does not replace the Practice Group room.
