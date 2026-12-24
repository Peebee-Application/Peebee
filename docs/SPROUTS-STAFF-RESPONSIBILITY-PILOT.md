# Sprouts staff accountability (synthetic pilot)

This extends the school subscription, readiness, admissions and care-handover drafts.
Apply the additive **0299_sprouts_staff_responsibility.sql** in a disposable sandbox after
0296–0298; verify migration-number ownership against current main before release.
No real children, staff verification, emergency service, external messages or pickup are authorized.

## Role and handover
- A school owner invites a separate verified synthetic account as caregiver, then that account accepts.
- The owner independently reviews synthetic identity and confirms the caregiver role.
- Guardians and owners are not delegated caregivers in the same pilot school. Revoked,
  inactive or otherwise ineligible staff lose current read/write authority.
- An open visit belongs to the school owner by default. A proposed transfer does not change
  the current responsibility until the designated caregiver accepts the exact revision.
- A subsequent transfer keeps the previous caregiver responsible until acceptance.
  The owner can explicitly resume responsibility and cancel a pending transfer.
- A revocation or eligibility loss must not silently clear responsibility. The owner's
  accountability view flags the existing assignment as needing intervention.
- Caregivers only see their own invitations, accepted/pending assigned visits and synthetic references.
  They can record care diary events or a safeguarding hold for their currently assigned visit.
  They cannot view all family records, authorize pickup, review guardians or release a child.
- Membership decisions and transfers are audited by SQL triggers. SQL writes recheck
  current school, country, readiness, account, membership, assignment and open visit.

## Entry points
Learn provider school > Sprouts care > Staff & child accountability.
Invited caregivers enter Schools > Sprouts caregiver workspace. No external invitation is sent.
The staff endpoints fail closed in live or Practice and before schema installation.

## Boundaries / next work
This is a scoped responsibility pilot, not real identity or custody verification.
Separate guardian custody decision workflow, room capacity, shifts, transport, trips,
offline emergency roll-call, late collection escalation, incident records, and child-safe
learning remain to be designed and tested. Actual staff qualifications, safeguarding
policies, institution regulatory readiness, access/privacy reviews and operating
verification are required before real use. Neither financial disputes nor any subscription
state may create a child safety exception.
