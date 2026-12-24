# Sprouts daily routine diary
Synthetic Ugandan daycare pilot, no live child, medical diagnosis, emergency alerts or custody changes.
- A verified current caregiver with accepted responsibility and a confirmed active room can record a structured meal, hydration, nap, hygiene or activity outcome. The server binds each entry to that exact responsibility revision and room; retries reuse a UUID.
- A verified current guardian sees only their enrolled child's routines, including after safe pickup. During an open custody concern the diary is withheld. No caregiver IDs, room details or confidential safety information are returned.
- The current approved school owner can withdraw a mistaken entry using an explicit reason. Original observation and correction record cannot be altered or deleted; family sees the withdrawal, not the withdrawn outcome.
- Provider caregiver workspace and school Sprouts workspace, Customer Sprouts family page. Practice is isolated; no live or payment operation. Health and incident documentation are separate future work.
- Manual migration 0313_sprouts_daily_diary.sql, after the institution and Sprouts readiness migrations. Do not apply to production automatically.
