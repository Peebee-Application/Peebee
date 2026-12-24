# Academic account and timetable access pilot

This extends the Schools subscription, admissions and shared timetable foundations; it does not change AI Learn or course checkout. Foundations, Academy and Campus are represented independently by the existing class stage (`compass` for Campus). No real student, minor, guardian, teacher qualification or institutional credential is verified by this pilot.

## Flow

1. A current owner of an active, independently sandbox-approved school selects either an enrolled fictional admission or an existing academic class. The owner invites a different, verified synthetic Peebee customer account. One active student binding per school/account and admission; no simultaneous student and teacher roles within that school. A teacher may have multiple class assignments.
2. The recipient sees only their own pending invitation via the Customer school schedule, and explicitly accepts. The school owner must subsequently and independently attest identity/assignment before verification. The invite, acceptance, verification and revocation are revision-checked and audited together with each transition. A revoked link is retained as history; an old owner never grants access after transfer. The current owner can retire obsolete links before inviting anew.
3. School schedule is visible only to the currently eligible verified account. Teachers see assigned-class sessions only. Students see only sessions that include their own admission both in the immutable session roster and current active matching cohort; no peer data, class roster, instructor details, stream credentials or payment records are returned. Removal, cancellation, loss of account verification, withdrawal, school suspension or transfer blocks access.
4. Release is deliberately synthetic sandbox only, excluding UI Practice and API Practice. Missing migration returns an unavailable state. Live access, classroom streaming, actual teacher attendance, student assessment and billing are separate reviewed work.

## Migration

`apps/api/src/db/migrations/0304_school_academic_account_roles.sql` (manual application after review; never auto-apply to production). Uses distinct synthetic account bindings and append-only transition history, independent of legacy course and education enrollment.
